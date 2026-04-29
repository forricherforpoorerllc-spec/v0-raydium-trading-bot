import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import {
  Keypair, PublicKey, Transaction, SystemProgram,
  sendAndConfirmTransaction, LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import { getAssociatedTokenAddress, getAccount, closeAccount, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import bs58 from 'bs58'
import { getSessionManager } from '@/lib/session-manager'

// Vercel: allow up to 5 minutes for 100-wallet batch distribute/collect operations
export const maxDuration = 300
import { decryptKey } from '@/lib/crypto'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { getConnectionWithFallback } from '@/lib/rpc'
import { recordFeeCollection } from '@/lib/analytics'

const PLATFORM_FEE_WALLET = process.env.PLATFORM_FEE_WALLET || '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s'
const PLATFORM_FEE_BPS = parseInt(process.env.PLATFORM_FEE_BPS || '150', 10)
const TX_FEE_BUFFER = 10_000 // lamports
const DIST_JITTER_PERCENT = 25
const RECOVERY_BATCH = 10   // wallets processed concurrently; safe for all RPC tiers

function getSessionDir(): string {
  return process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')
}

function loadSessionFile(id: string): any {
  const dir = getSessionDir()
  const fileName = id.endsWith('_session.json') ? id : `${id}_session.json`
  const filePath = path.join(dir, fileName)
  if (!fs.existsSync(filePath)) throw new Error('Session not found')
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'))
}

function resolveDistributionTargetLamports(session: any, body: { solAmount?: number }): number {
  const requestedSol = Number.isFinite(body.solAmount)
    ? Number(body.solAmount)
    : Number(session.solToDistribute)

  if (!Number.isFinite(requestedSol) || requestedSol <= 0) {
    throw new Error('Session is missing a valid SOL distribution amount')
  }

  return Math.floor(requestedSol * LAMPORTS_PER_SOL)
}

// Run `fn` over `items` with at most `concurrency` in-flight at a time.
// Uses Promise.allSettled per batch so one failed wallet never blocks the rest.
async function batchProcess<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < items.length; i += concurrency) {
    await Promise.allSettled(items.slice(i, i + concurrency).map(fn))
  }
}

// Simple retry wrapper — retries `fn` up to `attempts` times with 1s backoff.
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

// GET /api/sessions/:id/wallets — get wallet balances for a session
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authErr = requireAuth(req)
  if (authErr) return authErr
  const { id } = await params
  const userId = getUserId(req)
  if (!userId) return NextResponse.json({ ok: false, error: 'User identity required' }, { status: 401 })
  const mgr = getSessionManager()

  if (!mgr.checkOwnership(id, userId)) {
    return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
  }

  const balances = await mgr.getWalletBalances(id)

  if (!balances.length) {
    return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
  }

  return NextResponse.json({
    ok: true,
    data: balances.map((wallet) => ({
      ...wallet,
      balance: wallet.sol,
    })),
  })
}

