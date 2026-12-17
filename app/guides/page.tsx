import Link from "next/link"
import { ArrowRight, BookOpen } from "lucide-react"
import { MarketingShell } from "@/components/marketing/Shell"
import { MarketingBreadcrumbs } from "@/components/marketing/Breadcrumbs"
import { publicGuides, publicGuideCategories } from "@/lib/marketing/public-guides"
import { createMarketingMetadata } from "@/lib/marketing/metadata"

export const metadata = createMarketingMetadata({
  path: "/guides",
  title: "Solana Guides: Tokens, Launchpads & Liquidity",
  description: "Read practical guides to creating Solana tokens, comparing Pump.fun and LaunchLab, funding liquidity pools, managing authorities and understanding trading volume.",
})

export default function GuidesDirectory() {
  return <MarketingShell>
    <header className="sl-hero border-b border-border">
      <div className="mx-auto max-w-7xl px-5 pb-10 pt-6 sm:px-8 sm:pb-12">
        <MarketingBreadcrumbs items={[{ label:"Guides" }]}/>
        <p className="sl-eyebrow mt-7">SOLANA KNOW-HOW</p>
        <h1 className="mt-3 max-w-3xl text-3xl font-bold tracking-tight sm:text-5xl">Solana token guides</h1>
        <p className="mt-4 max-w-3xl text-base leading-7 text-muted-foreground sm:text-lg">Creating a token, picking a launchpad or figuring out pool liquidity? Start with the decision you're making. Each guide explains the steps, tradeoffs and on-chain checks without the jargon.</p>
        <nav aria-label="Guide categories" className="mt-6 flex flex-wrap gap-2">
          {publicGuideCategories.map(category=><a key={category} href={"#"+category.toLowerCase()} className="sl-secondary">{category === "Create" ? "Create tokens" : category === "Launch" ? "Launch and liquidity" : "Manage and understand"}</a>)}
        </nav>
      </div>
    </header>
    <div className="mx-auto max-w-7xl space-y-12 px-5 py-10 sm:px-8">
      {publicGuideCategories.map(category => {
        const guides = publicGuides.filter(guide=>guide.category===category)
        const desc = category==="Create"
          ? "Choose your token program, estimate costs and prepare for creation."
          : category==="Launch"
          ? "Compare bonding-curve launches, liquidity pools and market options."
          : "Understand permissions, fees, token burns and what trading metrics mean."
        return <section id={category.toLowerCase()} key={category} className="scroll-mt-24">
          <p className="sl-eyebrow">{category.toUpperCase()}</p>
          <h2 className="mt-2 text-2xl font-semibold">{category==="Create"?"Create a token":category==="Launch"?"Launch and provide liquidity":"Manage and understand your token"}</h2>
          <p className="mt-2 max-w-2xl text-sm leading-7 text-muted-foreground">{desc}</p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {guides.map(guide=><Link key={guide.slug} href={"/guides/"+guide.slug} className="sl-panel group flex h-full flex-col p-5">
              <BookOpen size={22} className="text-primary"/>
              <h3 className="mt-3 text-lg font-semibold leading-6">{guide.title}</h3>
              <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{guide.summary}</p>
              <span className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-primary">Read guide <ArrowRight size={16}/></span>
            </Link>)}
          </div>
        </section>
      })}
      <section className="sl-panel p-6">
        <h2 className="text-xl font-semibold">Looking for the tool instead?</h2>
        <p className="mt-2 max-w-2xl text-sm leading-7 text-muted-foreground">The guides explain your options. The tools directory links to the actual token creation, launch, pool and management workflows.</p>
        <Link href="/tools" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-primary">Browse Solana token tools <ArrowRight size={16}/></Link>
      </section>
    </div>
  </MarketingShell>
}
