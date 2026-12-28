import Link from "next/link"
import { ArrowRight, Menu } from "lucide-react"
import { marketingSite } from "@/lib/marketing/site-config"
import { BrandGlyph } from "./BrandGlyph"

const nav = [
  { href: "/tools", label: "Tools" },
  { href: "/guides", label: "Guides" },
  { href: "/docs", label: "Docs" },
  { href: "/solana-token-creator", label: "Token creator" },
  { href: "/dashboard/volume", label: "Volume Bot" },
  { href: "/#pumpfun", label: "Launch" },
  { href: "/#freeze", label: "Manage" },
  { href: "/pricing", label: "Pricing" },
]
export function BrandMark() {
  return <BrandGlyph className="h-10 w-10 shrink-0 drop-shadow-[0_0_10px_rgba(0,235,221,0.25)]"/>
}
export function MarketingHeader() {
  return <header className="slx-topbar sticky top-0 z-40 border-b border-border bg-background">
    <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-5 sm:px-8">
      <Link href="/" className="slx-brand flex min-w-0 items-center gap-2.5 font-bold tracking-tight"><BrandMark/><span className="slx-brand-text text-base font-extrabold sm:text-xl">Solana <strong className="text-primary">Launch Tools</strong></span></Link>
      <nav aria-label="Primary navigation" className="hidden items-center gap-4 text-sm text-muted-foreground xl:flex">{nav.map(n=><Link key={n.href} href={n.href} className="hover:text-primary">{n.label}</Link>)}</nav>
      <Link href="/dashboard/volume" className="slx-nav-cta flex shrink-0 items-center gap-1 rounded-lg border border-primary bg-primary/10 px-2.5 py-2.5 text-xs font-semibold text-foreground sm:gap-2 sm:px-4 sm:text-sm"><span className="sm:hidden">Volume</span><span className="hidden sm:inline">Launch Volume Bot</span><ArrowRight size={15}/></Link>
      <details className="relative xl:hidden"><summary aria-label="Open navigation" className="grid h-11 w-11 cursor-pointer list-none place-items-center rounded-lg border border-border"><Menu size={20}/></summary><nav aria-label="Mobile navigation" className="absolute right-0 top-12 w-56 rounded-lg border border-border bg-card p-2 shadow-xl">{nav.map(n=><Link key={n.href} href={n.href} className="block rounded-md px-3 py-3 text-sm hover:bg-muted">{n.label}</Link>)}</nav></details>
    </div>
  </header>
}
