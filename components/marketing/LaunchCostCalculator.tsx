"use client"
import {useMemo,useState} from "react"
import Link from "next/link"
import {ArrowRight,Calculator,Info} from "lucide-react"
import {budgetHandoffHref,parseBudgetSol,PUMP_BUYER_SOL_ESTIMATE,type LaunchFeeOption,type LaunchBudgetAction} from "@/lib/marketing/launch-budget"

const unit=1e9
const lamports=(sol:number)=>Math.round(sol*unit)
const amount=(n:number)=>(n/unit).toLocaleString("en-US",{maximumFractionDigits:9,minimumFractionDigits:2})
export function LaunchCostCalculator({options,walletFeeSol}:{options:LaunchFeeOption[];walletFeeSol:number}){
  const [selected,setSelected]=useState<LaunchBudgetAction>(options[0]?.id??"spl")
  const [wallets,setWallets]=useState(0)
  const [purchase,setPurchase]=useState("0")
  const [liquidity,setLiquidity]=useState("0")
  const [buyerSol,setBuyerSol]=useState("0.1")
  const [network,setNetwork]=useState("0")
  const option=options.find(item=>item.id===selected)||options[0]
  function selectOption(id:string){
    const next=options.find(o=>o.id===id)
    if(!next||next.id===selected)return
    setSelected(next.id);setWallets(next.buyers==="required-variable"?1:0)
    setPurchase("0");setLiquidity("0");setBuyerSol("0.1")
  }
  const estimation=useMemo(()=>{
    const buy=option?.creatorBuy?parseBudgetSol(purchase,option.id==="launchlab"?10:1000000):"0"
    const liquid=option?.liquidity?parseBudgetSol(liquidity):"0"
    const extra=parseBudgetSol(network)
    const perBuyer=option?.buyers==="required-variable"?parseBudgetSol(buyerSol):String(PUMP_BUYER_SOL_ESTIMATE)
    if(buy===undefined||liquid===undefined||extra===undefined||perBuyer===undefined)return null
    if(option?.buyers==="required-variable"&&Number(perBuyer)<=0)return null
    const count=option?.buyers?wallets:0
    const optional=count*lamports(walletFeeSol),buyerCapital=count*lamports(Number(perBuyer))
    const service=lamports(option?.platformFeeSol||0)+optional
    return {buy:lamports(Number(buy)),liquid:lamports(Number(liquid)),extra:lamports(Number(extra)),optional,buyerCapital,service,total:service+buyerCapital+lamports(Number(buy))+lamports(Number(liquid))+lamports(Number(extra))}
  },[option,wallets,walletFeeSol,purchase,liquidity,buyerSol,network])
  if(!option)return <p>No fee options configured.</p>
  const inputClass="w-full rounded-lg border border-border bg-background p-3 font-mono text-sm"
  return <div>
    <div className="flex items-center gap-2"><Calculator size={20} className="text-primary"/><h2 className="text-xl font-semibold">Calculate an estimated SOL budget</h2></div>
    <p className="mt-2 text-sm leading-6 text-muted-foreground">Choose an existing launch workflow. Platform charges come from the application pricing code; network, account rent and protocol costs are estimates.</p>
    <div className="mt-6 grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)]"><div className="grid min-w-0 gap-4 rounded-xl border border-border bg-background/40 p-4 sm:grid-cols-2 lg:grid-cols-1">
      <label className="sm:col-span-2"><span className="mb-2 block text-sm font-semibold">What do you want to do?</span>
        <select data-testid="launch-action" value={selected} onChange={e=>selectOption(e.target.value)} className="w-full rounded-lg border border-border bg-background p-3 text-sm text-foreground">
          {options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </label>
      {option.creatorBuy&&<label><span className="mb-2 block text-sm font-medium">Initial creator purchase (SOL)</span>
        <input value={purchase} onChange={e=>setPurchase(e.target.value)} inputMode="decimal" aria-label="Initial token purchase SOL" className={inputClass} placeholder="0"/></label>}
      {option.liquidity&&<label><span className="mb-2 block text-sm font-medium">SOL for liquidity</span>
        <input value={liquidity} onChange={e=>setLiquidity(e.target.value)} inputMode="decimal" aria-label="Liquidity SOL" className={inputClass} placeholder="0"/></label>}
      {option.buyers&&<label><span className="mb-2 block text-sm font-medium">{option.buyers==="required-variable"?"Initial buyer wallets (required)":"Optional additional buyer wallets"}</span>
        <select value={wallets} aria-label="Additional buyer wallets" onChange={e=>setWallets(Number(e.target.value))} className="w-full rounded-lg border border-border bg-background p-3 text-sm">{(option.buyers==="required-variable"?[1,2,3]:[0,1,2,3]).map(n=><option key={n} value={n}>{n} {option.buyers==="required-variable"?"wallet"+(n===1?"":"s"):"extra"}</option>)}</select>
      </label>}
      {option.buyers==="required-variable"&&<label><span className="mb-2 block text-sm font-medium">SOL per initial buyer</span><input value={buyerSol} onChange={e=>setBuyerSol(e.target.value)} inputMode="decimal" aria-label="SOL per initial buyer" className={inputClass}/></label>}
      {option.buyers==="optional-fixed"&&wallets>0&&<p className="text-xs text-muted-foreground sm:col-span-2">The existing Pump.fun wizard budgets {PUMP_BUYER_SOL_ESTIMATE} SOL per additional wallet, apart from service and network fees.</p>}
      <label><span className="mb-2 block text-sm font-medium">Network, rent & venue reserve (SOL)</span>
        <input value={network} onChange={e=>setNetwork(e.target.value)} inputMode="decimal" aria-label="Network rent and venue SOL" className={inputClass} placeholder="Enter your estimate"/></label>
    </div>
    <div className="min-w-0">{!estimation?<p role="alert" className="mt-5 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">Enter nonnegative SOL amounts with at most six decimal places, up to 1,000,000 SOL. LaunchLab creator purchases are limited to 10 SOL and AMM V4 requires positive initial buyer funding.</p>:<section className="rounded-xl border border-primary/30 bg-primary/5 p-4 sm:p-5" aria-label="Estimated launch budget" data-testid="cost-result">
      <div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Your selected action</p><p className="mt-1 break-words text-sm font-medium">{option.label}</p><h3 className="mt-5 text-sm font-semibold">Estimated SOL budget</h3><span className="mt-2 block break-all font-mono text-3xl font-bold tabular-nums text-primary" data-testid="estimated-sol">{amount(estimation.total)} SOL</span></div>
      <dl className="mt-5 divide-y divide-border text-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3"><dt className="text-muted-foreground">Platform service charge</dt><dd data-testid="platform-service-charge" className="font-mono font-semibold">{amount(estimation.service)} SOL</dd></div>
        {option.creatorBuy&&<div className="flex flex-wrap justify-between gap-2 py-3"><dt className="text-muted-foreground">Creator purchase</dt><dd className="font-mono font-semibold">{amount(estimation.buy)} SOL</dd></div>}
        {option.liquidity&&<div className="flex flex-wrap justify-between gap-2 py-3"><dt className="text-muted-foreground">Provided liquidity</dt><dd className="font-mono font-semibold">{amount(estimation.liquid)} SOL</dd></div>}
        {option.buyers&&<div className="flex flex-wrap justify-between gap-2 py-3"><dt className="text-muted-foreground">Initial buyer capital</dt><dd data-testid="buyer-capital" className="font-mono font-semibold">{amount(estimation.buyerCapital)} SOL</dd></div>}
        <div className="flex flex-wrap justify-between gap-2 py-3"><dt className="text-muted-foreground">Network, rent & venue estimate</dt><dd className="font-mono font-semibold">{amount(estimation.extra)} SOL</dd></div>
      </dl>
      {estimation.optional>0&&<p className="text-xs text-muted-foreground">The service charge includes {amount(estimation.optional)} SOL for {wallets} initial buyer wallet{wallets===1?"":"s"}.</p>}
      <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-muted-foreground"><Info size={15} className="shrink-0"/>This is a planning estimate, not a live quote or minimum funding requirement. The launch screen checks actual requirements. Availability depends on supported token types and deployment settings.</p>
    </section>}
    <div className="mt-4 flex flex-wrap gap-3">{estimation&&<Link prefetch={false} href={budgetHandoffHref(option,{buy:purchase,liquidity,wallets,buyerSol})} className="sl-primary inline-flex items-center gap-2">Open {option.label}<ArrowRight size={16}/></Link>}<Link href="/pricing" className="sl-secondary">Review fee breakdown</Link></div></div></div>
    <section className="mt-6" aria-label="Compare platform charges"><h3 className="text-lg font-semibold">Compare launch paths</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Minimum platform charges only. Select an action to estimate the budget, including the required buyer for AMM V4.</p><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{options.map(o=><button key={o.id} type="button" aria-pressed={o.id===option.id} onClick={()=>selectOption(o.id)} className={"min-w-0 rounded-xl border p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary "+(o.id===option.id?"border-primary/50 bg-primary/5":"border-border bg-background/40 hover:border-primary/40")}><span className="block text-xs font-semibold leading-5">{o.label}</span><span className="mt-2 block break-all font-mono text-lg font-bold text-primary">{amount(lamports(o.platformFeeSol)+(o.buyers==="required-variable"?lamports(walletFeeSol):0))} SOL</span></button>)}</div></section>
  </div>
}
