import { PublicKey } from "@solana/web3.js"

/** Public-only parsing helpers. No custody, signing, price quote or trade logic. */
export const SOL_MINT = "So11111111111111111111111111111111111111112"
export const PUMP_PROGRAM = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P")
export const PUMPSWAP_PROGRAM = new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA")
export const METAPLEX_PROGRAM = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s")
const PUMP_CURVE_DISCRIMINATOR = Buffer.from([23,183,248,55,96,216,172,96])

export type MarketSnapshot = {
  dex: string
  pairAddress: string
  baseSymbol: string
  quoteSymbol: string
  liquidityUsd: number | null
  volume24hUsd: number | null
  priceUsd: number | null
  href: string
}
export type MetadataSnapshot = {
  name: string | null
  symbol: string | null
  uri: string | null
  source: "metaplex" | "token-2022" | "not-found"
  updateAuthority: string | null
  pointerAddress: string | null
  imageUrl: string | null
  imageCheck: "available" | "unverified" | "missing" | "unreachable"
}
export type GraduationSnapshot = {
  phase: "active" | "complete-unverified" | "migrated" | "not-pumpfun"
  curveAddress: string | null
  destinationPool: string | null
  quoteMint: string | null
  remainingCurveTokens: string | null
  note: string
}
export type TokenReport = {
  mint: string
  program: "SPL Token" | "Token-2022"
  decimals: number
  supplyBaseUnits: string
  initialized: boolean
  mintAuthority: string | null
  freezeAuthority: string | null
  metadata: MetadataSnapshot
  graduation: GraduationSnapshot
  markets: MarketSnapshot[]
  marketsStatus: "available" | "no-indexed-pairs" | "unavailable"
  checkedAt: string
}

