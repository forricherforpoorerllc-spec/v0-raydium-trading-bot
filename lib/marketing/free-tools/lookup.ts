import { Connection, PublicKey, type ConnectionConfig } from "@solana/web3.js"
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, unpackMint, getMetadataPointerState, getTokenMetadata } from "@solana/spl-token"
import { canonicalPumpPoolPda } from "@pump-fun/pump-swap-sdk"
import {
  METAPLEX_PROGRAM,PUMP_PROGRAM,PUMPSWAP_PROGRAM,
  parseMetaplexMetadata,readPumpCurve,readPumpQuoteMint,normalizeDexPairs,
  safeMediaUri, type TokenReport,type MetadataSnapshot,type GraduationSnapshot,
} from "./core"

import {getToolState} from "./state"
import {sharedTokenLookup} from "./shared-cache"
import {ToolRpcCircuit} from "./circuit"
import {noteMetrics} from "./metrics"

/** Never import or use the trading engine's RPC selection, secret, signer or quote services. */
const breaker=new ToolRpcCircuit()
function publicRpcUrl(){
  const raw=process.env.FREE_TOOLS_RPC_URL
  if(!raw){
    if(process.env.FREE_TOOLS_REQUIRE_DEDICATED_RPC==="true")throw Error("TOOL_RPC_UNCONFIGURED")
    return "https://api.mainnet-beta.solana.com"
  }
  try{
    const url=new URL(raw)
    if(url.protocol!=="https:"||url.username||url.password||url.hash)throw Error()
    return url.href
  }catch{throw Error("TOOL_RPC_UNCONFIGURED")}
}
let connection:Connection|undefined
const timedRpcFetch:NonNullable<ConnectionConfig["fetch"]>=async(input,init)=>{
  noteMetrics({event:"rpc_request",scope:"all"})
  try{
    const res=await fetch(input as string,{...(init as RequestInit),redirect:"error",signal:AbortSignal.timeout(10000)})
    if(!res.ok)noteMetrics({event:"rpc_failure",scope:"all"})
    return res
  }catch(e){noteMetrics({event:"rpc_failure",scope:"all"});throw e}
}
function conn(){return connection??(connection=new Connection(publicRpcUrl(),{commitment:"confirmed",disableRetryOnRateLimit:true,fetch:timedRpcFetch}))}

const cache=new Map<string,{at:number;result:TokenReport}>()
const inflight=new Map<string,Promise<TokenReport>>()
const CACHE_MS=90000

