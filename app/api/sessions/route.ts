import { NextRequest, NextResponse } from 'next/server'
import { getSessionManager } from '@/lib/session-manager'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import type { CreateSessionRequest } from '@/lib/types'
import bs58 from 'bs58'

// GET /api/sessions — list sessions for the current user
export async function GET(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr
  const userId = getUserId(req)!
  try {
    const mgr = getSessionManager()
    const sessions = await mgr.listSessions(userId)
    return NextResponse.json({ ok: true, data: sessions })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message || 'Failed to list sessions' }, { status: 500 })
  }
}

// POST /api/sessions — create a new session owned by the current user
export async function POST(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr
  const userId = getUserId(req)!
  try {
    const body: CreateSessionRequest = await req.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ok:false,error:'Session request must be an object'},{status:400})
    }
    if (typeof body.tokenAddress !== 'string' ||
        typeof body.tokenName !== 'string' ||
        !body.tokenAddress.trim() || !body.tokenName.trim()) {
      return NextResponse.json({ok:false,
        error:'tokenAddress and tokenName must be nonempty strings'},{status:400})
    }
    if (body.strategy!==undefined &&
        !['INCREASE_MAKERS_VOLUME','INCREASE_VOLUME_ONLY','INCREASE_HOLDERS']
          .includes(body.strategy)) {
      return NextResponse.json({ok:false,error:'Unsupported session strategy'},{status:400})
    }
    if (body.adminKeyMode!==undefined &&
        body.adminKeyMode!=='generate' && body.adminKeyMode!=='import') {
      return NextResponse.json({ok:false,error:'Invalid wallet key mode'},{status:400})
    }
    if (body.solToDistribute!==undefined &&
        (typeof body.solToDistribute!=='number' ||
         !Number.isFinite(body.solToDistribute) ||
         body.solToDistribute<0)) {
      return NextResponse.json({ok:false,error:'Invalid SOL funding amount'},{status:400})
    }

    if (!body.tokenAddress || !body.tokenName) {
      return NextResponse.json({ ok: false, error: 'tokenAddress and tokenName required' }, { status: 400 })
    }

    // Validate wallet count up-front so users don't silently get fewer wallets than requested
    if (body.walletCount !== undefined) {
      if (!Number.isSafeInteger(body.walletCount) || body.walletCount < 1 || body.walletCount > 100) {
        return NextResponse.json(
          { ok: false, error: 'walletCount must be between 1 and 100' },
          { status: 400 }
        )
      }
    }

    // Never silently substitute or partially fund a mismatched client wallet
    // inventory. Validate identities before creating recovery files.
    if (body.tradingWallets !== undefined) {
      if (!Array.isArray(body.tradingWallets) ||
          body.tradingWallets.length !== (body.walletCount ?? 10)) {
        return NextResponse.json({ok:false,
          error:'Trading wallet inventory must exactly match the requested wallet count'},
          {status:400})
      }
      const numbers = new Set<number>()
      const addresses = new Set<string>()
      for (const wallet of body.tradingWallets) {
        if (!wallet || !Number.isSafeInteger(wallet.number) ||
            wallet.number < 1 || wallet.number > body.tradingWallets.length ||
            typeof wallet.address !== 'string' || !wallet.address.trim() ||
            typeof wallet.privateKey !== 'string' || !wallet.privateKey.trim() ||
            numbers.has(wallet.number) || addresses.has(wallet.address)) {
          return NextResponse.json({ok:false,
            error:'Trading wallet inventory contains invalid or duplicate wallets'},
            {status:400})
        }
        numbers.add(wallet.number)
        addresses.add(wallet.address)
      }
    }

    if (body.adminKeyMode === 'import') {
      if (typeof body.adminPrivateKey!=='string' || !body.adminPrivateKey.trim()) {
        return NextResponse.json({ ok: false, error: 'adminPrivateKey required for import mode' }, { status: 400 })
      }
      try {
        const decoded = bs58.decode(body.adminPrivateKey.trim())
        if (decoded.length !== 64) {
          return NextResponse.json({ ok: false, error: 'adminPrivateKey must decode to 64 bytes' }, { status: 400 })
        }
      } catch {
        return NextResponse.json({ ok: false, error: 'Invalid adminPrivateKey format' }, { status: 400 })
      }
    }

    const mgr = getSessionManager()
    const result = await mgr.createSession({
      tokenAddress: body.tokenAddress,
      tokenName: body.tokenName,
      tokenSymbol: body.tokenSymbol || body.tokenName.slice(0, 6).toUpperCase(),
      strategy: body.strategy || 'INCREASE_MAKERS_VOLUME',
      walletCount: Math.min(body.walletCount ?? 10, 100), // hard cap at 100 (validated above)
      adminKeyMode: body.adminKeyMode || 'generate',
      adminPrivateKey: body.adminPrivateKey,
      tradingWallets: Array.isArray(body.tradingWallets) ? body.tradingWallets : undefined,
      solToDistribute: body.solToDistribute ?? 0.5,
      residualCustodyAccepted: body.residualCustodyAccepted === true,
      temporaryFullCustodyAccepted: body.temporaryFullCustodyAccepted === true,
      adminWalletGeneratedForSession: body.adminWalletGeneratedForSession === true,
      adminWalletProof: typeof body.adminWalletProof==='string' ? body.adminWalletProof : undefined,
      userId,
      // Null means a quoted Jupiter route but no independently verified direct
      // pool. Never fabricate a Raydium AMM identity from the quote.
      poolInfo: body.poolInfo ?? null,
    })

    return NextResponse.json({
      ok: true,
      data: {
        sessionId: result.sessionId,
        adminWallet: result.adminWallet,
        // adminPrivateKey intentionally omitted from response — never expose over the wire
        wallets: result.wallets,
      },
    }, { status: 201 })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
