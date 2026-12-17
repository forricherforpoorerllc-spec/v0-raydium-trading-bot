import { Coins, Layers, Rocket, Droplets, ShieldCheck, Wallet } from "lucide-react"

/** Read-only inventory of existing application areas. This is not a dashboard screenshot. */
export function ProductOverview() {
  const areas=[
    {icon:Coins,title:"Token Creator",detail:"Classic SPL & Token-2022"},
    {icon:Rocket,title:"Launch platforms",detail:"Pump.fun & Raydium LaunchLab"},
    {icon:Droplets,title:"Liquidity pools",detail:"Raydium & PumpSwap"},
    {icon:Layers,title:"Token-2022 tools",detail:"Metadata & transfer fees"},
    {icon:ShieldCheck,title:"Token management",detail:"Supply & authorities"},
    {icon:Wallet,title:"Wallets & sessions",detail:"Balances & recovery information"},
  ]
  return <figure className="relative overflow-hidden rounded-2xl border border-primary/25 bg-[hsl(220_16%_7%)] shadow-[0_20px_70px_-40px_hsl(174_100%_44%/.35)]">
    <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
      <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-primary"/><span className="text-sm font-semibold">Solana Launch Tools</span></div>
      <span className="rounded border border-border px-2 py-1 text-[10px] font-medium text-muted-foreground">PRODUCT OVERVIEW</span>
    </div>
    <div className="p-5 sm:p-6">
      <p className="sl-eyebrow">APPLICATION AREAS</p>
      <div className="mt-4 grid grid-cols-2 gap-3">{areas.map(({icon:Icon,title,detail})=><div key={title} className="rounded-xl border border-border bg-card p-4"><span className="grid h-9 w-9 place-items-center rounded-lg bg-primary/10 text-primary"><Icon size={19}/></span><p className="mt-3 text-sm font-semibold">{title}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{detail}</p></div>)}</div>
    </div>
    <figcaption className="border-t border-border px-5 py-3 text-xs text-muted-foreground">Feature overview based on the existing application navigation.</figcaption>
  </figure>
}
