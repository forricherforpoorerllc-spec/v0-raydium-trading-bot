import { NextRequest, NextResponse } from 'next/server'
import { getSessionManager } from '@/lib/session-manager'
import type { CreateSessionRequest } from '@/lib/types'

// GET /api/sessions — list all sessions
export async function GET() {
  try {
    const mgr = getSessionManager()
    const sessions = await mgr.listSessions()
    return NextResponse.json({ ok: true, data: sessions })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message || 'Failed to list sessions' }, { status: 500 })
  }
}

// POST /api/sessions — create a new session
export async function POST(req: NextRequest) {
  try {
    const body: CreateSessionRequest = await req.json()

    if (!body.tokenAddress || !body.tokenName) {
      return NextResponse.json({ ok: false, error: 'tokenAddress and tokenName required' }, { status: 400 })
    }

    const mgr = getSessionManager()
    const result = await mgr.createSession({
      tokenAddress: body.tokenAddress,
      tokenName: body.tokenName,
      tokenSymbol: body.tokenSymbol || body.tokenName.slice(0, 6).toUpperCase(),
      strategy: body.strategy || 'INCREASE_MAKERS_VOLUME',
      walletCount: Math.min(body.walletCount ?? 10, 50), // cap at 50
      adminKeyMode: body.adminKeyMode || 'generate',
      adminPrivateKey: body.adminPrivateKey,
      solToDistribute: body.solToDistribute ?? 0.5,
      poolInfo: body.poolInfo || {
        poolId: '',
        poolType: 'AMM',
        baseMint: body.tokenAddress,
        quoteMint: 'So11111111111111111111111111111111111111112',
      },
    })

    return NextResponse.json({ ok: true, data: result }, { status: 201 })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
