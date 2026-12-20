import Link from "next/link"
import { BrandMark } from "./Header"
import { marketingSite } from "@/lib/marketing/site-config"

const featuredTools = [
  { href:"/solana-token-creator",label:"Solana token creator" },
  { href:"/token-2022-creator",label:"Token-2022" },
  { href:"/pump-fun-token-creator",label:"Pump.fun launches" },
  { href:"/raydium-launchlab",label:"Raydium LaunchLab" },
  { href:"/raydium-pool-creator",label:"Raydium liquidity" },
  { href:"/tools",label:"All tools" },
]
const information = [
  { href:"/docs",label:"Getting started" },
  { href:"/guides",label:"Solana guides" },
  { href:"/supported-platforms",label:"Supported platforms" },
  { href:"/pricing",label:"Fee reference" },
  { href:"/support",label:"Help" },
  { href:"/about",label:"About" },
  { href:"/changelog",label:"Development updates" },
  { href:"/terms",label:"Terms of Service" },
  { href:"/privacy",label:"Privacy Notice" },
]

export function MarketingFooter() {
  return <footer className="border-t border-border bg-card/30">
    <div className="mx-auto grid max-w-7xl gap-7 px-5 py-9 sm:px-8 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div>
        <Link href="/" className="flex items-center gap-2.5 font-bold"><BrandMark/>{marketingSite.name}</Link>
        <p className="mt-3 max-w-xs text-sm leading-6 text-muted-foreground">Create Solana tokens, compare launch routes and manage token settings with clear explanations.</p>
        <p className="mt-3 max-w-xs text-xs leading-5 text-muted-foreground">Public-tool analytics use aggregate counts, respect browser privacy signals, and exclude wallet and transaction data.</p>
      </div>
      <div className="grid grid-cols-2 gap-5">
        <nav aria-label="Featured Solana tools" className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground">Explore tools</p>
          {featuredTools.map(item=><Link key={item.href} href={item.href} className="block text-xs leading-5 text-muted-foreground hover:text-primary sm:text-sm">{item.label}</Link>)}
        </nav>
        <nav aria-label="Documentation and support" className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-foreground">Information</p>
          {information.map(item=><Link key={item.href} href={item.href} className="block text-xs leading-5 text-muted-foreground hover:text-primary sm:text-sm">{item.label}</Link>)}
        </nav>
      </div>
    </div>
  </footer>
}
