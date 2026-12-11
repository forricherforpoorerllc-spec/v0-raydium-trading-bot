import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import {
  Keypair, PublicKey, Transaction, SystemProgram,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import {
  createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction,
  getAccount, getAssociatedTokenAddressSync, getMint,
} from '@solana/spl-token'
import bs58 from 'bs58'
import { getSessionManager } from '@/lib/session-manager'

// Vercel: allow up to 5 minutes for 100-wallet batch distribute/collect operations
export const maxDuration = 300
import { decryptKey } from '@/lib/crypto'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { getConnectionWithFallback } from '@/lib/rpc'
import { recordFeeCollection } from '@/lib/analytics'
import { resolveTokenProgram, readTokenCustodySnapshot } from '@/src/walletTokenCustody'
import { submitCustodyTransfer } from '@/src/custodySettlement'
import { reconcileCustodyJournal } from '@/src/custodyJournal'
import { reconcileTradeJournal } from '@/src/tradeJournal'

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

// All custody operations sign once and require a verified receipt; never blindly retry.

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

  // This API executes RPC-signed transfers and has no shared synthetic ledger.
  // Fail closed in dry-run instead of silently sending real funds.
  if (process.env.DRY_RUN === 'true') {
    return NextResponse.json({ok:false,error:'DRY_RUN_CUSTODY_BROADCAST_DISABLED'},{status:409})
  }

  const status = mgr2.getStatus(id)
  if (status === 'running' || status === 'paused' || status === 'stopping') {
    return NextResponse.json(
      { ok: false, error: 'Pause or stop the session before wallet fund operations' },
      { status: 409 },
    )
  }

  try {
    return await mgr2.withCustodyLock(id, async () => {
    const session = loadSessionFile(id)
    const connection = await getConnectionWithFallback()
    const trades = await reconcileTradeJournal(connection, id)
    if (trades.unresolved > 0 || trades.failed > 0) {
      return NextResponse.json({ok:false,error:'Unresolved swap or Jito receipts; reconcile before moving funds',unresolved:trades.unresolved},{status:409})
    }
    const journal = await reconcileCustodyJournal(connection, id)
    if (journal.unresolved > 0 || journal.failed > 0) {
      return NextResponse.json({ok:false,error:'Unresolved prior custody transactions; reconcile signatures before moving funds',unresolved:journal.unresolved},{status:409})
    }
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
      const recipientKeys = await Promise.all(wallets.map(async (w: any) => {
        if (!w.privateKey) throw new Error('Cannot fund wallet without its recoverable key')
        const kp = Keypair.fromSecretKey(bs58.decode(decryptKey(w.privateKey)))
        if (kp.publicKey.toBase58() !== w.address) throw new Error('Stored wallet address/key mismatch')
        const alreadyFunded = await connection.getBalance(kp.publicKey, 'confirmed')
        if (alreadyFunded > 0) {
          throw new Error('Wallet already contains SOL; refuse duplicate distribution until reconciled: ' + w.address)
        }
        return kp.publicKey
      }))
      const walletAmountList: { w: any; lamports: number }[] = wallets.map((w) => {
        const jitter = 1 + ((Math.random() * 2 - 1) * DIST_JITTER_PERCENT / 100)
        return { w, lamports: Math.floor(baseLamportsPerWallet * jitter) }
      })
      const rawTotal = walletAmountList.reduce((s, e) => s + e.lamports, 0)
      const scale = rawTotal > requestedLamports && rawTotal > 0 ? requestedLamports / rawTotal : 1
      if (scale < 1) {
        walletAmountList.forEach((e) => { e.lamports = Math.floor(e.lamports * scale) })
      }

      if (walletAmountList.some(e => e.lamports < 2_000_000)) {
        return NextResponse.json({ok:false,error:'Distribution plan would underfund a wallet below 0.002 SOL; use fewer wallets or more SOL'},{status:400})
      }
      // Distribute to each wallet — custody signatures are persisted before send.
      const distSigs: string[] = []
      const failedWallets: string[] = []
      let distributedLamports = 0

      await batchProcess(walletAmountList, RECOVERY_BATCH, async ({ w, lamports }) => {
        if (!w.privateKey || lamports <= 0) {
          failedWallets.push(w.address || 'unrecoverable-wallet')
          return
        }
        try {
          const recipientPubkey = recipientKeys[wallets.findIndex((item: any) => item.address === w.address)]
          if (!recipientPubkey) throw new Error('Wallet funding recipient inventory changed')
          const tx = new Transaction().add(SystemProgram.transfer({
            fromPubkey: adminKeypair.publicKey,
            toPubkey: recipientPubkey,
            lamports,
          }))
          // The exact signature is fsync'd before any broadcast, and an
          // uncertain response is NEVER retried with a different blockhash.
          const sig = await submitCustodyTransfer(connection, tx, adminKeypair, [], {sessionId:id})
          distSigs.push(sig)
          distributedLamports += lamports
        } catch {
          failedWallets.push(w.address || 'unknown-wallet')
        }
      })

      txs.push(...distSigs)

      // Partial funding is NOT successful. Never reissue transfers to funded
      // addresses without reconciling the exact signed receipts first.
      if (failedWallets.length > 0) {
        return NextResponse.json({ok:false,error:'Partial or uncertain wallet funding; inspect custody journal and wallet balances before retrying',data:{successfulWallets:distSigs.length,failedWallets,txs}},{status:409})
      }
      // Collect platform fee only after all planned wallets are confirmed.
      const feeLamports = Math.floor(distributedLamports * PLATFORM_FEE_BPS / 10000)
      if (feeLamports > 0) {
        const feeTx = new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: adminKeypair.publicKey,
            toPubkey: new PublicKey(PLATFORM_FEE_WALLET),
            lamports: feeLamports,
          }),
        )
        const feeSig = await submitCustodyTransfer(connection, feeTx, adminKeypair, [], {sessionId:id})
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

    // ── Collect all accounts for the session mint before any SOL sweep ────
    // Preserve arbitrary non-ATA token accounts and Token-2022 compatibility.
    const mintPubkey = session.tokenAddress ? new PublicKey(session.tokenAddress) : null
    if (!mintPubkey) return NextResponse.json({ok:false,error:'Session is missing a token mint'},{status:400})
    const tokenProgram = await resolveTokenProgram(connection, mintPubkey)
    const mintInfo = await getMint(connection, mintPubkey, 'confirmed', tokenProgram)
    const adminAta = getAssociatedTokenAddressSync(mintPubkey, adminKeypair.publicKey, false, tokenProgram)
    if (!(await connection.getAccountInfo(adminAta, 'confirmed'))) {
      const create = new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(
        adminKeypair.publicKey, adminAta, adminKeypair.publicKey, mintPubkey, tokenProgram,
      ))
      await submitCustodyTransfer(connection, create, adminKeypair, [], {sessionId:id})
    }
    const adminTokenAccount = await getAccount(connection, adminAta, 'confirmed', tokenProgram)
    if (!adminTokenAccount.owner.equals(adminKeypair.publicKey) || !adminTokenAccount.mint.equals(mintPubkey) || adminTokenAccount.isFrozen) {
      throw new Error('Admin custody token account failed owner/mint/frozen verification')
    }

    const txs: string[] = []
    const failedWallets: string[] = []
    let totalCollectedLamports = 0
    let totalCollectedTokenUnits = 0n
    for (const w of wallets) {
      try {
        if (!w.privateKey) throw new Error('Missing wallet recovery key')
        const walletKeypair = Keypair.fromSecretKey(bs58.decode(decryptKey(w.privateKey)))
        if (walletKeypair.publicKey.toBase58() !== w.address) throw new Error('Wallet key/address mismatch')
        const tokenSnapshot = await readTokenCustodySnapshot(connection, walletKeypair.publicKey, mintPubkey)
        for (const account of tokenSnapshot.accounts) {
          if (account.amount === 0n) continue
          if (account.isFrozen) throw new Error('Frozen token account prevents collection')
          const transfer = new Transaction().add(createTransferCheckedInstruction(
            account.address, mintPubkey, adminAta, walletKeypair.publicKey,
            account.amount, tokenSnapshot.decimals, [], tokenSnapshot.programId,
          ))
          const sig = await submitCustodyTransfer(connection, transfer, adminKeypair, [walletKeypair], {sessionId:id})
          txs.push(sig)
          totalCollectedTokenUnits += account.amount
        }
        const remaining = await readTokenCustodySnapshot(connection, walletKeypair.publicKey, mintPubkey)
        if (remaining.totalAmount !== 0n) throw new Error('Confirmed transfers did not empty the session token holdings')
        // An RPC failure must never be interpreted as an empty wallet.
        const balance = await connection.getBalance(walletKeypair.publicKey, 'confirmed')
        const sendLamports = balance - TX_FEE_BUFFER
        if (sendLamports > 0) {
          const transfer = new Transaction().add(SystemProgram.transfer({
            fromPubkey: walletKeypair.publicKey,
            toPubkey: adminKeypair.publicKey,
            lamports: sendLamports,
          }))
          const sig = await submitCustodyTransfer(connection, transfer, adminKeypair, [walletKeypair], {sessionId:id})
          txs.push(sig)
          totalCollectedLamports += sendLamports
          const afterSol = await connection.getBalance(walletKeypair.publicKey, 'confirmed')
          if (afterSol > TX_FEE_BUFFER) throw new Error('SOL collection did not settle as expected')
        }
      } catch {
        failedWallets.push(w.address || 'unknown-wallet')
      }
    }
    const responseData = {
      action:'collect',
      solCollected:totalCollectedLamports / LAMPORTS_PER_SOL,
      tokensCollected: Number(totalCollectedTokenUnits) / 10 ** mintInfo.decimals,
      tokenUnitsCollected:totalCollectedTokenUnits.toString(),
      txCount:txs.length,
      txs:txs.slice(0,50),
      failedWallets,
    }
    if (failedWallets.length > 0) {
      return NextResponse.json({ok:false,error:'Incomplete wallet recovery: token/SOL receipts or balances unresolved',data:responseData},{status:409})
    }
    return NextResponse.json({ok:true,data:responseData})
    })
  } catch (err: any) {
    const message = err instanceof Error ? err.message : String(err)
    const conflict = /CUSTODY_|SESSION_|already contains SOL|unresolved|prior funding/i.test(message)
    return NextResponse.json({ok:false,error:message},{status:conflict?409:500})
  }
}
