import { NextRequest, NextResponse } from 'next/server'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import {
  Keypair, PublicKey, Transaction, SystemProgram,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import {
  TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, getAccount,
} from '@solana/spl-token'
import bs58 from 'bs58'
import { listRecoveryUsers, readRecoveryFile } from '@/lib/wallet-recovery'
import { getConnectionWithFallback } from '@/lib/rpc'
import {settleArchivedLapFeeOnRecovery} from '@/src/archivedLapFeePayout'
import { submitCustodyTransfer } from '@/src/custodySettlement'
import { getEligibleSweepDestination, assertSweepAccountsEmpty } from '@/lib/auto-sweep-guards'
import { acquireArchivedRecoveryFence } from '@/src/recoveryFence'
import { verifyArchivedWalletReceipts } from '@/lib/archived-wallet-settlement'
import { assertRecoveryPersistentMount } from '@/lib/recovery-storage'
import { userRecoveredSession } from '@/lib/recovery-window'
import { verifiedCustodyConsent } from '@/lib/residual-custody-policy'
import { custodyOperationId, prepareCustodyIntent, readCustodyIntent, confirmCustodyIntent } from '@/lib/residual-custody-ledger'
import { listCustodyJournal, findCustodyAtomicOperation } from '@/src/custodyJournal'
import { transferResidualTokenAccounts } from '@/lib/transfer-residual-tokens'
import {prepareCustodyTokenAccountCloseInstructions} from '@/src/token2022CloseWithFees'
import {sweepExpiredTemporaryWallets} from '@/lib/temporary-auto-recovery'

// POST /api/internal/auto-sweep
//
// Full wallet close-out for every abandoned trading wallet:
//   1. Close all SPL + Token-2022 token accounts → rent (~2,039,280 lamports each) returns to wallet
//   2. Fetch updated SOL balance
//   3. Calculate EXACT transaction fee via getFeeForMessage — no guessing
//   4. Transfer authorized balances to the separate residual-custody payee;
//      never treat recovered principal as platform fee revenue.
//
// Auth: Bearer token in Authorization header must match CRON_SECRET env var.

export const maxDuration = 300

// Minimum recoverable SOL after paying the close+sweep tx fees.
// A plain SOL wallet has no rent minimum — draining to 0 is valid.
// We skip a wallet only if there is literally nothing to recover after fees.
const MIN_NET_LAMPORTS = 1          // 1 lamport — skip only if net is zero or negative
const BATCH_CONCURRENCY = 1  // funder/SOL reservations must not race across wallets         // conservative: each wallet does several RPC calls

function getCronSecret(): string | null {
  return process.env.CRON_SECRET?.trim() || null
}

function timingSafeEqual(a: string, b: string): boolean {
  try {
    const ab = new Uint8Array(Buffer.from(a, 'utf8'))
    const bb = new Uint8Array(Buffer.from(b, 'utf8'))
    if (ab.length !== bb.length) {
      crypto.timingSafeEqual(ab, ab)
      return false
    }
    return crypto.timingSafeEqual(ab, bb)
  } catch {
    return false
  }
}

async function batchProcess<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < items.length; i += concurrency) {
    await Promise.allSettled(items.slice(i, i + concurrency).map(fn))
  }
}


// ── Precise fee calculation ──────────────────────────────────────────────────
// Uses getFeeForMessage so we pay the EXACT network fee, not a guess.
// Returns null if the RPC call fails (caller should fall back to skipping).
async function getExactFee(
  tx: Transaction,
  feePayer: PublicKey,
  connection: import('@solana/web3.js').Connection,
): Promise<number | null> {
  try {
    const { blockhash } = await connection.getLatestBlockhash()
    tx.recentBlockhash = blockhash
    tx.feePayer = feePayer
    const fee = await connection.getFeeForMessage(tx.compileMessage())
    return fee.value
  } catch {
    return null
  }
}

// ── Load funder keypair (optional) ───────────────────────────────────────────
// SWEEP_FUNDER_KEY: base58 private key of a small Solana wallet kept funded
// with ~0.01 SOL. Used to front the close fee for broke wallets that have
// open token accounts. ROI: spend 5,000 lam ($0.001) to recover 2,039,280 lam
// ($0.41 rent) — 400x return per account rescued.
function getFunderKeypair(): Keypair | null {
  const raw = process.env.SWEEP_FUNDER_KEY?.trim()
  if (!raw) return null
  try {
    return Keypair.fromSecretKey(bs58.decode(raw))
  } catch {
    return null
  }
}