// POST /api/sessions/:id/wallets — distribute SOL to wallets or collect back
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authErr = requireAuth(req)
  if (authErr) return authErr
  const { id } = await params
  const userId = getUserId(req)
  if (!userId) return NextResponse.json({ ok: false, error: 'User identity required' }, { status: 401 })
  const mgr2 = getSessionManager()
  if (!mgr2.checkOwnership(id, userId)) {
    return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
  }
  let body: { action?: string; solAmount?: number }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  const { action } = body
  if (action !== 'distribute' && action !== 'collect') {
    return NextResponse.json({ ok: false, error: 'Invalid action' }, { status: 400 })
  }

  const status = mgr2.getStatus(id)
  if (status === 'running') {
    return NextResponse.json(
      { ok: false, error: 'Pause or stop the session before wallet fund operations' },
      { status: 409 },
    )
  }

  try {
    const session = loadSessionFile(id)
    const connection = await getConnectionWithFallback()
    const adminKeypair = Keypair.fromSecretKey(bs58.decode(decryptKey(session.admin.privateKey)))
    const wallets: any[] = session.wallets || []

    if (wallets.length === 0) {
      return NextResponse.json({ ok: false, error: 'No trading wallets in session' }, { status: 400 })
    }

    if (action === 'distribute') {
      // ── Distribute SOL from admin to trading wallets ──────────────────────
      const adminBalance = await connection.getBalance(adminKeypair.publicKey)
      const requestedLamports = resolveDistributionTargetLamports(session, body)
      const maxFeeLamports = Math.floor(requestedLamports * PLATFORM_FEE_BPS / 10000)
      const requiredLamports = requestedLamports + maxFeeLamports + TX_FEE_BUFFER * (wallets.length + 1)

      if (adminBalance < requiredLamports) {
        return NextResponse.json({
          ok: false,
          error: 'Insufficient admin balance for requested distribution',
          details: {
            balanceSol: adminBalance / LAMPORTS_PER_SOL,
            requiredSol: requiredLamports / LAMPORTS_PER_SOL,
            requestedSol: requestedLamports / LAMPORTS_PER_SOL,
          },
        }, { status: 400 })
      }

      const baseLamportsPerWallet = Math.floor(requestedLamports / wallets.length)
      const txs: string[] = []

      // Pre-compute jittered amounts and normalize so total never exceeds the requested amount.
      // Without normalization, random jitter (up to +25%) across N wallets could sum to more than
      // the configured funding target, causing the bot to over-fund wallets.
      const walletAmountList: { w: any; lamports: number }[] = wallets.map((w) => {
        const jitter = 1 + ((Math.random() * 2 - 1) * DIST_JITTER_PERCENT / 100)
        return { w, lamports: Math.floor(baseLamportsPerWallet * jitter) }
      })
      const rawTotal = walletAmountList.reduce((s, e) => s + e.lamports, 0)
      const scale = rawTotal > requestedLamports && rawTotal > 0 ? requestedLamports / rawTotal : 1
      if (scale < 1) {
        walletAmountList.forEach((e) => { e.lamports = Math.floor(e.lamports * scale) })
      }

      // Distribute to each wallet — batched parallel (RECOVERY_BATCH at a time)
      const distSigs: string[] = []
      const failedWallets: string[] = []
      let distributedLamports = 0

      await batchProcess(walletAmountList, RECOVERY_BATCH, async ({ w, lamports }) => {
        if (!w.privateKey || lamports <= 0) return

        try {
          let recipientPubkey: PublicKey
          try {
            recipientPubkey = Keypair.fromSecretKey(bs58.decode(decryptKey(w.privateKey))).publicKey
          } catch {
            recipientPubkey = new PublicKey(w.address)
          }

          const sig = await withRetry(() => {
            const tx = new Transaction().add(
              SystemProgram.transfer({
                fromPubkey: adminKeypair.publicKey,
                toPubkey: recipientPubkey,
                lamports,
              }),
            )
            return sendAndConfirmTransaction(connection, tx, [adminKeypair])
          })
          distSigs.push(sig)
          distributedLamports += lamports
        } catch {
          failedWallets.push(w.address || 'unknown-wallet')
        }
      })

      txs.push(...distSigs)

      // Collect platform fee based only on successfully distributed funds.
      const feeLamports = Math.floor(distributedLamports * PLATFORM_FEE_BPS / 10000)
      if (feeLamports > 0) {
        const feeTx = new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: adminKeypair.publicKey,
            toPubkey: new PublicKey(PLATFORM_FEE_WALLET),
            lamports: feeLamports,
          }),
        )
        const feeSig = await sendAndConfirmTransaction(connection, feeTx, [adminKeypair])
        txs.push(feeSig)
        recordFeeCollection({
          sessionId: id,
          adminBalanceLamports: distributedLamports,
          feeLamports,
          walletCount: wallets.length,
          txHash: feeSig,
        })
      }

      if (distributedLamports <= 0) {
        return NextResponse.json({
          ok: false,
          error: 'Distribution failed for all wallets. No funds were sent.',
          details: {
            requestedSol: parseFloat((requestedLamports / LAMPORTS_PER_SOL).toFixed(6)),
            failedWallets: failedWallets.length,
          },
        }, { status: 502 })
      }

      return NextResponse.json({
        ok: true,
        data: {
          action: 'distribute',
          requested: parseFloat((requestedLamports / LAMPORTS_PER_SOL).toFixed(6)),
          distributed: parseFloat((distributedLamports / LAMPORTS_PER_SOL).toFixed(6)),
          successfulWallets: distSigs.length,
          failedWallets: failedWallets.length,
          txCount: txs.length,
          txs: txs.slice(0, 20),
          ...(failedWallets.length > 0 ? { warning: 'Partial distribution completed. Some wallets failed and retained admin-side funds.' } : {}),
        },
      })
    }

    // ── Collect SOL + tokens from trading wallets back to admin ────────────
    const mintPubkey = session.tokenAddress ? new PublicKey(session.tokenAddress) : null
    let totalCollectedLamports = 0
    let totalTokensCollected = 0
    const txs: string[] = []

    // Ensure admin ATA exists before parallel collection begins (one-time check)
    let adminAta: PublicKey | null = null
    if (mintPubkey) {
      try {
        const { getAssociatedTokenAddress: getAta, createAssociatedTokenAccountInstruction, TOKEN_PROGRAM_ID: tpid } = await import('@solana/spl-token')
        adminAta = await getAta(mintPubkey, adminKeypair.publicKey)
        const adminAtaInfo = await connection.getAccountInfo(adminAta)
        if (!adminAtaInfo) {
          const { createTransferInstruction } = await import('@solana/spl-token')
          const initTx = new Transaction().add(
            createAssociatedTokenAccountInstruction(
              adminKeypair.publicKey, adminAta, adminKeypair.publicKey, mintPubkey,
            ),
          )
          await sendAndConfirmTransaction(connection, initTx, [adminKeypair])
        }
      } catch { adminAta = null }
    }

    // Collect in parallel batches of RECOVERY_BATCH — safe for all RPC tiers
    // Each wallet does its own sequential ops (token → close ATA → SOL) but
    // RECOVERY_BATCH wallets run concurrently per batch.
    const collectResults: { lamports: number; tokens: number; sigs: string[] }[] = []

    await batchProcess(wallets, RECOVERY_BATCH, async (w) => {
      if (!w.privateKey) return
      let walletKeypair: Keypair
      try {
        walletKeypair = Keypair.fromSecretKey(bs58.decode(decryptKey(w.privateKey)))
      } catch { return }

      const result = { lamports: 0, tokens: 0, sigs: [] as string[] }

      // Step 1: Collect tokens
      if (mintPubkey && adminAta) {
        try {
          const { getAssociatedTokenAddress: getAta, getAccount, createTransferInstruction, closeAccount } = await import('@solana/spl-token')
          const walletAta = await getAta(mintPubkey, walletKeypair.publicKey)
          const tokenAccount = await getAccount(connection, walletAta).catch(() => null)

          if (tokenAccount && tokenAccount.amount > BigInt(0)) {
            const sig = await withRetry(() => {
              const tx = new Transaction().add(
                createTransferInstruction(walletAta, adminAta!, walletKeypair.publicKey, tokenAccount.amount),
              )
              return sendAndConfirmTransaction(connection, tx, [adminKeypair, walletKeypair])
            })
            result.tokens += Number(tokenAccount.amount)
            result.sigs.push(sig)
          }

          // Close the wallet's ATA (rent goes back to admin)
          if (tokenAccount) {
            try {
              const closeSig = await withRetry(() =>
                closeAccount(connection, adminKeypair, walletAta, adminKeypair.publicKey, walletKeypair)
              )
              result.sigs.push(closeSig)
            } catch { /* may already be closed */ }
          }
        } catch { /* no ATA */ }
      }

      // Step 2: Sweep SOL
      try {
        const lamports = await connection.getBalance(walletKeypair.publicKey)
        const sendLamports = lamports - TX_FEE_BUFFER
        if (sendLamports > 0) {
          const sig = await withRetry(() => {
            const tx = new Transaction().add(
              SystemProgram.transfer({
                fromPubkey: walletKeypair.publicKey,
                toPubkey: adminKeypair.publicKey,
                lamports: sendLamports,
              }),
            )
            return sendAndConfirmTransaction(connection, tx, [walletKeypair])
          })
          result.lamports += sendLamports
          result.sigs.push(sig)
        }
      } catch { /* wallet empty */ }

      collectResults.push(result)
    })

    for (const r of collectResults) {
      totalCollectedLamports += r.lamports
      totalTokensCollected += r.tokens
      txs.push(...r.sigs)
    }

    return NextResponse.json({
      ok: true,
      data: {
        action: 'collect',
        solCollected: parseFloat((totalCollectedLamports / LAMPORTS_PER_SOL).toFixed(6)),
        tokensCollected: totalTokensCollected,
        txCount: txs.length,
        txs: txs.slice(0, 20),
      },
    })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
