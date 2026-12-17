import Link from "next/link"
import { BrandMark } from "./Header"
import { marketingSite } from "@/lib/marketing/site-config"
import { publicToolContent } from "@/lib/marketing/public-tool-content"
export function MarketingFooter() {
  return <footer className="border-t border-border bg-card/30">
    <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1fr_2fr]">
      <div><Link href="/" className="flex items-center gap-2.5 font-bold"><BrandMark/>{marketingSite.name}</Link><p className="mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">Solana token creation and management information. Review permissions and transaction costs before acting.</p></div>
      <nav aria-label="Footer navigation" className="grid gap-3 text-sm text-muted-foreground sm:grid-cols-2">{publicToolContent.map(p=><Link key={p.slug} href={"/"+p.slug} className="hover:text-primary">{p.title}</Link>)}<Link href="/tools">All tools</Link><Link href="/pricing">Fee reference</Link><Link href="/terms">Terms of Service</Link></nav>
    </div>
  </footer>
}
