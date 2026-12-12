import { NextRequest, NextResponse } from 'next/server'
import { Keypair, LAMPORTS_PER_SOL } from '@solana/web3.js'
import bs58 from 'bs58'
import { requireAuth } from '@/lib/auth'
import { getConnectionWithFallback } from '@/lib/rpc'

export async function POST(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  try {
    const body = await req.json() as { privateKey?: string; requiredSol?: number }
    const privateKey = body.privateKey?.trim()
    const requiredSol = Number(body.requiredSol ?? 0)
    if (!Number.isFinite(requiredSol) || requiredSol < 0) {
      return NextResponse.json({ok:false,error:'requiredSol must be a nonnegative finite amount'},{status:400})
    }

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
      if (!Number.isFinite(balanceSol) || balanceSol < 0)
        throw Error('Invalid simulated wallet balance')
      return NextResponse.json({
        ok: true,
        data: { address: keypair.publicKey.toBase58(), balanceSol, requiredSol,
          sufficient: balanceSol >= requiredSol },
      })
    }

    const connection = await getConnectionWithFallback()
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
