import { NextRequest, NextResponse } from 'next/server'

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
  const address = req.nextUrl.searchParams.get('address')
  if (!address) {
    return NextResponse.json({ ok: false, error: 'Missing address' }, { status: 400 })
  }

  try {
    // Fetch from DexScreener public API
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(address)}`,
      { next: { revalidate: 30 } },
    )

    if (!res.ok) {
      return NextResponse.json({ ok: false, error: 'DexScreener API error' }, { status: 502 })
    }

    const data = await res.json()
    const pairs = data.pairs || []

    // Find a Raydium pair on Solana
    const raydiumPair = pairs.find(
      (p: any) => p.dexId === 'raydium' && p.chainId === 'solana',
    ) || pairs.find(
      (p: any) => p.chainId === 'solana',
    )

    if (!raydiumPair) {
      return NextResponse.json({ ok: false, error: 'No Solana pool found' }, { status: 404 })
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
          pairUrl: raydiumPair.url || '',
        },
      },
    })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
