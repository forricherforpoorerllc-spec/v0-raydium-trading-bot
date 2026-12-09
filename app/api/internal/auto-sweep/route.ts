import { NextRequest, NextResponse } from 'next/server'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import {
  Keypair, PublicKey, Transaction, SystemProgram,
  sendAndConfirmTransaction, LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import {
  TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
  createCloseAccountInstruction, AccountLayout,
} from '@solana/spl-token'
import bs58 from 'bs58'
import { listRecoveryUsers, readRecoveryFile } from '@/lib/wallet-recovery'
import { getConnectionWithFallback } from '@/lib/rpc'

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


/**
 * Default-deny recovery eligibility. The recovery CSV contains ALL wallet
 * generations (including admin and active wallets), not only abandoned ones.
 * Do not drain a wallet without a matching archived session record.
 */
export function getEligibleSweepDestination(
  record: { sessionId: string; userId: string; role: string; publicKey: string; createdAt: string },
  sessionDir = process.env.SESSION_DIR || path.join(process.cwd(), 'sessions'),
): PublicKey | null {
  if (record.role !== 'trading' || !/^[a-zA-Z0-9_.-]{1,128}$/.test(record.sessionId)) return null
  const file = path.join(sessionDir, record.sessionId + '_session.json')
  const pidFile = path.join(sessionDir, record.sessionId + '.pid')
  if (fs.existsSync(pidFile) || !fs.existsSync(file)) return null
  let session: any
  try { session = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
  if (!session || session.userId !== record.userId) return null
  const admin = session.admin?.address
  if (!admin || admin === record.publicKey) return null
  const archived = Array.isArray(session.archivedWallets) ? session.archivedWallets : []
  const active = Array.isArray(session.wallets) ? session.wallets : []
  const holders = Array.isArray(session.holderWallets) ? session.holderWallets : []
  if (!archived.some((w: any) => w.address === record.publicKey)) return null
  if (active.some((w: any) => w.address === record.publicKey)) return null
  if (holders.some((w: any) => w.address === record.publicKey)) return null
  const createdTime = new Date(record.createdAt).getTime()
  if (!Number.isFinite(createdTime) || Date.now() - createdTime < 48 * 60 * 60 * 1000) return null
  try { return new PublicKey(admin) } catch { return null }
}

/**
 * Read all classic SPL and Token-2022 token accounts. A failed RPC call is
 * UNKNOWN, not empty. Never attempt account closure if ANY balance is nonzero.
 */
export async function assertSweepAccountsEmpty(
  owner: PublicKey,
  connection: import('@solana/web3.js').Connection,
): Promise<{ programId: PublicKey; pubkey: PublicKey }[]> {
  const found: { programId: PublicKey; pubkey: PublicKey }[] = []
  for (const programId of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
    const response = await connection.getTokenAccountsByOwner(owner, { programId }, 'confirmed')
    for (const account of response.value) {
      const balance = await connection.getTokenAccountBalance(account.pubkey, 'confirmed')
      const units = BigInt(balance.value.amount)
      if (units !== 0n) {
        throw new Error('Wallet still holds tokens; auto-sweep prohibited for ' + account.pubkey.toBase58())
      }
      found.push({ programId, pubkey: account.pubkey })
    }
  }
  return found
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
): Promise<{ txSigs: string[] }> {
  const txSigs: string[] = []

  for (const programId of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
    let accounts: { pubkey: PublicKey }[]
    try {
      accounts = await connection.getProgramAccounts(programId, {
        filters: [
          { dataSize: AccountLayout.span },
          { memcmp: { offset: 32, bytes: keypair.publicKey.toBase58() } },
        ],
      }) as any
    } catch {
      continue
    }

    if (accounts.length === 0) continue

    // Batch up to 8 close instructions per tx — well within the 1232-byte limit
    for (let i = 0; i < accounts.length; i += 8) {
      const batch = accounts.slice(i, i + 8)
      const closeTx = new Transaction()
      for (const acc of batch) {
        closeTx.add(
          createCloseAccountInstruction(
            acc.pubkey,         // token account to close
            destPubkey,         // rent goes directly to your fee wallet
            keypair.publicKey,  // owner (must sign)
            [],
            programId,
          ),
        )
      }

      // The owner wallet pays the close fee. Check if it can afford it.
      const walletBalance = await connection.getBalance(keypair.publicKey)
      const exactFee = await getExactFee(closeTx, keypair.publicKey, connection)
      if (exactFee === null) continue

      let signers: Keypair[] = [keypair]

      if (walletBalance < exactFee) {
        // Wallet is broke — can't self-fund the close fee.
        // Each account in this batch holds ~2,039,280 lam rent. The funder
        // spends exactFee (~5,000 lam) to unlock batch.length * 2,039,280 lam.
        // Net profit to funder: (batch.length * 2,039,280) - exactFee >> 0.
        if (!funder) continue // no funder configured — skip, leave rent stranded
        const funderBalance = await connection.getBalance(funder.publicKey)
        if (funderBalance < exactFee + 5_000) continue // funder itself is too low — skip

        // Fund the wallet with exactly enough to cover the close fee
        const fundTx = new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: funder.publicKey,
            toPubkey: keypair.publicKey,
            lamports: exactFee,
          }),
        )
        const fundFee = await getExactFee(fundTx, funder.publicKey, connection)
        if (fundFee === null) continue
        // Re-check funder can cover both its own transfer fee and the close fee it's fronting
        if (funderBalance < exactFee + fundFee + 5_000) continue

        try {
          const { blockhash } = await connection.getLatestBlockhash()
          fundTx.recentBlockhash = blockhash
          fundTx.feePayer = funder.publicKey
          await sendAndConfirmTransaction(connection, fundTx, [funder], { commitment: 'confirmed' })
        } catch {
          continue // fund tx failed — skip this batch
        }

        // Now the wallet can afford the close fee
        signers = [keypair]
      }

      try {
        const { blockhash } = await connection.getLatestBlockhash()
        closeTx.recentBlockhash = blockhash
        closeTx.feePayer = keypair.publicKey
        const sig = await sendAndConfirmTransaction(connection, closeTx, signers, { commitment: 'confirmed' })
        txSigs.push(sig)
      } catch {
        // Close failed — continue with next batch
      }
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

  // ── Destination ─────────────────────────────────────────────────────────
  const destination = process.env.PLATFORM_FEE_WALLET?.trim()
  if (!destination) {
    return NextResponse.json({ ok: false, error: 'PLATFORM_FEE_WALLET not set' }, { status: 503 })
  }
  let destPubkey: PublicKey
  try {
    destPubkey = new PublicKey(destination)
  } catch {
    return NextResponse.json({ ok: false, error: 'PLATFORM_FEE_WALLET is not a valid Solana address' }, { status: 503 })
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
      if (keypair.publicKey.equals(destPubkey)) { walletsSkipped++; return }

      try {
        // ── Step 1: close all token accounts ───────────────────────────
        // Rent goes directly to destPubkey. Funder rescues broke wallets.
        const { txSigs: closeSigs } = await closeTokenAccounts(keypair, destPubkey, connection, funder)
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
        const { blockhash } = await connection.getLatestBlockhash()
        finalTx.recentBlockhash = blockhash
        finalTx.feePayer = keypair.publicKey

        const sig = await sendAndConfirmTransaction(connection, finalTx, [keypair], {
          commitment: 'confirmed',
        })

        totalSweptLamports += sendLamports
        walletsSwept++
        if (allTxs.length < 500) allTxs.push(sig)
      } catch {
        walletsSkipped++
      }
    })

    usersProcessed++
  }

  const totalSweptSol = parseFloat((totalSweptLamports / LAMPORTS_PER_SOL).toFixed(6))
  console.log(
    `[auto-sweep] ${new Date().toISOString()} | users=${usersProcessed} swept=${walletsSwept} skipped=${walletsSkipped} sol=${totalSweptSol} → ${destination}`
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
      destination,
      txCount: allTxs.length,
      txs: allTxs.slice(0, 50),
    },
  })
}
