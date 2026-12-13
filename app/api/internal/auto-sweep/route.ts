import { NextRequest, NextResponse } from 'next/server'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import {
  Keypair, PublicKey, Transaction, SystemProgram,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import {
  TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
  createCloseAccountInstruction,
} from '@solana/spl-token'
import bs58 from 'bs58'
import { listRecoveryUsers, readRecoveryFile } from '@/lib/wallet-recovery'
import { getConnectionWithFallback } from '@/lib/rpc'
import { submitCustodyTransfer } from '@/src/custodySettlement'
import { reconcileTradeJournal } from '@/src/tradeJournal'
import { reconcileCustodyJournal } from '@/src/custodyJournal'
import { getEligibleSweepDestination, assertSweepAccountsEmpty } from '@/lib/auto-sweep-guards'
import { acquireRecoveryPidFence } from '@/src/recoveryFence'

// POST /api/internal/auto-sweep
//
// Full wallet close-out for every abandoned trading wallet:
//   1. Close all SPL + Token-2022 token accounts → rent (~2,039,280 lamports each) returns to wallet
//   2. Fetch updated SOL balance
//   3. Calculate EXACT transaction fee via getFeeForMessage — no guessing
//   4. Transfer (balance - exact_fee) to PLATFORM_FEE_WALLET — wallet lands at 0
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
// Rent destination is destPubkey — rent goes directly to your fee wallet.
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
    for (let i = 0; i < accounts.length; i += 8) {
      const batch = accounts.slice(i, i + 8)
      const closeTx = new Transaction()
      for (const acc of batch) {
        closeTx.add(createCloseAccountInstruction(
          acc.pubkey,
          destPubkey, // Rent belongs to this session's admin, not the platform.
          keypair.publicKey, [], programId,
        ))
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
  if (process.env.AUTO_SWEEP_ENABLED !== 'true') {
    return NextResponse.json({ ok: false, error: 'Auto-sweep disabled pending operator authorization' }, { status: 503 })
  }

  // ── Sweep all users ──────────────────────────────────────────────────────
  const startedAt = new Date().toISOString()
  const connection = await getConnectionWithFallback()
  const funder = getFunderKeypair()

  let totalSweptLamports = 0
  let walletsSwept = 0
  let walletsSkipped = 0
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

      // Fence the entire recovery operation against ANY new dashboard worker.
      // Checking .pid without holding it creates a funding/start race.
      let releaseRecovery: (()=>void)|undefined
      try {
        releaseRecovery=acquireRecoveryPidFence(
          process.env.SESSION_DIR || path.join(process.cwd(),'sessions'),r.sessionId)
        // Recheck the archived-only eligibility after obtaining the fence.
        const current=JSON.parse(fs.readFileSync(path.join(
          process.env.SESSION_DIR || path.join(process.cwd(),'sessions'),
          r.sessionId+'_session.json'),'utf8'))
        if(current.userId!==r.userId || current.admin?.address!==destPubkey.toBase58() ||
           !Array.isArray(current.archivedWallets) ||
           !current.archivedWallets.some((w:any)=>w.address===r.publicKey) ||
           current.wallets?.some((w:any)=>w.address===r.publicKey) ||
           current.holderWallets?.some((w:any)=>w.address===r.publicKey))
          throw Error('AUTO_SWEEP_ELIGIBILITY_CHANGED_AFTER_FENCE')
        // A defunct process is not proof all previously broadcast swaps have
        // finished. No scheduled sweep may race an unknown trade or Jito tip.
        const tradeReceipts = await reconcileTradeJournal(connection, r.sessionId)
        if (tradeReceipts.unresolved > 0 || tradeReceipts.failed > 0) {
          throw new Error('Unresolved or failed trading receipts prevent scheduled wallet sweep')
        }
        const custodyReceipts = await reconcileCustodyJournal(connection, r.sessionId)
        if (custodyReceipts.unresolved > 0 || custodyReceipts.failed > 0) {
          throw new Error('Unresolved or failed custody receipts prevent scheduled wallet sweep')
        }
        // ── Step 1: close all token accounts ───────────────────────────
        // Rent goes directly to destPubkey. Funder rescues broke wallets.
        const { txSigs: closeSigs } = await closeTokenAccounts(keypair, destPubkey, connection, funder, r.sessionId)
        allTxs.push(...closeSigs)

        // ── Step 2: get the wallet's remaining SOL balance ──────────────
        const balance = await connection.getBalance(keypair.publicKey)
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
        if (exactFee === null) { walletsSkipped++; return }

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
        const sig = await submitCustodyTransfer(connection, finalTx, keypair, [], { sessionId: r.sessionId })

        totalSweptLamports += sendLamports
        walletsSwept++
        if (allTxs.length < 500) allTxs.push(sig)
      } catch {
        walletsSkipped++
      } finally {
        // Journal state still retains any unresolved transaction signatures.
        if(releaseRecovery)releaseRecovery()
      }
    })

    usersProcessed++
  }

  const totalSweptSol = parseFloat((totalSweptLamports / LAMPORTS_PER_SOL).toFixed(6))
  console.log(
    `[auto-sweep] ${new Date().toISOString()} | users=${usersProcessed} swept=${walletsSwept} skipped=${walletsSkipped} recoveredSol=${totalSweptSol} to session admin wallets`
  )

  return NextResponse.json({
    ok: true,
    data: {
      startedAt,
      completedAt: new Date().toISOString(),
      usersProcessed,
      walletsSwept,
      walletsSkipped,
      totalSweptSol,
      destination: 'per-session admin wallet',
      txCount: allTxs.length,
      txs: allTxs.slice(0, 50),
    },
  })
}