async function limitedFetch(url:string,method:"GET"|"HEAD"="GET",accept="application/json"):Promise<Response>{
  return fetch(url,{method,headers:{"Accept":accept},redirect:"error",signal:AbortSignal.timeout(10000),cache:"no-store"})
}
async function fetchSmallJson(url:string):Promise<Record<string,unknown>|null>{
  const res=await limitedFetch(url)
  if(!res.ok||!String(res.headers.get("content-type")||"").toLowerCase().includes("json"))return null
  if(Number(res.headers.get("content-length")||"0")>90000)return null
  const reader=res.body?.getReader()
  if(!reader)return null
  const chunks:Uint8Array[]=[]
  let size=0
  try {
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      if(value){size+=value.byteLength;if(size>90000){await reader.cancel();return null}chunks.push(value)}
    }
  }finally{reader.releaseLock()}
  try {
    const val=JSON.parse(Buffer.concat(chunks).toString("utf8"))
    return val&&typeof val==="object"&&!Array.isArray(val)?val:null
  }catch{return null}
}
async function checkImageUrl(raw:unknown):Promise<{
  uri:string|null;status:MetadataSnapshot["imageCheck"]
}>{
  const uri=safeMediaUri(raw)
  if(!uri)return {uri:null,status:raw?"unverified":"missing"}
  try{
    const res=await limitedFetch(uri,"HEAD","image/*")
    const kind=(res.headers.get("content-type")||"").toLowerCase()
    if(!res.ok)return {uri,status:"unreachable"}
    if(!kind.startsWith("image/"))return {uri,status:"unverified"}
    return {uri,status:"available"}
  }catch{return {uri,status:"unverified"}}
}
async function lookupOnchain(mintAddress:string):Promise<{
  program:TokenReport["program"];decimals:number;supply:string;initialized:boolean;
  mintAuthority:string|null;freezeAuthority:string|null;
  metadata:MetadataSnapshot;graduation:GraduationSnapshot;
}>{
  const mint=new PublicKey(mintAddress)
  const [metadataAddress]=PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"),METAPLEX_PROGRAM.toBuffer(),mint.toBuffer()],METAPLEX_PROGRAM)
  const [curveAddress]=PublicKey.findProgramAddressSync(
    [Buffer.from("bonding-curve"),mint.toBuffer()],PUMP_PROGRAM)
  // First read the curve. Pump.fun V5 coins may be quoted in USDC or other mints;
  // a hard-coded SOL destination pool is incorrect for those coins.
  const [mintAccount,metaplexAccount,curveAccount]=await conn().getMultipleAccountsInfo(
    [mint,metadataAddress,curveAddress],"confirmed")
  if(!mintAccount)throw Error("MINT_NOT_FOUND")
  const token22=mintAccount.owner.equals(TOKEN_2022_PROGRAM_ID)
  if(!token22&&!mintAccount.owner.equals(TOKEN_PROGRAM_ID))throw Error("NOT_TOKEN_MINT")
  let decoded:ReturnType<typeof unpackMint>
  try{decoded=unpackMint(mint,mintAccount,token22?TOKEN_2022_PROGRAM_ID:TOKEN_PROGRAM_ID)}
  catch{throw Error("NOT_TOKEN_MINT")}
  const meta:MetadataSnapshot={
    source:"not-found",name:null,symbol:null,uri:null,
    updateAuthority:null,pointerAddress:null,imageUrl:null,imageCheck:"missing"
  }
  if(metaplexAccount?.owner.equals(METAPLEX_PROGRAM)){
    const parsed=parseMetaplexMetadata(Buffer.from(metaplexAccount.data),mint)
    if(parsed){
      meta.source="metaplex";meta.name=parsed.name;meta.symbol=parsed.symbol
      meta.uri=parsed.uri;meta.updateAuthority=parsed.updateAuthority
    }
  }
  if(token22){
    const ptr=getMetadataPointerState(decoded)
    meta.pointerAddress=ptr?.metadataAddress?.toBase58()??null
    if(ptr?.metadataAddress?.equals(mint)){
      try{
        const tokenMeta=await getTokenMetadata(conn(),mint,"confirmed",TOKEN_2022_PROGRAM_ID)
        if(tokenMeta){
          meta.source="token-2022";meta.name=tokenMeta.name;meta.symbol=tokenMeta.symbol
          meta.uri=tokenMeta.uri;meta.updateAuthority=tokenMeta.updateAuthority?.toBase58()??null
        }
      }catch{
        // An unsupported external metadata pointer does not invalidate the mint.
      }
    }
  }
  const metadataUri=safeMediaUri(meta.uri)
  if(metadataUri){
    try{
      const json=await fetchSmallJson(metadataUri)
      if(json){
        const img=await checkImageUrl(json.image)
        meta.imageUrl=img.uri;meta.imageCheck=img.status
      }else meta.imageCheck="unverified"
    }catch{meta.imageCheck="unverified"}
  }else if(meta.uri) meta.imageCheck="unverified"
  const curve=curveAccount?readPumpCurve(Buffer.from(curveAccount.data),curveAccount.owner,decoded.decimals):null
  const quoteMint=curve&&curveAccount?readPumpQuoteMint(Buffer.from(curveAccount.data)):null
  const canonicalPool=curve?.complete&&quoteMint?canonicalPumpPoolPda(mint,quoteMint):null
  const poolAccount=canonicalPool?await conn().getAccountInfo(canonicalPool,"confirmed"):null
  const isCanonicalPumpSwap=Boolean(poolAccount?.owner.equals(PUMPSWAP_PROGRAM))
  const migrated=Boolean(curve?.complete&&isCanonicalPumpSwap&&curveAccount&&
    [8,16,24,32].every(offset=>Buffer.from(curveAccount.data).readBigUInt64LE(offset)===0n))
  const graduation:GraduationSnapshot=curve?{
    phase:migrated?"migrated":curve.complete?"complete-unverified":"active",
    curveAddress:curveAddress.toBase58(),
    destinationPool:isCanonicalPumpSwap?canonicalPool!.toBase58():null,
    quoteMint:quoteMint?.toBase58()??null,
    remainingCurveTokens:curve.remaining,
    note:migrated
      ?"Canonical PumpSwap pool owner and completed, cleared Pump.fun curve verified on-chain."
      :curve.complete
        ?"The bonding curve reports completion. Canonical PumpSwap migration is not yet verified."
        :"A verified Pump.fun bonding curve exists and has not completed.",
  }:{
    phase:"not-pumpfun",curveAddress:null,destinationPool:null,quoteMint:null,remainingCurveTokens:null,
    note:"No supported Pump.fun bonding curve was verified for this mint. This does not mean the token is invalid.",
  }
  return {
    program:token22?"Token-2022":"SPL Token",
    decimals:decoded.decimals,
    initialized:decoded.isInitialized,
    supply:decoded.supply.toString(),
    mintAuthority:decoded.mintAuthority?.toBase58()??null,
    freezeAuthority:decoded.freezeAuthority?.toBase58()??null,
    metadata:meta,graduation,
  }
}
async function readDexMarkets(mint:string){
  try{
    // Fixed official API hostname, never a user-supplied URL or API credential.
    const res=await limitedFetch("https://api.dexscreener.com/tokens/v1/solana/"+mint)
    if(!res.ok)return {markets:[],status:"unavailable" as const}
    const data=await res.json()
    const markets=normalizeDexPairs(data,mint)
    return {markets,status:markets.length?"available" as const:"no-indexed-pairs" as const}
  }catch{return {markets:[],status:"unavailable" as const}}
}
async function uncachedLookup(mint:string):Promise<TokenReport>{
  breaker.enter()
  const chainPromise=lookupOnchain(mint).then(result=>{breaker.success();return result}).catch(e=>{
    if(e instanceof Error&&["MINT_NOT_FOUND","NOT_TOKEN_MINT"].includes(e.message))breaker.success()
    else breaker.failure()
    throw e
  })
  const [chain,market]=await Promise.all([chainPromise,readDexMarkets(mint)])
  return {
    mint,program:chain.program,decimals:chain.decimals,supplyBaseUnits:chain.supply,
    initialized:chain.initialized,mintAuthority:chain.mintAuthority,freezeAuthority:chain.freezeAuthority,
    metadata:chain.metadata,graduation:chain.graduation,
    markets:market.markets,marketsStatus:market.status,checkedAt:new Date().toISOString(),
  }
}
export async function lookupPublicToken(mint:string):Promise<TokenReport>{
  const existing=cache.get(mint)
  if(existing && Date.now()-existing.at<CACHE_MS){noteMetrics({event:"cache_hit",scope:"all"});return existing.result}
  const pending=inflight.get(mint)
  if(pending){noteMetrics({event:"cache_hit",scope:"all"});return pending}
  const state=getToolState()
  const promise=(state?sharedTokenLookup(state,mint,()=>uncachedLookup(mint),()=>noteMetrics({event:"cache_hit",scope:"all"})):uncachedLookup(mint)).then(result=>{
    cache.set(mint,{result,at:Date.parse(result.checkedAt)})
    if(cache.size>250)cache.delete(cache.keys().next().value!)
    return result
  }).finally(()=>inflight.delete(mint))
  inflight.set(mint,promise)
  return promise
}
