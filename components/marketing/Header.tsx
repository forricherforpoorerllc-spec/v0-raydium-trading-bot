import Link from "next/link"
import { ArrowRight, Menu } from "lucide-react"
import { marketingSite } from "@/lib/marketing/site-config"

const nav = [
  { href: "/tools", label: "All tools" },
  { href: "/solana-token-creator", label: "Token creator" },
  { href: "/#volume-bot", label: "Volume Bot" },
  { href: "/#pumpfun", label: "Launch" },
  { href: "/#freeze", label: "Manage" },
  { href: "/pricing", label: "Pricing" },
]
export function BrandMark() {
  return <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
    <svg viewBox="0 0 24 24" width="23" height="23" fill="none"><path d="M5 8l7-4 7 4-7 4-7-4Z" fill="currentColor"/><path d="m5 12 7 4 7-4M5 16l7 4 7-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
  </span>
}
export function MarketingHeader() {
  return <header className="slx-topbar sticky top-0 z-40 border-b border-border bg-background">
    <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-5 sm:px-8">
      <Link href="/" className="slx-brand flex min-w-0 items-center gap-2.5 font-bold tracking-tight"><BrandMark/><span className="slx-brand-text text-sm sm:text-base">{marketingSite.name}</span></Link>
      <nav aria-label="Primary navigation" className="hidden items-center gap-4 text-sm text-muted-foreground xl:flex">{nav.map(n=><Link key={n.href} href={n.href} className="hover:text-primary">{n.label}</Link>)}</nav>
      <Link href="/dashboard" className="slx-nav-cta hidden items-center gap-2 rounded-lg border border-primary bg-primary/10 px-4 py-2.5 text-sm font-semibold text-foreground sm:flex">Launch App <ArrowRight size={15}/></Link>
      <details className="relative xl:hidden"><summary aria-label="Open navigation" className="grid h-11 w-11 cursor-pointer list-none place-items-center rounded-lg border border-border"><Menu size={20}/></summary><nav aria-label="Mobile navigation" className="absolute right-0 top-12 w-56 rounded-lg border border-border bg-card p-2 shadow-xl">{nav.map(n=><Link key={n.href} href={n.href} className="block rounded-md px-3 py-3 text-sm hover:bg-muted">{n.label}</Link>)}</nav></details>
    </div>
  </header>
}
