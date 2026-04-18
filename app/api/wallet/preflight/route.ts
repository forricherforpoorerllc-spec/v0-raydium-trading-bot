import { NextRequest, NextResponse } from 'next/server'
import { Connection, Keypair, LAMPORTS_PER_SOL } from '@solana/web3.js'
import bs58 from 'bs58'
import { requireAuth } from '@/lib/auth'

export async function POST(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  try {
    const body = await req.json() as { privateKey?: string; requiredSol?: number }
    const privateKey = body.privateKey?.trim()
    const requiredSol = Number(body.requiredSol || 0)

    if (!privateKey) {
      return NextResponse.json({ ok: false, error: 'privateKey is required' }, { status: 400 })
    }

    let keypair: Keypair
    try {
      keypair = Keypair.fromSecretKey(bs58.decode(privateKey))
    } catch {
      return NextResponse.json({ ok: false, error: 'Invalid private key' }, { status: 400 })
    }

    // In DRY_RUN mode (test/sim environment) skip RPC and return simulated balance
    if (process.env.DRY_RUN === 'true') {
      const balanceSol = parseFloat(process.env.SIM_INITIAL_SOL || '1')
      return NextResponse.json({
        ok: true,
        data: { address: keypair.publicKey.toBase58(), balanceSol, requiredSol, sufficient: true },
      })
    }

    const rpcUrl = process.env.RPC_URL || ''
    if (!rpcUrl) {
      return NextResponse.json({ ok: false, error: 'RPC_URL not configured' }, { status: 500 })
    }

    const connection = new Connection(rpcUrl, 'confirmed')
    const lamports = await connection.getBalance(keypair.publicKey)
    const balanceSol = lamports / LAMPORTS_PER_SOL
    const sufficient = balanceSol >= requiredSol

    return NextResponse.json({
      ok: true,
      data: {
        address: keypair.publicKey.toBase58(),
        balanceSol,
        requiredSol,
        sufficient,
      },
    })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Preflight failed' }, { status: 500 })
  }
}
