import { NextRequest, NextResponse } from 'next/server'
import { Keypair, LAMPORTS_PER_SOL } from '@solana/web3.js'
import bs58 from 'bs58'
import { requireAuth } from '@/lib/auth'
import { getConnectionWithFallback } from '@/lib/rpc'
import { calculateDistributionBudget, requestedSolToLamports } from '@/lib/distribution-budget'

export async function POST(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  try {
    const body = await req.json() as {
      privateKey?: string
      requiredSol?: number // Legacy read-only balance check
      solToDistribute?: number
      walletCount?: number
      distributeTokens?: boolean
    }
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ ok: false, error: 'Valid preflight object required' }, { status: 400 })
    }
    const privateKey = typeof body.privateKey === 'string' ? body.privateKey.trim() : ''
    let requiredSol: number
    let distributionBudget: ReturnType<typeof calculateDistributionBudget> | undefined
    // For the actual volume cockpit, only the server's distribution budget
    // is authoritative. Do not trust an arbitrary browser-provided cushion.
    const fundingRequest = body.solToDistribute !== undefined || body.walletCount !== undefined
    if (fundingRequest) {
      try {
        if (typeof body.solToDistribute !== 'number') throw Error('solToDistribute must be numeric')
        const requestedLamports = requestedSolToLamports(body.solToDistribute)
        distributionBudget = calculateDistributionBudget({
          requestedLamports,
          walletCount: body.walletCount as number,
          // The initial wallet distribution handler charges no redistribution fee.
          // The 0.5% fee applies to finalized trades, not initial funding.
          // Keep preflight identical to /api/sessions/:id/wallets.
          feeBps: 0,
          // Conservative reserve if token distribution was requested; custody
          // may discover that no token ATA creation is actually necessary.
          includeTokenAtaReserve: body.distributeTokens === true,
        })
        requiredSol = distributionBudget.requiredLamports / LAMPORTS_PER_SOL
      } catch (err: any) {
        return NextResponse.json({ ok: false, error: err?.message || 'Invalid distribution budget' }, { status: 400 })
      }
    } else {
      requiredSol = Number(body.requiredSol ?? 0)
      if (!Number.isFinite(requiredSol) || requiredSol < 0) {
        return NextResponse.json({ ok: false, error: 'requiredSol must be nonnegative and finite' }, { status: 400 })
      }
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
          sufficient: distributionBudget
            ? Math.floor(balanceSol * LAMPORTS_PER_SOL) >= distributionBudget.requiredLamports
            : balanceSol >= requiredSol,
          ...(distributionBudget ? { distributionBudget } : {}) },
      })
    }

    const connection = await getConnectionWithFallback()
    const lamports = await connection.getBalance(keypair.publicKey)
    const balanceSol = lamports / LAMPORTS_PER_SOL
    const sufficient = distributionBudget
      ? lamports >= distributionBudget.requiredLamports
      : balanceSol >= requiredSol

    return NextResponse.json({
      ok: true,
      data: {
        address: keypair.publicKey.toBase58(),
        balanceSol,
        requiredSol,
        sufficient,
        ...(distributionBudget ? { distributionBudget } : {}),
      },
    })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Preflight failed' }, { status: 500 })
  }
}
