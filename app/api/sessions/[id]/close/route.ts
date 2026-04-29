import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import {
  Keypair, PublicKey, Transaction, SystemProgram,
  sendAndConfirmTransaction, LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import {
  getAssociatedTokenAddress, getAccount, burnChecked, closeAccount,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token'

// Vercel: allow up to 5 minutes for 100-wallet batch close operations
export const maxDuration = 300
import bs58 from 'bs58'
import { decryptKey } from '@/lib/crypto'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { getSessionManager } from '@/lib/session-manager'
import { getConnectionWithFallback } from '@/lib/rpc'
import { recordFeeCollection } from '@/lib/analytics'

const TX_FEE_BUFFER = 10_000 // lamports — keep reserve for fees
const RECOVERY_BATCH = 10   // wallets processed concurrently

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

async function batchProcess<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < items.length; i += concurrency) {
    await Promise.allSettled(items.slice(i, i + concurrency).map(fn))
  }
}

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

// POST /api/sessions/:id/close
// Burns all token balances, closes SPL accounts, sweeps SOL back to admin
export async function POST(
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

  if (mgr.getStatus(id) === 'running') {
    return NextResponse.json(
      { ok: false, error: 'Stop the session before closing and recovering funds' },
      { status: 409 },
    )
  }

  // DRY_RUN mode: skip all on-chain ops, just delete the session file
  if (process.env.DRY_RUN === 'true') {
    const dir = getSessionDir()
    const fileName = id.endsWith('_session.json') ? id : `${id}_session.json`
    const filePath = path.join(dir, fileName)
    if (fs.existsSync(filePath)) {
      try { fs.unlinkSync(filePath) } catch { /* non-fatal */ }
    }
    const flagPath = path.join(dir, `${id}_sellall.flag`)
    if (fs.existsSync(flagPath)) {
      try { fs.unlinkSync(flagPath) } catch { /* ignore */ }
    }
    return NextResponse.json({
      ok: true,
      data: { tokensBurned: 0, accountsClosed: 0, solRecovered: 0, txCount: 0, txs: [] },
    })
  }

  try {
    const session = loadSessionFile(id)
    const connection = await getConnectionWithFallback()

    const adminKeypair = Keypair.fromSecretKey(bs58.decode(decryptKey(session.admin.privateKey)))
    const mintPubkey = session.tokenAddress ? new PublicKey(session.tokenAddress) : null

    const wallets: any[] = session.wallets || []
    let tokensBurned = 0
    let accountsClosed = 0
    let solRecoveredLamports = 0
    const txs: string[] = []

    // Fetch token decimals once if we have a mint
    let tokenDecimals = 9
    if (mintPubkey) {
      try {
        const mintInfo = await connection.getParsedAccountInfo(mintPubkey)
        const data = (mintInfo.value?.data as any)?.parsed?.info
        if (data?.decimals !== undefined) tokenDecimals = data.decimals
      } catch { /* default to 9 */ }
    }

    // Recover all wallets in parallel batches — RECOVERY_BATCH concurrent at a time.
    // Each wallet burns its tokens, closes its ATA, then sweeps SOL (sequential within wallet).
    // Between batches is fully sequential so totals accumulate safely.
    const closeResults: { burned: number; closed: number; lamports: number; sigs: string[]; failed: boolean }[] = []

    await batchProcess(wallets, RECOVERY_BATCH, async (w) => {
      const result = { burned: 0, closed: 0, lamports: 0, sigs: [] as string[], failed: false }
      if (!w.privateKey) {
        result.failed = true
        closeResults.push(result)
        return
      }
      let walletKeypair: Keypair
      try {
        walletKeypair = Keypair.fromSecretKey(bs58.decode(decryptKey(w.privateKey)))
      } catch {
        result.failed = true
        closeResults.push(result)
        return
      }

      // Burn tokens and close ATA if mint is known
      if (mintPubkey) {
        try {
          const ata = await getAssociatedTokenAddress(mintPubkey, walletKeypair.publicKey)
          const tokenAccount = await getAccount(connection, ata).catch(() => null)
          if (tokenAccount && tokenAccount.amount > BigInt(0)) {
            const burnTx = await withRetry(() =>
              burnChecked(
                connection,
                adminKeypair,
                ata,
                mintPubkey!,
                walletKeypair,
                tokenAccount.amount,
                tokenDecimals,
              )
            )
            result.burned += Number(tokenAccount.amount) / Math.pow(10, tokenDecimals)
            result.sigs.push(burnTx)
          }
          if (tokenAccount) {
            try {
              const closeTx = await withRetry(() =>
                closeAccount(connection, adminKeypair, ata, adminKeypair.publicKey, walletKeypair)
              )
              result.closed++
              result.sigs.push(closeTx)
            } catch { /* may already be closed */ }
          }
        } catch {
          result.failed = true
        }
      }

      // Sweep SOL back to admin
      try {
        const lamports = await connection.getBalance(walletKeypair.publicKey)
        const sendLamports = lamports - TX_FEE_BUFFER
        if (sendLamports > 0) {
          const sig = await withRetry(() => {
            const sweepTx = new Transaction().add(
              SystemProgram.transfer({
                fromPubkey: walletKeypair.publicKey,
                toPubkey: adminKeypair.publicKey,
                lamports: sendLamports,
              }),
            )
            return sendAndConfirmTransaction(connection, sweepTx, [walletKeypair])
          })
          result.lamports += sendLamports
          result.sigs.push(sig)
        }
      } catch {
        result.failed = true
      }

      closeResults.push(result)
    })

    for (const r of closeResults) {
      tokensBurned += r.burned
      accountsClosed += r.closed
      solRecoveredLamports += r.lamports
      txs.push(...r.sigs)
    }

    const failedWallets = closeResults.filter((r) => r.failed).length
    if (failedWallets > 0) {
      return NextResponse.json({
        ok: false,
        error: `Close only partially recovered funds. ${failedWallets} wallet(s) failed; session remains so you can retry.`,
        data: {
          tokensBurned: parseFloat(tokensBurned.toFixed(4)),
          accountsClosed,
          solRecovered: parseFloat((solRecoveredLamports / LAMPORTS_PER_SOL).toFixed(6)),
          failedWallets,
          txCount: txs.length,
          txs: txs.slice(0, 20),
        },
      }, { status: 409 })
    }

    let closedFeeLamports = 0
    if (solRecoveredLamports > 0) {
      const PLATFORM_FEE_WALLET = process.env.PLATFORM_FEE_WALLET || '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s'
      const CLOSE_FEE_BPS = parseInt(process.env.PLATFORM_FEE_BPS || '150', 10)
      closedFeeLamports = Math.floor(solRecoveredLamports * CLOSE_FEE_BPS / 10_000)
      const feeLamports = closedFeeLamports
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
          adminBalanceLamports: solRecoveredLamports,
          feeLamports,
          walletCount: wallets.length,
          txHash: feeSig,
        })
      }
    }

    // Delete session file so the session is no longer accessible
    const dir = getSessionDir()
    const fileName = id.endsWith('_session.json') ? id : `${id}_session.json`
    const filePath = path.join(dir, fileName)
    if (fs.existsSync(filePath)) {
      try { fs.unlinkSync(filePath) } catch { /* non-fatal */ }
    }
    // Clean up any flag files
    const flagPath = path.join(dir, `${id}_sellall.flag`)
    if (fs.existsSync(flagPath)) {
      try { fs.unlinkSync(flagPath) } catch { /* ignore */ }
    }

    return NextResponse.json({
      ok: true,
      data: {
        tokensBurned: parseFloat(tokensBurned.toFixed(4)),
        accountsClosed,
        solRecovered: parseFloat(((solRecoveredLamports - closedFeeLamports) / LAMPORTS_PER_SOL).toFixed(6)),
        txCount: txs.length,
        txs: txs.slice(0, 20), // cap response size
      },
    })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
