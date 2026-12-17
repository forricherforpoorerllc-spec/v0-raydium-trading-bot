"use client"
import {useMemo,useState} from "react"
import Link from "next/link"
import {ArrowRight,Calculator,Info} from "lucide-react"

export type LaunchFeeOption={id:string;label:string;kind:"mint"|"launch"|"pool";platformFeeSol:number;href:string;additionalBuyerOption:boolean}
function validSol(raw:string):number|null{
  if(!/^(0|[1-9]\d{0,6})(?:\.\d{0,6})?$/.test(raw))return null
  const number=Number(raw)
  return Number.isFinite(number)&&number>=0?number:null
}
function amount(n:number){return (Math.round(n*1e9)/1e9).toLocaleString("en-US",{maximumFractionDigits:9,minimumFractionDigits:2})}
export function LaunchCostCalculator({options,walletFeeSol}:{options:LaunchFeeOption[];walletFeeSol:number}){
  const [selected,setSelected]=useState(options[0]?.id||"")
  const [wallets,setWallets]=useState(0)
  const [purchase,setPurchase]=useState("0")
  const [liquidity,setLiquidity]=useState("0")
  const [network,setNetwork]=useState("0")
  const option=options.find(item=>item.id===selected)||options[0]
  const estimation=useMemo(()=>{
    const values=[validSol(purchase),validSol(liquidity),validSol(network)]
    if(values.some(x=>x===null))return null
    const [buy,liquid,extra]=values as number[]
    const optional=option?.additionalBuyerOption?wallets*walletFeeSol:0
    const service=(option?.platformFeeSol||0)+optional
    return {buy,liquid,extra,optional,service,total:service+buy+liquid+extra}
  },[option,wallets,walletFeeSol,purchase,liquidity,network])
  if(!option)return <p>No fee options configured.</p>
  return <div>
    <div className="flex items-center gap-2"><Calculator size={20} className="text-primary"/><h2 className="text-xl font-semibold">Calculate an estimated SOL budget</h2></div>
    <p className="mt-2 text-sm leading-6 text-muted-foreground">Select one action and customize the amounts you plan to spend. The platform fee is read from the current application pricing code. Network fees, account rent and venue costs are not a live quote.</p>
    <div className="mt-6 grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)]"><div className="grid min-w-0 gap-4 rounded-xl border border-border bg-background/40 p-4 sm:grid-cols-2 lg:grid-cols-1">
      <label className="sm:col-span-2"><span className="mb-2 block text-sm font-semibold">What do you want to do?</span>
        <select data-testid="launch-action" value={selected} onChange={e=>{setSelected(e.target.value);setWallets(0)}} className="w-full rounded-lg border border-border bg-background p-3 text-sm text-foreground">
          {options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </label>
      <label><span className="mb-2 block text-sm font-medium">Initial token purchase (SOL)</span>
        <input value={purchase} onChange={e=>setPurchase(e.target.value)} inputMode="decimal" aria-label="Initial token purchase SOL" className="w-full rounded-lg border border-border bg-background p-3 font-mono text-sm" placeholder="0"/></label>
      <label><span className="mb-2 block text-sm font-medium">SOL for liquidity (SOL)</span>
        <input value={liquidity} onChange={e=>setLiquidity(e.target.value)} inputMode="decimal" aria-label="Liquidity SOL" className="w-full rounded-lg border border-border bg-background p-3 font-mono text-sm" placeholder="0"/></label>
      <label><span className="mb-2 block text-sm font-medium">Network, rent & venue reserve (SOL)</span>
        <input value={network} onChange={e=>setNetwork(e.target.value)} inputMode="decimal" aria-label="Network rent and venue SOL" className="w-full rounded-lg border border-border bg-background p-3 font-mono text-sm" placeholder="Enter your estimate"/></label>
      {option.additionalBuyerOption&&<label><span className="mb-2 block text-sm font-medium">Optional additional buyer wallets</span>
        <select value={wallets} aria-label="Additional buyer wallets" onChange={e=>setWallets(Number(e.target.value))} className="w-full rounded-lg border border-border bg-background p-3 text-sm">{[0,1,2,3].map(n=><option key={n} value={n}>{n} extra</option>)}</select>
      </label>}
    </div>
    <div className="min-w-0">{!estimation?<p role="alert" className="mt-5 rounded-lg border border-destructive/40 p-4 text-sm text-destructive">Enter nonnegative SOL amounts with at most six decimal places.</p>:<section className="rounded-xl border border-primary/30 bg-primary/5 p-4 sm:p-5" aria-label="Estimated launch budget" data-testid="cost-result">
      <div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Your selected action</p><p className="mt-1 break-words text-sm font-medium">{option.label}</p><h3 className="mt-5 text-sm font-semibold">Estimated SOL budget</h3><span className="mt-2 block break-all font-mono text-3xl font-bold tabular-nums text-primary" data-testid="estimated-sol">{amount(estimation.total)} SOL</span></div>
      <dl className="mt-5 divide-y divide-border text-sm">
        {[
          ["Platform service charge",estimation.service],
          ["Initial token purchase",estimation.buy],
          ["Provided liquidity",estimation.liquid],
          ["Network, rent & venue estimate",estimation.extra],
        ].map(([label,value])=><div key={String(label)} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3"><dt className="text-muted-foreground">{label}</dt><dd className="font-mono font-semibold">{amount(Number(value))} SOL</dd></div>)}
      </dl>
      {estimation.optional>0&&<p className="text-xs text-muted-foreground">The service charge includes {amount(estimation.optional)} SOL for {wallets} additional buyer wallet{wallets===1?"":"s"}.</p>}
      <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-muted-foreground"><Info size={15} className="shrink-0"/>This total adds only the amounts entered above; zero does not mean a transaction has zero network costs. Live protocol charges, token contributions and price impact may differ.</p>
    </section>}
    <div className="mt-4 flex flex-wrap gap-3"><Link prefetch={false} href={option.href} className="sl-primary inline-flex items-center gap-2">Open {option.label}<ArrowRight size={16}/></Link><Link href="/pricing" className="sl-secondary">Review fee breakdown</Link></div></div></div>
    <section className="mt-6" aria-label="Compare platform charges"><h3 className="text-lg font-semibold">Compare launch paths</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Base platform charges only. Select an action to estimate your full budget above.</p><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{options.map(o=><button key={o.id} type="button" aria-pressed={o.id===option.id} onClick={()=>{if(o.id!==option.id){setSelected(o.id);setWallets(0)}}} className={"min-w-0 rounded-xl border p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary "+(o.id===option.id?"border-primary/50 bg-primary/5":"border-border bg-background/40 hover:border-primary/40")}><span className="block text-xs font-semibold leading-5">{o.label}</span><span className="mt-2 block break-all font-mono text-lg font-bold text-primary">{amount(o.platformFeeSol)} SOL</span></button>)}</div></section>
  </div>
}
