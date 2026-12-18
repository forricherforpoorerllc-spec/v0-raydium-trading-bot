"use client"
import {useEffect,useState} from "react"
import Link from "next/link"
import {Search,Loader2,ExternalLink,ArrowRight,CheckCircle2,AlertCircle,Copy,Check} from "lucide-react"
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
function CopyAddress({address,label}:{address:string;label:string}){
  const [status,setStatus]=useState<"idle"|"copied"|"failed">("idle")
  async function copy(){
    try{await navigator.clipboard.writeText(address);setStatus("copied")}
    catch{setStatus("failed")}
  }
  return <button type="button" onClick={copy} aria-label={"Copy "+label} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
    {status==="copied"?<Check size={14}/>:<Copy size={14}/>}<span aria-live="polite">{status==="copied"?"Copied":status==="failed"?"Copy unavailable":"Copy"}</span>
  </button>
}
function AddressActions({address,label}:{address:string;label:string}){
  return <div className="mt-2 flex flex-wrap items-center gap-2"><CopyAddress key={address} address={address} label={label}/><a href={"https://explorer.solana.com/address/"+encodeURIComponent(address)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium text-primary hover:underline">Explorer <ExternalLink size={13}/></a></div>
}
function AuthorityValue({address}:{address:string|null}){
  return <div><span className={"inline-flex rounded-md border px-2 py-1 text-xs font-semibold "+(address?"border-amber-400/40 text-amber-300":"border-primary/30 text-primary")}>{address?"Authority present":"Revoked / none"}</span>{address&&<p className="mt-2 break-all font-mono text-xs text-muted-foreground">{address}</p>}</div>
}
function PoolRow({market}:{market:MarketSnapshot}){
  return <li className="min-w-0 rounded-xl border border-border bg-background/40 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="min-w-0 break-all font-semibold capitalize">{market.dex} <span className="font-normal text-muted-foreground">· {market.baseSymbol}/{market.quoteSymbol}</span></p>
      <a href={market.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">View market <ExternalLink size={14}/></a></div>
    <dl className="mt-4 grid grid-cols-2 gap-2"><div className="min-w-0 rounded-lg border border-border bg-background/50 p-3"><dt className="text-xs text-muted-foreground">Liquidity</dt><dd className="mt-1 break-all text-lg font-bold tabular-nums">{dollars(market.liquidityUsd)}</dd></div><div className="min-w-0 rounded-lg border border-border bg-background/50 p-3"><dt className="text-xs text-muted-foreground">24h volume</dt><dd className="mt-1 break-all text-lg font-bold tabular-nums">{dollars(market.volume24hUsd)}</dd></div></dl>
    <p className="mt-3 break-all font-mono text-xs text-muted-foreground">Pool {market.pairAddress}</p>
    <AddressActions address={market.pairAddress} label="pool address"/>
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
    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
      <dl className="min-w-0"><Field name="Name" value={m.name??"Not available"}/><Field name="Symbol" value={m.symbol??"Not available"}/><Field name="Metadata URI" value={uriHref?<a href={uriHref} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="text-primary underline underline-offset-4">Open metadata URI ↗</a>:m.uri?"URI shown on-chain (unsupported link protocol)":"Not found"}/><Field name="Update authority" value={m.updateAuthority??"Not available"}/>{m.pointerAddress&&<Field name="Token-2022 metadata pointer" value={short(m.pointerAddress)}/>}</dl>
      <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-background/30 p-4">
        {m.imageUrl&&m.imageCheck==="available"?<img alt="Token artwork from its metadata document" referrerPolicy="no-referrer" src={m.imageUrl} className="h-36 w-36 max-w-full rounded-xl border border-border object-contain"/>:<div className="grid h-24 w-24 place-items-center rounded-xl border border-border text-4xl text-muted-foreground">◇</div>}
        <span className="text-center text-xs leading-5 text-muted-foreground">{m.imageCheck==="available"?"Logo image responds":m.imageCheck==="missing"?"No logo URL found":m.imageCheck==="unreachable"?"Logo URL did not load":"Logo could not be verified automatically"}</span>
      </div>
    </div>
    {m.source==="not-found"&&<p className="text-sm text-muted-foreground">The checker could not verify on-chain token metadata. This does not mean a token has no name in every wallet or indexer.</p>}
    <div className="flex flex-wrap gap-3"><Link href={report.program==="Token-2022"&&m.source==="token-2022"&&m.updateAuthority?"/dashboard/token2022/metadata?mint="+report.mint:"/solana-token-creator"} className="sl-secondary inline-flex items-center gap-2 text-sm">{report.program==="Token-2022"&&m.source==="token-2022"&&m.updateAuthority?"Open authorized metadata management":"Compare token metadata options"}<ArrowRight size={15}/></Link></div>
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
    <div className="rounded-xl border border-border bg-background/40 p-4"><p className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">Verified launch stages</p>
      <ol className="grid gap-2 sm:grid-cols-3">{["Curve detected","Curve complete","Pool verified"].map((stage,index)=>{
        const reached=g.phase==="migrated"||g.phase==="complete-unverified"&&index<2||g.phase==="active"&&index===0
        return <li key={stage} className={"flex min-w-0 items-center gap-2 rounded-lg border p-3 text-xs font-semibold "+(reached?"border-primary/40 bg-primary/5 text-primary":"border-border text-muted-foreground")}><span className="shrink-0">{reached?<CheckCircle2 size={16}/>:<span className="grid h-4 w-4 place-items-center rounded-full border border-current">{index+1}</span>}</span>{stage}</li>
      })}</ol><p className="mt-3 text-sm leading-6 text-muted-foreground">{g.note}</p></div>
    <dl className="rounded-lg border border-border bg-background/30 px-4"><Field name="Bonding-curve account" value={g.curveAddress?<>{g.curveAddress}<AddressActions address={g.curveAddress} label="curve address"/></>:"Not detected"}/><Field name="Quote asset" value={quoteLabel}/><Field name="Canonical PumpSwap pool" value={g.destinationPool?<>{g.destinationPool}<AddressActions address={g.destinationPool} label="migration pool address"/></>:"Not verified"}/><Field name="Remaining curve token balance" value={g.remainingCurveTokens??"Not available"}/></dl>
    <p className="text-xs text-muted-foreground">Graduation progress percentages require the exact launch configuration; this checker reports verified on-chain stages instead of inventing a percentage.</p>
    <div className="flex flex-wrap gap-3">{g.phase==="migrated"&&g.destinationPool?<a href={"https://dexscreener.com/solana/"+g.destinationPool} target="_blank" rel="noopener noreferrer" className="sl-primary inline-flex items-center gap-2 text-sm">View migrated market <ExternalLink size={15}/></a>:null}<Link href="/pump-fun-token-creator" className="sl-secondary inline-flex items-center gap-2 text-sm">Explore Pump.fun launch tools <ArrowRight size={15}/></Link></div>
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
      const res=await fetch("/api/free-tools/token?mint="+encodeURIComponent(input.trim())+"&view="+view,{cache:"no-store"})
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
        <div className="rounded-xl border border-primary/25 bg-background/50 p-4 sm:p-5">
          <div className="flex min-w-0 items-start gap-3">
            {view!=="metadata"&&report.metadata.imageUrl&&report.metadata.imageCheck==="available"?<img alt="" referrerPolicy="no-referrer" src={report.metadata.imageUrl} className="h-12 w-12 shrink-0 rounded-xl border border-border object-contain" onError={e=>{e.currentTarget.style.visibility="hidden"}}/>:null}
            <div className="min-w-0 flex-1"><p className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary"><CheckCircle2 aria-hidden="true" size={15}/> MAINNET MINT VERIFIED</p><h2 className="mt-2 break-words text-xl font-bold sm:text-2xl">{report.metadata.symbol||"Solana token"}</h2>{view!=="metadata"&&report.metadata.name&&<p className="mt-1 break-words text-sm text-muted-foreground">{report.metadata.name}</p>}<span className="mt-2 inline-block rounded-md border border-border px-2 py-1 text-xs">{report.program}</span></div>
          </div><p className="mt-4 text-xs text-muted-foreground">Mint address</p><p className="mt-1 break-all font-mono text-xs">{report.mint}</p><AddressActions address={report.mint} label="mint address"/>
        </div>
        {view==="token"?<dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="min-w-0 rounded-xl border border-border bg-background/40 p-4"><dt className="text-xs text-muted-foreground">Total token supply</dt><dd className="mt-2 break-all text-xl font-bold tabular-nums">{supply(report.supplyBaseUnits,report.decimals)}</dd></div>
          <div className="min-w-0 rounded-xl border border-border bg-background/40 p-4"><dt className="text-xs text-muted-foreground">Decimals</dt><dd className="mt-2 text-xl font-bold tabular-nums">{report.decimals}</dd></div>
          <div className="min-w-0 rounded-xl border border-border bg-background/40 p-4"><dt className="mb-2 text-xs text-muted-foreground">Mint authority</dt><dd><AuthorityValue address={report.mintAuthority}/></dd></div>
          <div className="min-w-0 rounded-xl border border-border bg-background/40 p-4"><dt className="mb-2 text-xs text-muted-foreground">Freeze authority</dt><dd><AuthorityValue address={report.freezeAuthority}/></dd></div>
        </dl>:null}
        {view==="metadata"?<MetaView report={report}/>:view==="graduation"?<GraduationView report={report}/>:<>
          <section className="mt-6"><h3 className="text-lg font-semibold">Indexed Solana trading markets</h3>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">Reported pools are informational, not a live quote or proof of a tradable route. Jupiter may aggregate liquidity from supported venues.</p>
            {report.markets.length?<ul className="mt-4 grid gap-3">{report.markets.map(m=><PoolRow key={m.pairAddress} market={m}/>)}</ul>:<p className="mt-4 rounded-lg border border-border p-4 text-sm text-muted-foreground">{report.marketsStatus==="unavailable"?"Market index is temporarily unavailable. On-chain mint information above is still valid.":"No indexed Solana pairs were returned for this mint."}</p>}
          </section>
          <div className="mt-6 grid gap-3 sm:grid-cols-2"><Link href={"/pump-fun-graduation-checker?mint="+report.mint} className="sl-secondary justify-center text-center">Check Pump.fun graduation</Link><Link href={"/solana-token-metadata-checker?mint="+report.mint} className="sl-secondary justify-center text-center">Check metadata & logo</Link></div>
        </>}
        <div className="mt-6 rounded-xl border border-border bg-background/40 p-4"><p className="text-sm font-semibold">Continue with this token</p><div className="mt-3 flex flex-wrap gap-3">{view==="token"&&report.program==="SPL Token"?<Link prefetch={false} href={"/dashboard/create-pool?mode=pool&token="+report.mint+"&source=free-tool"} className="sl-secondary inline-flex items-center gap-2 text-sm">Explore Raydium pool creation <ArrowRight size={15}/></Link>:view==="token"?<Link href={"/solana-token-metadata-checker?mint="+report.mint} className="sl-secondary inline-flex items-center gap-2 text-sm">Check Token-2022 metadata <ArrowRight size={15}/></Link>:<Link href={"/solana-token-checker?mint="+report.mint} className="sl-secondary inline-flex items-center gap-2 text-sm">Check token &amp; markets <ArrowRight size={15}/></Link>}<Link href="/tools" className="sl-secondary">Browse launch tools</Link></div>{view==="token"&&<p className="mt-3 text-xs leading-5 text-muted-foreground">{report.program==="SPL Token"?"Creating a pool is optional. Verify token and venue compatibility before proceeding.":"This dashboard’s pool creator currently supports verified classic SPL routes; Token-2022 compatibility is not assumed."}</p>}</div>
        <p className="mt-4 text-xs text-muted-foreground">Checked {new Date(report.checkedAt).toLocaleString()}. This tool does not sign transactions or provide investment recommendations.</p>
      </div>}
    </div>
  </>
}