/** Tokens and exact, supported token URL formats only. No arbitrary URL fetching. */
export function resolveMintInput(value: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 500) throw Error("INVALID_MINT")
  let address = value.trim()
  if (/^https?:\/\//i.test(address)) {
    let url: URL
    try { url = new URL(address) } catch { throw Error("INVALID_MINT") }
    if (url.protocol !== "https:" || url.username || url.password || url.port) throw Error("INVALID_MINT")
    const host = url.hostname.toLowerCase()
    const parts = url.pathname.split("/").filter(Boolean)
    if (host === "pump.fun" || host === "www.pump.fun") {
      if (parts.length !== 2 || parts[0] !== "coin") throw Error("UNSUPPORTED_TOKEN_LINK")
      address = parts[1]
    } else {
      throw Error("UNSUPPORTED_TOKEN_LINK")
    }
  }
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) throw Error("INVALID_MINT")
  try {
    const key = new PublicKey(address)
    if (key.toBase58() !== address || address === SOL_MINT || address === PublicKey.default.toBase58()) throw Error("INVALID_MINT")
    return address
  } catch { throw Error("INVALID_MINT") }
}
export function formatTokenAmount(amount: string, decimals: number): string {
  if (!/^\d+$/.test(amount) || !Number.isSafeInteger(decimals) || decimals < 0 || decimals > 18) return "—"
  const unit = 10n ** BigInt(decimals)
  const n = BigInt(amount)
  const whole = (n / unit).toString()
  const fraction = (n % unit).toString().padStart(decimals, "0").replace(/0+$/, "")
  return fraction ? whole + "." + fraction : whole
}
export function parseMetaplexMetadata(data: Buffer, mint: PublicKey): {name:string;symbol:string;uri:string;updateAuthority:string}|null {
  if (!Buffer.isBuffer(data) || data.length < 85 || !data.subarray(33,65).equals(mint.toBuffer())) return null
  let offset = 65
  const names: string[] = []
  for (const max of [120,40,500]) {
    if (offset + 4 > data.length) return null
    const len = data.readUInt32LE(offset); offset += 4
    if (len > max || offset + len > data.length) return null
    names.push(data.toString("utf8", offset, offset+len).replace(/\0/g,"").trim())
    offset += len
  }
  return {name:names[0],symbol:names[1],uri:names[2],updateAuthority:new PublicKey(data.subarray(1,33)).toBase58()}
}
export function readPumpCurve(data: Buffer, owner: PublicKey, decimals: number): {complete:boolean;remaining:string}|null {
  if (!owner.equals(PUMP_PROGRAM) || data.length < 49 || !data.subarray(0,8).equals(PUMP_CURVE_DISCRIMINATOR)) return null
  if (data[48] !== 0 && data[48] !== 1) return null
  const remaining = data.readBigUInt64LE(24).toString()
  return {complete:data[48]===1,remaining:formatTokenAmount(remaining,decimals)}
}
/** Pump.fun V5 quote mint is at byte offsets 83–114. Legacy curves are SOL-quoted. */
export function readPumpQuoteMint(data:Buffer):PublicKey{
  if(data.length<115)return new PublicKey(SOL_MINT)
  const raw=new PublicKey(data.subarray(83,115))
  return raw.equals(PublicKey.default)?new PublicKey(SOL_MINT):raw
}
function safeNumber(value:unknown):number|null{
  const n=typeof value==="number"?value:typeof value==="string"&&value!==""?Number(value):NaN
  return Number.isFinite(n)&&n>=0?n:null
}
function safeString(value:unknown,limit:number):string{
  return typeof value==="string"?value.slice(0,limit):""
}
export function normalizeDexPairs(value:unknown,mint:string):MarketSnapshot[]{
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const normalized: MarketSnapshot[]=[]
  for(const p of value){
    if(!p || typeof p!=="object" || p.chainId!=="solana")continue
    if(p.baseToken?.address!==mint && p.quoteToken?.address!==mint)continue
    const pair=safeString(p.pairAddress,60)
    if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(pair)||seen.has(pair))continue
    seen.add(pair)
    normalized.push({
      dex:safeString(p.dexId,40)||"Other DEX",
      pairAddress:pair,
      baseSymbol:safeString(p.baseToken?.symbol,40)||"Token",
      quoteSymbol:safeString(p.quoteToken?.symbol,40)||"Token",
      liquidityUsd:safeNumber(p.liquidity?.usd),
      volume24hUsd:safeNumber(p.volume?.h24),
      priceUsd:safeNumber(p.priceUsd),
      href:"https://dexscreener.com/solana/"+pair,
    })
  }
  normalized.sort((a,b)=>(b.liquidityUsd??0)-(a.liquidityUsd??0))
  return normalized.slice(0,10)
}
/** SSRF guard: public media never fetches a hostname controlled by token owners. */
export function safeMediaUri(value:unknown):string|null{
  if(typeof value!=="string"||value.length>550)return null
  const input=value.trim()
  // Resolve immutable decentralized identifiers through pre-approved HTTPS gateways.
  const ipfs=/^ipfs:\/\/([A-Za-z0-9]{46,120})(?:\/([A-Za-z0-9._/-]{1,220}))?$/.exec(input)
  if(ipfs&&!ipfs[2]?.split("/").some(segment=>segment==="."||segment===".."))return "https://gateway.pinata.cloud/ipfs/"+ipfs[1]+(ipfs[2]?"/"+ipfs[2]:"")
  const ar=/^ar:\/\/([A-Za-z0-9_-]{43})$/.exec(input)
  if(ar)return "https://arweave.net/"+ar[1]
  try{
    const url=new URL(input)
    if(url.protocol!=="https:"||url.username||url.password||url.port||url.hash)return null
    const allowed=new Set(["arweave.net","ipfs.io","gateway.pinata.cloud","nftstorage.link","gateway.irys.xyz","token-metadata.paxos.com","424565.fs1.hubspotusercontent-na1.net"])
    if(!allowed.has(url.hostname.toLowerCase()))return null
    // The IPFS content ID is immutable; Pinata served the tested files while ipfs.io rate-limited the free checker.
    if(url.hostname.toLowerCase()==="ipfs.io"&&url.pathname.startsWith("/ipfs/"))return "https://gateway.pinata.cloud"+url.pathname+url.search
    return url.href
  }catch{return null}
}
