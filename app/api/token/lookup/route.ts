import { NextRequest, NextResponse } from 'next/server'
import { PublicKey } from '@solana/web3.js'
import { getMint, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token'
import { getConnectionWithFallback } from '@/lib/rpc'
import { resolveTokenProgram } from '@/src/walletTokenCustody'
import { getPoolInfoForToken } from '@/src/pool-keys'
import { getJupiterRouteQuote } from '@/src/jupiterQuote'
import { requireAuth } from '@/lib/auth'
import {selectVerifiedSolDisplayPair} from '@/lib/sol-price-pair'

export const runtime='nodejs'
export const dynamic='force-dynamic'

const WSOL='So11111111111111111111111111111111111111112'

async function pumpProgress(mint:string):Promise<number|undefined>{
  try {
    const response=await fetch('https://frontend-api.pump.fun/coins/'+encodeURIComponent(mint),
      {cache:'no-store'})
    if(!response.ok)return undefined
    const data=await response.json() as Record<string,unknown>
    const raw=data.bonding_curve_progress ?? data.progress ?? data.complete
    if(typeof raw==='boolean')return raw?100:0
    if(typeof raw!=='number'||!Number.isFinite(raw))return undefined
    return Math.min(100,Math.max(0,Number((raw<=1?raw*100:raw).toFixed(2))))
  }catch{return undefined}
}

/**
 * One source of truth for the executable DEX venue: src/pool-keys.ts.
 * DexScreener is ONLY a display/market-metadata feed, never a source for
 * choosing AMM vs CPMM vs CLMM or claiming a pump curve is still active.
 * Fresh on-chain mints without a pool can still be looked up to create one.
 */
export async function GET(req:NextRequest) {
  const auth=requireAuth(req)
  if(auth)return auth
  const address=req.nextUrl.searchParams.get('address')||''
  let mint:PublicKey
  try{
    mint=new PublicKey(address)
    if(mint.toBase58()!==address)throw Error('Noncanonical token address')
  }catch{
    return NextResponse.json({ok:false,error:'Invalid Solana mint address'},{status:400})
  }

  // Independent read-only sources, so a lagging price index doesn't hide
  // a freshly minted SPL token or an on-chain pump bonding curve.
  const [marketResult,poolResult,mintResult,jupiterResult]=await Promise.allSettled([
    fetch('https://api.dexscreener.com/latest/dex/tokens/'+encodeURIComponent(address),
      {cache:'no-store'}).then(async response=>{
        if(!response.ok)throw Error('Price feed HTTP '+response.status)
        const body=await response.json()
        return Array.isArray(body?.pairs)?body.pairs as any[]:[]
      }),
    getPoolInfoForToken(address),
    (async()=>{
      const conn=await getConnectionWithFallback()
      const program=await resolveTokenProgram(conn,mint)
      const mintInfo=await getMint(conn,mint,'confirmed',program)
      return {mintInfo,standard:program.equals(TOKEN_2022_PROGRAM_ID)?'token2022':'spl'}
    })(),
    // Read-only quote for Jupiter-aggregated venues (including pools that
    // DexScreener/Raydium haven't indexed). No taker/signing or broadcast.
    getJupiterRouteQuote({inputMint:WSOL,outputMint:address,
      amountBaseUnits:'1000000'}),
  ])

  const pairs=marketResult.status==='fulfilled'?marketResult.value:[]
  const pool=poolResult.status==='fulfilled'?poolResult.value:null
  const mintLookup=mintResult.status==='fulfilled'?mintResult.value:null
  const mintInfo=mintLookup?.mintInfo??null
  const jupiterQuote=jupiterResult.status==='fulfilled'?jupiterResult.value:null
  const available=pairs.filter((pair:any)=>pair?.chainId==='solana' &&
    (pair?.baseToken?.address===address||pair?.quoteToken?.address===address))
  // Pricing is ONLY from an exact mint/SOL pair. If an on-chain pool is
  // known, match that pool ID too; another pool is not its current price.
  const displayPair=selectVerifiedSolDisplayPair(available,address,pool?.poolId)
  // Name/logo are metadata only and can come from any same-mint pair.
  const metadataPair=displayPair||available[0]
  const displayToken=metadataPair?.baseToken?.address===address
    ?metadataPair.baseToken:metadataPair?.quoteToken?.address===address
    ?metadataPair.quoteToken:null
  if(!mintInfo && !pool && !displayToken){
    return NextResponse.json({ok:false,
      error:'Solana mint not found or read-only token discovery unavailable. Verify the mint address and retry.',
    },{status:404})
  }

  const pumpStage=pool?.poolType==='PumpSwap'?(pool.pumpStage||null):null
  const pct=pumpStage==='bonding-curve'?await pumpProgress(address):undefined
  const poolType=pool?.poolType||'UNAVAILABLE'
  const poolId=pool?.poolId||''
  const hasPool=!!poolId
  // A Jupiter quote is a valid read-only market discovery signal, not an
  // executable pool or guaranteed swap. A verified SPL mint is required for
  // aggregator-only session readiness, and execution re-quotes later.
  const hasJupiterRoute=!!jupiterQuote && !!mintInfo
  const routeEligible=hasPool||hasJupiterRoute
  // The pair data supports prices only when the source mint matches the
  // request. Never pass a USDC or cross-chain pair as a SOL trading venue.
  const market={
    poolId,poolType,pumpStage,poolEligible:hasPool,routeEligible,
    jupiterRouteAvailable:hasJupiterRoute,
    jupiterRouter:hasJupiterRoute?jupiterQuote!.router:null,
    jupiterVenues:hasJupiterRoute?jupiterQuote!.venues:[],
    jupiterQuoteOnly:hasJupiterRoute,
    baseMint:address,quoteMint:hasPool?WSOL:'',
    dex:pool?.poolType==='PumpSwap'?'pumpfun':
      hasPool?'raydium':hasJupiterRoute?'jupiter':(displayPair?.dexId||''),
    bondingCurvePct:pct,
    priceUsd:displayPair?.priceUsd||'0',
    priceNative:displayPair?.priceNative||'0',
    volume24h:displayPair?.volume?.h24||0,
    liquidity:displayPair?.liquidity?.usd||0,
    fdv:displayPair?.fdv||0,
    txns:{buys:displayPair?.txns?.h24?.buys||0,
      sells:displayPair?.txns?.h24?.sells||0},
    pairUrl:displayPair?.url||'',
  }

  return NextResponse.json({ok:true,data:{
    token:{
      name:displayToken?.name||address.slice(0,8)+'…',
      symbol:displayToken?.symbol||'',
      address,
      decimals:mintInfo?.decimals??null,
      standard:mintLookup?.standard??null,
      logoUrl:metadataPair?.info?.imageUrl||null,
    },
    priceUsd:market.priceUsd,
    poolInfo:market,
    pool:market,
  }},{headers:{'Cache-Control':'private, no-store, max-age=0'}})
}
