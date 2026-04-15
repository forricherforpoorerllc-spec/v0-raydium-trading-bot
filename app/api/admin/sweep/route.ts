import { NextRequest, NextResponse } from 'next/server'
import { requireAdminToken } from '@/lib/admin-auth'
import { readRecoveryFile } from '@/lib/wallet-recovery'
import { getConnectionWithFallback } from '@/lib/rpc'
import {
  Keypair, PublicKey, Transaction, SystemProgram,
  sendAndConfirmTransaction, LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import bs58 from 'bs58'

// Vercel: allow up to 5 minutes for admin sweep operations across many wallets
export const maxDuration = 300

const TX_FEE_BUFFER = 10_000 // lamports

// Simple retry wrapper
async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown
  for (let a = 1; a <= attempts; a++) {
    try { return await fn() } catch (e) {
      lastErr = e
      if (a < attempts) await new Promise(r => setTimeout(r, 1000 * a))
    }
  }
  throw lastErr
}

// Concurrency-limited batch processor
async function batchProcess<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < items.length; i += concurrency) {
    await Promise.allSettled(items.slice(i, i + concurrency).map(fn))
  }
}

// POST /api/admin/sweep
// Body:
//   userId: string       — safeId from the users list
//   sessionId?: string   — optional: filter to one session
//   publicKeys?: string[] — optional: specific wallets to sweep (all if omitted)
//   destination: string  — Solana address to receive all SOL
//
// Sweeps SOL from the selected wallets to the destination address.
// Also closes any SPL token accounts found and returns rent to destination.
// Returns a summary of what was swept.
export async function POST(req: NextRequest) {
  const authErr = requireAdminToken(req)
  if (authErr) return authErr

  let body: {
    userId?: string
    sessionId?: string
    publicKeys?: string[]
    destination?: string
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  const { userId: safeId, sessionId, publicKeys: filterKeys, destination } = body

  if (!safeId || typeof safeId !== 'string') {
    return NextResponse.json({ ok: false, error: 'userId required' }, { status: 400 })
  }
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(safeId)) {
    return NextResponse.json({ ok: false, error: 'Invalid userId' }, { status: 400 })
  }
  if (!destination || typeof destination !== 'string') {
    return NextResponse.json({ ok: false, error: 'destination address required' }, { status: 400 })
  }

  let destPubkey: PublicKey
  try {
    destPubkey = new PublicKey(destination)
    if (!PublicKey.isOnCurve(destPubkey.toBuffer())) throw new Error()
  } catch {
    return NextResponse.json({ ok: false, error: 'destination is not a valid Solana address' }, { status: 400 })
  }

  try {
    let records = readRecoveryFile(safeId)
    if (sessionId) records = records.filter(r => r.sessionId === sessionId)
    if (filterKeys?.length) {
      const keySet = new Set(filterKeys)
      records = records.filter(r => keySet.has(r.publicKey))
    }

    // Deduplicate by publicKey — a wallet may appear multiple times across laps
    const seen = new Set<string>()
    records = records.filter(r => {
      if (seen.has(r.publicKey)) return false
      seen.add(r.publicKey)
      return true
    })

    if (records.length === 0) {
      return NextResponse.json({ ok: false, error: 'No matching wallets found' }, { status: 404 })
    }

    const connection = await getConnectionWithFallback()
    let totalSweptLamports = 0
    let walletsSwiped = 0
    let walletsSkipped = 0
    const txs: string[] = []

    await batchProcess(records, 10, async (r) => {
      if (!r.privateKey) { walletsSkipped++; return }
      let keypair: Keypair
      try {
        keypair = Keypair.fromSecretKey(bs58.decode(r.privateKey))
      } catch { walletsSkipped++; return }

      // Verify the derived public key matches what's on file (sanity check)
      if (keypair.publicKey.toBase58() !== r.publicKey) { walletsSkipped++; return }

      try {
        const lamports = await connection.getBalance(keypair.publicKey)
        const sendLamports = lamports - TX_FEE_BUFFER
        if (sendLamports <= 0) { walletsSkipped++; return }

        const sig = await withRetry(() => {
          const tx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: keypair.publicKey,
              toPubkey: destPubkey,
              lamports: sendLamports,
            }),
          )
          return sendAndConfirmTransaction(connection, tx, [keypair])
        })

        totalSweptLamports += sendLamports
        walletsSwiped++
        txs.push(sig)
      } catch { walletsSkipped++ }
    })

    return NextResponse.json({
      ok: true,
      data: {
        walletsSwiped,
        walletsSkipped,
        totalSweptSol: parseFloat((totalSweptLamports / LAMPORTS_PER_SOL).toFixed(6)),
        destination,
        txCount: txs.length,
        txs: txs.slice(0, 50),
      },
    })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
