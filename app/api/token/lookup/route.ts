import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth'

async function getPumpfunProgress(address: string): Promise<number | undefined> {
  try {
    const res = await fetch(`https://frontend-api.pump.fun/coins/${encodeURIComponent(address)}`, {
      cache: 'no-store',
    })
    if (!res.ok) return undefined

    const data = await res.json() as Record<string, unknown>
    const raw = (data.bonding_curve_progress ?? data.progress ?? data.complete) as number | boolean | undefined

    if (typeof raw === 'boolean') {
      return raw ? 100 : 0
    }
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      return undefined
    }

    const pct = raw <= 1 ? raw * 100 : raw
    return Math.max(0, Math.min(100, Number(pct.toFixed(2))))
  } catch {
    return undefined
  }
}

export async function GET(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  const address = req.nextUrl.searchParams.get('address')
  if (!address) {
    return NextResponse.json({ ok: false, error: 'Missing address' }, { status: 400 })
  }

  // Validate Solana address format (base58, 32-44 chars)
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) {
    return NextResponse.json({ ok: false, error: 'Invalid Solana address format' }, { status: 400 })
  }

  try {
    // Fetch from DexScreener with a short retry on transient errors
    let res: Response | null = null
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        res = await fetch(
          `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(address)}`,
          { next: { revalidate: 30 } },
        )
        if (res.ok || res.status < 500) break // success or non-retryable error
      } catch {
        if (attempt === 3) throw new Error('DexScreener unreachable')
      }
      await new Promise(r => setTimeout(r, 600 * attempt))
    }

    if (!res || !res.ok) {
      return NextResponse.json({ ok: false, error: 'Price feed temporarily unavailable. Try again in a moment.' }, { status: 502 })
    }

    let data: any
    try {
      data = await res.json()
    } catch {
      return NextResponse.json({ ok: false, error: 'DexScreener returned invalid data' }, { status: 502 })
    }
    const pairs = data.pairs || []

    // Find a Raydium pair on Solana
    const raydiumPair = pairs.find(
      (p: any) => p.dexId === 'raydium' && p.chainId === 'solana',
    ) || pairs.find(
      (p: any) => p.chainId === 'solana',
    )

    if (!raydiumPair) {
      // Distinguish between "unknown token" and "token exists but not on Solana"
      const hasPairs = pairs.length > 0
      const onOtherChain = hasPairs && !pairs.some((p: any) => p.chainId === 'solana')
      if (onOtherChain) {
        return NextResponse.json(
          { ok: false, error: 'Token found but not on Solana. Check the address.' },
          { status: 404 },
        )
      }
      // No pairs at all — new launch or wrong address
      return NextResponse.json(
        { ok: false, error: 'Token not indexed yet. If just launched, wait 2–5 minutes and try again.' },
        { status: 404 },
      )
    }

    const isPumpLike = String(raydiumPair.dexId || '').toLowerCase().includes('pump')
    const bondingCurvePct = isPumpLike ? await getPumpfunProgress(address) : undefined

    return NextResponse.json({
      ok: true,
      data: {
        token: {
          name: raydiumPair.baseToken?.name || '',
          symbol: raydiumPair.baseToken?.symbol || '',
          address: raydiumPair.baseToken?.address || address,
          decimals: 9,
          logoUrl: raydiumPair.info?.imageUrl || null,
        },
        priceUsd: raydiumPair.priceUsd || '0',
        poolInfo: {
          poolId: raydiumPair.pairAddress || '',
          poolType: isPumpLike ? 'bonding-curve' : (raydiumPair.dexId === 'raydium' ? 'AMM' : 'OTHER'),
          baseMint: raydiumPair.baseToken?.address || '',
          quoteMint: raydiumPair.quoteToken?.address || '',
          dex: raydiumPair.dexId,
          bondingCurvePct,
          priceUsd: raydiumPair.priceUsd || '0',
          priceNative: raydiumPair.priceNative || '0',
          volume24h: raydiumPair.volume?.h24 || 0,
          liquidity: raydiumPair.liquidity?.usd || 0,
          fdv: raydiumPair.fdv || 0,
          txns: {
            buys: raydiumPair.txns?.h24?.buys || 0,
            sells: raydiumPair.txns?.h24?.sells || 0,
          },
          pairUrl: raydiumPair.url || '',
        },
        pool: {
          poolId: raydiumPair.pairAddress || '',
          poolType: isPumpLike ? 'bonding-curve' : (raydiumPair.dexId === 'raydium' ? 'AMM' : 'OTHER'),
          baseMint: raydiumPair.baseToken?.address || '',
          quoteMint: raydiumPair.quoteToken?.address || '',
          dex: raydiumPair.dexId,
          bondingCurvePct,
          priceUsd: raydiumPair.priceUsd || '0',
          priceNative: raydiumPair.priceNative || '0',
          volume24h: raydiumPair.volume?.h24 || 0,
          liquidity: raydiumPair.liquidity?.usd || 0,
          fdv: raydiumPair.fdv || 0,
          txns: {
            buys: raydiumPair.txns?.h24?.buys || 0,
            sells: raydiumPair.txns?.h24?.sells || 0,
          },
          pairUrl: raydiumPair.url || '',
        },
      },
    })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