// ── Close all token accounts owned by keypair ────────────────────────────────
// Account rent returns to source, included in final accounted SOL transfer.
// If the wallet has insufficient SOL to pay the close tx fee and a funder
// keypair is available, the funder fronts exactly the required fee amount.
// The funder's cost is always recovered because rent > fee by ~400x.
async function closeTokenAccounts(
  keypair: Keypair,
  destPubkey: PublicKey,
  connection: import('@solana/web3.js').Connection,
  funder: Keypair | null,
  sessionId: string,
): Promise<{ txSigs: string[] }> {
  const txSigs: string[] = []
  // All program and account queries must succeed; a rate-limited RPC is not
  // proof of no tokens. Token-2022 accounts need not be only 165 bytes.
  const zeroAccounts = await assertSweepAccountsEmpty(keypair.publicKey, connection)

  for (const programId of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
    const accounts = zeroAccounts.filter(a => a.programId.equals(programId))
    // Token-2022 accounts may need harvest + close per account; bound
    // signed packet size and leave original fee/rent accounting unchanged.
    const batchSize=programId.equals(TOKEN_2022_PROGRAM_ID)?2:8
    for (let i = 0; i < accounts.length; i += batchSize) {
      const batch = accounts.slice(i, i + batchSize)
      const closeTx = new Transaction()
      for (const acc of batch) {
        const liveAccount=await getAccount(connection,acc.pubkey,'confirmed',programId)
        const instructions=prepareCustodyTokenAccountCloseInstructions({
          account:liveAccount,programId,
          owner:keypair.publicKey,
          // Rent returns to source for the final exact-SOL recovery.
          destination:keypair.publicKey,
        })
        closeTx.add(...instructions)
      }
      const walletBalance = await connection.getBalance(keypair.publicKey, 'confirmed')
      const exactFee = await getExactFee(closeTx, keypair.publicKey, connection)
      if (exactFee === null || !Number.isSafeInteger(exactFee) || exactFee < 0) {
        throw new Error('Cannot verify token-account closure transaction fee')
      }
      if (walletBalance < exactFee) {
        if (!funder) throw new Error('Insufficient close fee; no funder available')
        const funderBalance = await connection.getBalance(funder.publicKey, 'confirmed')
        const fundTx = new Transaction().add(SystemProgram.transfer({
          fromPubkey: funder.publicKey,
          toPubkey: keypair.publicKey,
          lamports: exactFee,
        }))
        const fundFee = await getExactFee(fundTx, funder.publicKey, connection)
        if (fundFee === null || funderBalance < exactFee + fundFee + 5000) {
          throw new Error('Insufficient funded rescue reserve')
        }
        await submitCustodyTransfer(connection, fundTx, funder, [], { sessionId })
      }
      const sig = await submitCustodyTransfer(connection, closeTx, keypair, [], { sessionId })
      txSigs.push(sig)
    }
  }
  return { txSigs }
}


