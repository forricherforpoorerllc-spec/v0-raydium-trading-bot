import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import {
  Keypair, PublicKey, Transaction, SystemProgram,
  sendAndConfirmTransaction, LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import bs58 from 'bs58'
import { decryptKey } from '@/lib/crypto'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { getSessionManager } from '@/lib/session-manager'
import { getConnectionWithFallback } from '@/lib/rpc'
import { recordFeeCollection } from '@/lib/analytics'

const TX_FEE_BUFFER = 10_000
const PLATFORM_FEE_WALLET = process.env.PLATFORM_FEE_WALLET || '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s'
const SWEEP_FEE_BPS = parseInt(process.env.PLATFORM_FEE_BPS || '150', 10)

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

// POST /api/sessions/:id/sweep
// Body: { target: string }  — destination wallet address
// Sweeps all SOL from all session wallets (including admin) to target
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
      { ok: false, error: 'Stop the session before sweeping funds' },
      { status: 409 },
    )
  }

  let body: { target?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  // targetPubkey resolved after loading session (defaults to admin if not provided)
  let explicitTarget = body.target?.trim() || null
  if (explicitTarget) {
    try {
      new PublicKey(explicitTarget) // validate
    } catch {
      return NextResponse.json({ ok: false, error: 'Invalid target address' }, { status: 400 })
    }
  }

  try {
    const session = loadSessionFile(id)
    const connection = await getConnectionWithFallback()

    const adminKeypair = Keypair.fromSecretKey(bs58.decode(decryptKey(session.admin.privateKey)))
    const targetPubkey = explicitTarget ? new PublicKey(explicitTarget) : adminKeypair.publicKey
    const feeWalletPubkey = new PublicKey(PLATFORM_FEE_WALLET)
    const txs: string[] = []
    let totalSweptLamports = 0
    let failedWallets = 0

    // Phase 1: drain all trading wallets → admin
    for (const w of (session.wallets || [])) {
      if (!w.privateKey) continue
      let kp: Keypair
      try {
        kp = Keypair.fromSecretKey(bs58.decode(decryptKey(w.privateKey)))
      } catch { continue }
      if (kp.publicKey.equals(adminKeypair.publicKey)) continue

      try {
        const lamports = await connection.getBalance(kp.publicKey)
        const sendLamports = lamports - TX_FEE_BUFFER
        if (sendLamports > 0) {
          const tx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: kp.publicKey,
              toPubkey: adminKeypair.publicKey,
              lamports: sendLamports,
            }),
          )
          const sig = await sendAndConfirmTransaction(connection, tx, [kp])
          totalSweptLamports += sendLamports
          txs.push(sig)
        }
      } catch {
        failedWallets++
      }
    }

    if (failedWallets > 0) {
      return NextResponse.json({
        ok: false,
        error: `Sweep was only partially completed. ${failedWallets} wallet(s) failed to drain; retry before forwarding funds.`,
        data: {
          sweptSol: parseFloat((totalSweptLamports / LAMPORTS_PER_SOL).toFixed(6)),
          failedWallets,
          txCount: txs.length,
          txs: txs.slice(0, 20),
        },
      }, { status: 409 })
    }

    const feeLamports = Math.floor(totalSweptLamports * SWEEP_FEE_BPS / 10_000)
    if (feeLamports > 0) {
      const feeTx = new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: adminKeypair.publicKey,
          toPubkey: feeWalletPubkey,
          lamports: feeLamports,
        }),
      )
      const feeSig = await sendAndConfirmTransaction(connection, feeTx, [adminKeypair])
      txs.push(feeSig)
      recordFeeCollection({
        sessionId: id,
        adminBalanceLamports: totalSweptLamports,
        feeLamports,
        walletCount: (session.wallets || []).length,
        txHash: feeSig,
      })
    }

    // Phase 3: forward session-swept funds to target (if target differs from admin).
    // We forward only what was recovered from this session's wallets (minus fee + tx buffer) —
    // never the full admin balance, which may contain unrelated funds.
    let totalLamports = totalSweptLamports - feeLamports
    if (!targetPubkey.equals(adminKeypair.publicKey)) {
      const forwardLamports = Math.max(0, totalSweptLamports - feeLamports - TX_FEE_BUFFER)
      if (forwardLamports > 0) {
        const fwdTx = new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: adminKeypair.publicKey,
            toPubkey: targetPubkey,
            lamports: forwardLamports,
          }),
        )
        const fwdSig = await sendAndConfirmTransaction(connection, fwdTx, [adminKeypair])
        totalLamports = forwardLamports
        txs.push(fwdSig)
      }
    }

    return NextResponse.json({
      ok: true,
      data: {
        amount: parseFloat((totalLamports / LAMPORTS_PER_SOL).toFixed(6)),
        txCount: txs.length,
        txs: txs.slice(0, 20),
      },
    })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
