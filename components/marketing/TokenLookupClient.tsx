"use client"
import {useEffect,useState} from "react"
import Link from "next/link"
import {Search,Loader2,ExternalLink,ArrowRight,CheckCircle2,AlertCircle} from "lucide-react"
import type {TokenReport,MarketSnapshot} from "@/lib/marketing/free-tools/core"

type View="token"|"graduation"|"metadata"
const short=(s:string|null)=>s?s.length>22?s.slice(0,10)+"…"+s.slice(-8):s:"None"
function safeExternalMetadataLink(raw:string|null):string|null{
  if(!raw)return null
  try{
    const parsed=new URL(raw)
    if(parsed.protocol!=="https:"||parsed.username||parsed.password||parsed.port)return null
    return parsed.href
  }catch{return null}
}
function supply(value:string,decimals:number):string{
  try{
    const n=BigInt(value),unit=10n**BigInt(decimals)
    const integral=(n/unit).toLocaleString("en-US")
    const frac=(n%unit).toString().padStart(decimals,"0").replace(/0+$/,"")
    return integral+(frac?"."+frac:"")
  }catch{return "Unavailable"}
}
const dollars=(n:number|null)=>n===null?"—":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",notation:n>9999?"compact":"standard",maximumFractionDigits:n>=1?2:6}).format(n)
function Field({name,value}:{name:string;value:React.ReactNode}){
  return <div className="min-w-0 border-b border-border/70 py-3 last:border-b-0"><dt className="text-xs uppercase tracking-wider text-muted-foreground">{name}</dt><dd className="mt-1 break-all text-sm font-medium">{value}</dd></div>
}
function PoolRow({market}:{market:MarketSnapshot}){
  return <li className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-background/40 p-4">
    <div className="min-w-0"><p className="font-semibold">{market.dex} · {market.baseSymbol}/{market.quoteSymbol}</p>
      <p className="mt-1 text-xs text-muted-foreground">Liquidity {dollars(market.liquidityUsd)} · 24h volume {dollars(market.volume24hUsd)}</p>
      <p className="mt-1 break-all font-mono text-xs text-muted-foreground">Pool {short(market.pairAddress)}</p>
    </div>
    <a href={market.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">View market <ExternalLink size={14}/></a>
  </li>
}
function MetaView({report}:{report:TokenReport}){
  const m=report.metadata
  const uriHref=safeExternalMetadataLink(m.uri)
  return <section className="mt-6 space-y-4" aria-label="Token metadata result">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <h3 className="text-lg font-semibold">Token metadata</h3>
      <span className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground">{m.source==="not-found"?"On-chain metadata not found":m.source==="metaplex"?"Metaplex metadata":"Token-2022 metadata"}</span>
    </div>
    <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
      <dl className="min-w-0"><Field name="Name" value={m.name??"Not available"}/><Field name="Symbol" value={m.symbol??"Not available"}/><Field name="Metadata URI" value={uriHref?<a href={uriHref} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="text-primary underline underline-offset-4">Open metadata URI ↗</a>:m.uri?"URI shown on-chain (unsupported link protocol)":"Not found"}/><Field name="Update authority" value={m.updateAuthority??"Not available"}/>{m.pointerAddress&&<Field name="Token-2022 metadata pointer" value={short(m.pointerAddress)}/>}</dl>
      <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-background/30 p-4">
        {m.imageUrl&&m.imageCheck==="available"?<img alt="Token artwork from its metadata document" referrerPolicy="no-referrer" src={m.imageUrl} className="h-24 w-24 rounded-xl border border-border object-contain"/>:<div className="grid h-24 w-24 place-items-center rounded-xl border border-border text-4xl text-muted-foreground">◇</div>}
        <span className="text-center text-xs leading-5 text-muted-foreground">{m.imageCheck==="available"?"Logo image responds":m.imageCheck==="missing"?"No logo URL found":m.imageCheck==="unreachable"?"Logo URL did not load":"Logo could not be verified automatically"}</span>
      </div>
    </div>
    {m.source==="not-found"&&<p className="text-sm text-muted-foreground">The checker could not verify on-chain token metadata. This does not mean a token has no name in every wallet or indexer.</p>}
    <div className="flex flex-wrap gap-3"><Link href={report.program==="Token-2022"?"/dashboard/token2022/metadata?mint="+report.mint:"/solana-token-metadata"} className="sl-secondary inline-flex items-center gap-2 text-sm">{report.program==="Token-2022"?"Open metadata management":"Learn about token metadata"}<ArrowRight size={15}/></Link></div>
  </section>
}
function GraduationView({report}:{report:TokenReport}){
  const g=report.graduation
  const quoteLabel=g.quoteMint==="So11111111111111111111111111111111111111112"?"SOL (wrapped SOL)":g.quoteMint==="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"?"USDC":g.quoteMint?short(g.quoteMint):"Not available"
  const label={
    "active":"Bonding curve active","complete-unverified":"Curve complete · migration unverified",
    "migrated":"PumpSwap migration verified","not-pumpfun":"No verified Pump.fun curve",
  }[g.phase]
  return <section className="mt-6 space-y-4" aria-label="Pump.fun graduation result">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold">Pump.fun graduation status</h3><span className={"rounded-full border px-3 py-1 text-xs font-semibold "+(g.phase==="migrated"?"border-primary/60 text-primary":"border-border text-foreground")}>{label}</span></div>
    <p className="text-sm leading-7 text-muted-foreground">{g.note}</p>
    <dl className="rounded-lg border border-border bg-background/30 px-4"><Field name="Bonding-curve account" value={g.curveAddress?short(g.curveAddress):"Not detected"}/><Field name="Quote asset" value={quoteLabel}/><Field name="Canonical PumpSwap pool" value={g.destinationPool?short(g.destinationPool):"Not verified"}/><Field name="Remaining curve token balance" value={g.remainingCurveTokens??"Not available"}/></dl>
    <p className="text-xs text-muted-foreground">Graduation progress percentages require the exact launch configuration; this checker reports verified on-chain stages instead of inventing a percentage.</p>
    <Link href="/pump-fun-token-creator" className="sl-secondary inline-flex items-center gap-2 text-sm">Explore Pump.fun launch tools <ArrowRight size={15}/></Link>
  </section>
}
export function TokenLookupClient({view}:{view:View}){
  const [input,setInput]=useState("")
  const [report,setReport]=useState<TokenReport|null>(null)
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState("")
  useEffect(()=>{
    const mint=new URLSearchParams(window.location.search).get("mint")||""
    if(mint)setInput(mint.slice(0,500))
  },[])
  async function run(e:React.FormEvent){
    e.preventDefault()
    if(loading)return
    setLoading(true);setError("");setReport(null)
    try{
      const res=await fetch("/api/free-tools/token?mint="+encodeURIComponent(input.trim()),{cache:"no-store"})
      const body=await res.json()
      if(!res.ok)throw Error(typeof body?.error==="string"?body.error:"The token lookup could not be completed.")
      if(!body?.mint||!body?.program)throw Error("Incomplete token response; no result shown.")
      setReport(body as TokenReport)
    }catch(err){setError(err instanceof Error?err.message:"Unable to load token information.")}
    finally{setLoading(false)}
  }
  return <>
    <form onSubmit={run} className="space-y-3" aria-label="Free Solana token lookup">
      <label htmlFor="token-mint-input" className="block text-sm font-semibold">Solana token mint address</label>
      <p className="text-xs leading-5 text-muted-foreground">Paste a Solana mint address or Pump.fun coin link. No wallet connection or payment required.</p>
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row">
        <input id="token-mint-input" value={input} onChange={e=>setInput(e.target.value)} maxLength={500} required
          spellCheck={false} autoComplete="off" placeholder="Token mint address or https://pump.fun/coin/..."
          className="min-w-0 flex-1 rounded-lg border border-border bg-background px-4 py-3 font-mono text-sm text-foreground outline-none focus:border-primary"/>
        <button disabled={loading||!input.trim()} className="sl-primary inline-flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-50" type="submit">
          {loading?<Loader2 size={17} className="animate-spin"/>:<Search size={17}/>}
          {loading?"Checking…":view==="graduation"?"Check graduation":view==="metadata"?"Check metadata":"Check token"}
        </button>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">Current mainnet information; market listings come from DexScreener. Results may change after a transaction.</p>
    </form>
    <div aria-live="polite" aria-atomic="true">
      {error&&<p role="alert" className="mt-5 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive"><AlertCircle size={17} className="shrink-0"/>{error}</p>}
      {report&&<div data-testid="token-result" className="mt-7 border-t border-border pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="sl-eyebrow">MAINNET RESULT</p><h2 className="mt-1 text-xl font-bold sm:text-2xl">{report.metadata.symbol||"Solana token"} <span className="font-normal text-muted-foreground">· {report.program}</span></h2><p className="mt-1 break-all font-mono text-xs text-muted-foreground">{report.mint}</p></div><CheckCircle2 className="text-primary" aria-label="Mint verified on-chain" size={23}/></div>
        <dl className="mt-5 grid gap-x-6 rounded-lg border border-border bg-background/30 px-4 sm:grid-cols-2">
          <Field name="Total token supply" value={supply(report.supplyBaseUnits,report.decimals)}/>
          <Field name="Decimals" value={String(report.decimals)}/>
          <Field name="Mint authority" value={report.mintAuthority?short(report.mintAuthority):"Revoked / none"}/>
          <Field name="Freeze authority" value={report.freezeAuthority?short(report.freezeAuthority):"Revoked / none"}/>
        </dl>
        {view==="metadata"?<MetaView report={report}/>:view==="graduation"?<GraduationView report={report}/>:<>
          <section className="mt-6"><h3 className="text-lg font-semibold">Indexed Solana trading markets</h3>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">Reported pools are informational, not a live quote or proof of a tradable route. Jupiter may aggregate liquidity from supported venues.</p>
            {report.markets.length?<ul className="mt-4 grid gap-3">{report.markets.map(m=><PoolRow key={m.pairAddress} market={m}/>)}</ul>:<p className="mt-4 rounded-lg border border-border p-4 text-sm text-muted-foreground">{report.marketsStatus==="unavailable"?"Market index is temporarily unavailable. On-chain mint information above is still valid.":"No indexed Solana pairs were returned for this mint."}</p>}
          </section>
          <div className="mt-6 grid gap-3 sm:grid-cols-2"><Link href={"/pump-fun-graduation-checker?mint="+report.mint} className="sl-secondary justify-center text-center">Check Pump.fun graduation</Link><Link href={"/solana-token-metadata-checker?mint="+report.mint} className="sl-secondary justify-center text-center">Check metadata & logo</Link></div>
        </>}
        <div className="mt-6 flex flex-wrap gap-3 border-t border-border pt-5"><Link href={"/dashboard/create-pool?mode=pool&token="+report.mint} className="sl-primary inline-flex items-center gap-2 text-sm">Explore Raydium pool creation <ArrowRight size={15}/></Link><Link href="/tools" className="sl-secondary">Browse launch tools</Link></div>
        <p className="mt-4 text-xs text-muted-foreground">Checked {new Date(report.checkedAt).toLocaleString()}. This tool does not sign transactions or provide investment recommendations.</p>
      </div>}
    </div>
  </>
}
