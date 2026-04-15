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

const TX_FEE_BUFFER = 10_000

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
    const allWallets = [session.admin, ...(session.wallets || [])]
    let totalLamports = 0
    const txs: string[] = []

    for (const w of allWallets) {
      if (!w.privateKey) continue
      let kp: Keypair
      try {
        kp = Keypair.fromSecretKey(bs58.decode(decryptKey(w.privateKey)))
      } catch { continue }

      // Skip if this wallet IS the target
      if (kp.publicKey.equals(targetPubkey)) continue

      try {
        const lamports = await connection.getBalance(kp.publicKey)
        const sendLamports = lamports - TX_FEE_BUFFER
        if (sendLamports > 0) {
          const tx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: kp.publicKey,
              toPubkey: targetPubkey,
              lamports: sendLamports,
            }),
          )
          const sig = await sendAndConfirmTransaction(connection, tx, [kp])
          totalLamports += sendLamports
          txs.push(sig)
        }
      } catch { /* wallet empty or failed */ }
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