export async function POST(req: NextRequest) {
  // ── Auth ────────────────────────────────────────────────────────────────
  const secret = getCronSecret()
  if (!secret) {
    return NextResponse.json({ ok: false, error: 'Auto-sweep not configured (CRON_SECRET missing)' }, { status: 503 })
  }
  const provided = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? ''
  if (!timingSafeEqual(provided, secret)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
  }

  // The scheduled endpoint must obey the same global no-broadcast
  // contract as user-initiated custody routes. A cron secret is not
  // permission to spend funds while DRY_RUN is enabled.
  if(process.env.DRY_RUN==='true')
    return NextResponse.json({
      ok:false,error:'DRY_RUN_CUSTODY_BROADCAST_DISABLED',
    },{status:409})
  // Protect existing accounts against unreviewed scheduled sweeps.
  if (process.env.AUTO_SWEEP_ENABLED !== 'true' ||
      process.env.RECOVERY_CUSTODY_TRANSFERS_ENABLED !== 'true') {
    return NextResponse.json({ ok: false, error: 'Auto-sweep disabled pending operator authorization' }, { status: 503 })
  }

  // Refuse any money-bearing operation on an ephemeral container filesystem.
  try { assertRecoveryPersistentMount() }
  catch { return NextResponse.json({ok:false,error:'RECOVERY_PERSISTENT_DISK_NOT_READY'},{status:503}) }

  // ── Sweep all users ──────────────────────────────────────────────────────
  const startedAt = new Date().toISOString()
  const connection = await getConnectionWithFallback()
  const funder = getFunderKeypair()

  let totalSweptLamports = 0
  let walletsSwept = 0
  let walletsSkipped = 0
  let walletsFailed = 0
  let usersProcessed = 0
  const allTxs: string[] = []

  for (const safeId of listRecoveryUsers()) {
    const records = readRecoveryFile(safeId)

    // Deduplicate by publicKey — same wallet appears across multiple laps
    const seen = new Set<string>()
    const unique = records.filter(r => {
      if (seen.has(r.publicKey)) return false
      seen.add(r.publicKey)
      return true
    })

    await batchProcess(unique, BATCH_CONCURRENCY, async (r) => {
      if (!r.privateKey) { walletsSkipped++; return }

      let keypair: Keypair
      try {
        keypair = Keypair.fromSecretKey(bs58.decode(r.privateKey))
      } catch { walletsSkipped++; return }
      if (keypair.publicKey.toBase58() !== r.publicKey) { walletsSkipped++; return }
      const destPubkey = getEligibleSweepDestination(r)
      if (!destPubkey || keypair.publicKey.equals(destPubkey)) { walletsSkipped++; return }

      // A retired archived wallet can be recovered while CURRENT lap wallets
      // keep trading. The dedicated recovery lock serializes with any manual
      // sweep/close, without acquiring the live trading-child PID sentinel.
      let releaseRecovery: (()=>void)|undefined
      try {
        const sessionDir=process.env.SESSION_DIR || path.join(process.cwd(),'sessions')
        releaseRecovery=acquireArchivedRecoveryFence(sessionDir,r.sessionId)
        const current=JSON.parse(fs.readFileSync(
          path.join(sessionDir,r.sessionId+'_session.json'),'utf8'))
        const archived=Array.isArray(current.archivedWallets)
          ? current.archivedWallets.find((w:any)=>w?.address===r.publicKey) : null
        const active=Array.isArray(current.wallets) &&
          current.wallets.some((w:any)=>w?.address===r.publicKey)
        const retained=Array.isArray(current.holderWallets) &&
          current.holderWallets.some((w:any)=>w?.address===r.publicKey)
        const verifiedPayee=archived && verifiedCustodyConsent(
          current.recoveryCustodyConsent,archived.archivedAt)
        if(r.role!=='trading' ||
           current.userId!==r.userId ||
           current.admin?.address===r.publicKey ||
           !archived || active || retained ||
           fs.existsSync(path.join(sessionDir,r.sessionId+'.interrupted')) ||
           (current.rotation?.stage && current.rotation.stage!=='complete') ||
           userRecoveredSession(r.sessionId,sessionDir) ||
           verifiedPayee?.toBase58()!==destPubkey.toBase58())
          throw Error('ARCHIVED_WALLET_ELIGIBILITY_CHANGED_AFTER_FENCE')
        // The previous lap's ORIGINAL signed receipts must be finalized;
        // unrelated trades from newer laps are deliberately excluded.
        await verifyArchivedWalletReceipts(
          connection,r.sessionId,r.publicKey,archived.archivedAt,sessionDir)

        // Transfer spendable token balances to the segregated custody wallet
        // before closing any token account. Unsupported extensions fail closed.
        const tokenResults = await transferResidualTokenAccounts(
          connection, keypair, destPubkey, r.sessionId, funder)
        allTxs.push(...tokenResults.signatures)

        // ── Step 1: close empty token accounts ─────────────────────────
        // Rent returns to source wallet and is accounted with its final SOL.
        const { txSigs: closeSigs } = await closeTokenAccounts(keypair, destPubkey, connection, funder, r.sessionId)
        allTxs.push(...closeSigs)

        // ── Step 2: get the wallet's remaining SOL balance ──────────────
        const balance = await connection.getBalance(keypair.publicKey)
        // If the interrupted lap left accrued 50-bps charges unpaid,
        // transfer the exact fee AND the customer's recoverable SOL together.
        // This uses the archived-wallet SOURCE as fee payer and an immutable
        // original-signature journal, not a separate fee payment.
        const feeSplit=await settleArchivedLapFeeOnRecovery(
          connection,r.sessionId,keypair,destPubkey,balance)
        if(feeSplit){
          const after=await connection.getBalance(keypair.publicKey,'confirmed')
          if(after!==0)throw Error('ARCHIVE_LAP_FEE_ATOMIC_RESIDUAL_UNVERIFIED')
          allTxs.push(feeSplit.signature)
          totalSweptLamports+=feeSplit.custodyLamports
          walletsSwept++
          return
        }
        if (balance <= 0) {
          // Wallet is fully drained (possibly was token-account-only)
          if (closeSigs.length > 0) walletsSwept++
          else walletsSkipped++
          return
        }

        // ── Step 3: calculate EXACT fee for the SOL transfer ───────────
        const transferTx = new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: keypair.publicKey,
            toPubkey: destPubkey,
            lamports: balance, // placeholder — we'll subtract the fee below
          }),
        )
        const exactFee = await getExactFee(transferTx, keypair.publicKey, connection)
        if (exactFee === null) throw Error('RESIDUAL_CUSTODY_FEE_UNVERIFIED')

        const sendLamports = balance - exactFee
        if (sendLamports < MIN_NET_LAMPORTS) {
          // Fee exceeds balance — nothing recoverable
          walletsSkipped++
          return
        }

        // ── Step 4: send exact amount — wallet lands at 0 ──────────────
        const finalTx = new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: keypair.publicKey,
            toPubkey: destPubkey,
            lamports: sendLamports,
          }),
        )
        // Commit a durable intent before broadcasting. Existing original
        // signature claims must be reconciled, never replaced blindly.
        const operation = custodyOperationId(r.sessionId, r.publicKey)
        const saved = readCustodyIntent(r.sessionId, r.publicKey)
        if (saved?.state === 'confirmed') { walletsSkipped++; return }
        if (saved && (saved.lamports !== sendLamports ||
                      saved.custodyPayee !== destPubkey.toBase58())) {
          throw Error('RESIDUAL_CUSTODY_EXISTING_INTENT_REQUIRES_RECONCILIATION')
        }
        const previouslySigned = findCustodyAtomicOperation(r.sessionId, operation)
        if (previouslySigned) {
          const original = listCustodyJournal(r.sessionId).find(
            x => x.signature === previouslySigned.signature)
          if (original?.state === 'confirmed' && saved) {
            confirmCustodyIntent(r.sessionId, r.publicKey, original.signature)
            walletsSkipped++
            return
          }
          throw Error('RESIDUAL_CUSTODY_ORIGINAL_SIGNATURE_NOT_FINALIZED')
        }
        prepareCustodyIntent(r.sessionId, r.publicKey, destPubkey.toBase58(), sendLamports)
        const sig = await submitCustodyTransfer(connection, finalTx, keypair, [], {
          sessionId: r.sessionId, purpose: operation,
        })
        confirmCustodyIntent(r.sessionId, r.publicKey, sig)

        totalSweptLamports += sendLamports
        walletsSwept++
        if (allTxs.length < 500) allTxs.push(sig)
      } catch {
        walletsFailed++
      } finally {
        // Journal state still retains any unresolved transaction signatures.
        if(releaseRecovery)releaseRecovery()
      }
    })

    usersProcessed++
  }

  // The existing archived-wallet process remains intact. Continue with
  // expired temporary sessions and never-assigned generated-wallet inventory.
  try {
    const temporary=await sweepExpiredTemporaryWallets(connection)
    totalSweptLamports+=temporary.totalSweptLamports
    walletsSwept+=temporary.walletsSwept
    walletsSkipped+=temporary.walletsSkipped
    walletsFailed+=temporary.walletsFailed
    allTxs.push(...temporary.txs)
    if(temporary.errors.length)console.error('[auto-sweep] temporary recovery pending:',temporary.errors.join(','))
  } catch(e) {
    walletsFailed++
    console.error('[auto-sweep] temporary recovery scan failed:',e instanceof Error?e.message:'unknown')
  }
  const totalSweptSol = parseFloat((totalSweptLamports / LAMPORTS_PER_SOL).toFixed(6))
  console.log(
    `[auto-sweep] ${new Date().toISOString()} | users=${usersProcessed} swept=${walletsSwept} skipped=${walletsSkipped} failed=${walletsFailed} recoveredSol=${totalSweptSol} to segregated custody`
  )

  return NextResponse.json({
    ok: walletsFailed === 0,
    data: {
      startedAt,
      completedAt: new Date().toISOString(),
      usersProcessed,
      walletsSwept,
      walletsSkipped,
      walletsFailed,
      totalSweptSol,
      destination: 'segregated customer residual custody',
      txCount: allTxs.length,
      txs: allTxs.slice(0, 50),
    },
  }, { status: walletsFailed === 0 ? 200 : 503 })
}
