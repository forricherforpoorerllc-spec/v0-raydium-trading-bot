import Link from "next/link"
import { ArrowRight, Layers, Coins, Fingerprint, FileCheck2 } from "lucide-react"
import { MarketingShell } from "@/components/marketing/Shell"
import { MarketingToolCard } from "@/components/marketing/ToolCard"
import { MarketingFAQ } from "@/components/marketing/FAQ"
import { MarketingHero } from "@/components/marketing/MarketingHero"
import { HomepageShowcase } from "@/components/marketing/HomepageShowcase"
import { publicCategories } from "@/lib/marketing/public-categories"
import { publicToolContent } from "@/lib/marketing/public-tool-content"
import { createMarketingMetadata } from "@/lib/marketing/metadata"

export const metadata = createMarketingMetadata({path:"/",title:"Solana Token Creator, Launchpads & Liquidity Tools",description:"Create SPL and Token-2022 tokens, explore Pump.fun and LaunchLab, compare Raydium pool tools, and review token management and Volume Bot information."})

// Keep the homepage's established compact tool grid while the full directory
// lists the additional verified application destinations.
const featuredToolSlugs = new Set([
  "solana-token-creator", "token-2022-creator", "pump-fun-token-creator",
  "raydium-pool-creator", "solana-token-burn", "solana-freeze-authority",
  "solana-token-metadata", "token-2022-transfer-fees",
])

export default function LandingPage() {
  return <MarketingShell>
    <MarketingHero />
    <div className="slx-home-sections">
    <section id="tools" className="relative mx-auto max-w-7xl px-5 pb-12 pt-5 sm:px-8 sm:pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="sl-eyebrow">01 / TOKEN TOOLS</p><h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Find your next tool</h2><p className="mt-2 text-sm text-muted-foreground">Create a token or manage an existing mint from the corresponding application screen.</p></div><Link href="/tools" className="inline-flex items-center gap-2 text-sm font-semibold text-primary">View all <ArrowRight size={16}/></Link></div>
      <div className="mt-5 grid grid-cols-1 gap-3 min-[370px]:grid-cols-2 lg:grid-cols-3 lg:gap-4">{publicToolContent.filter(tool=>featuredToolSlugs.has(tool.slug)).map((tool,index)=><MarketingToolCard key={tool.slug} tool={tool} index={index}/>)}</div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">{publicCategories.filter(c=>c.id==="launch"||c.id==="learn").map(c=><Link key={c.id} href={"/tools#"+c.id} className="sl-panel flex items-center justify-between gap-4 p-5"><div><h3 className="font-semibold">{c.title}</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">{c.description}</p></div><ArrowRight size={18} className="shrink-0 text-primary"/></Link>)}</div>
    </section>
    <HomepageShowcase />
    <section className="sl-band"><div className="mx-auto grid max-w-7xl gap-8 px-5 py-12 sm:px-8 sm:py-16 lg:grid-cols-[0.9fr_1.1fr] lg:items-center"><div><p className="sl-eyebrow">02 / TOKEN STANDARDS</p><h2 className="mt-3 text-3xl font-bold tracking-tight">SPL or Token-2022?</h2><p className="mt-4 max-w-lg leading-7 text-muted-foreground">Classic SPL and Token-2022 are different token programs. Select a program based on intended integrations, not just the number of available options. Extensions can affect how transfers and metadata work.</p></div><div className="grid gap-3 sm:grid-cols-2">{[{icon:Coins,title:"Classic SPL",text:"Established Solana token program, with mint and freeze authority options.",href:"/solana-token-creator"},{icon:Layers,title:"Token-2022",text:"Supported on-mint metadata and transfer-fee extensions.",href:"/token-2022-creator"}].map(({icon:Icon,...p})=><Link key={p.href} href={p.href} className="sl-panel group p-5"><Icon size={24} className="text-primary"/><h3 className="mt-4 text-lg font-semibold">{p.title}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{p.text}</p><span className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-primary">Compare details <ArrowRight size={14}/></span></Link>)}</div></div></section>
    <section className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-16"><p className="sl-eyebrow">03 / ON-CHAIN BASICS</p><div className="mt-5 grid gap-4 lg:grid-cols-2">{[{icon:FileCheck2,title:"Understand fees and permissions",body:"Creating or changing a token can involve platform charges, account deposits and network fees. Review the actual amount before approving a transaction. Authority revocation and token burns can be permanent; verify the mint and your authorization before making a change."},{icon:Fingerprint,title:"Verify what happens on-chain",body:"A token's display name does not uniquely identify it. Use its mint address and confirmed transaction records to verify the program, supply, authorities and account state. Transaction activity alone is not evidence of independent market demand or a guarantee of value."}].map(({icon:Icon,title,body})=><article key={title} className="sl-panel p-6 sm:p-8"><Icon size={25} className="text-primary"/><h2 className="mt-4 text-xl font-semibold">{title}</h2><p className="mt-3 leading-7 text-muted-foreground">{body}</p></article>)}</div></section>
    <section id="faq" className="mx-auto max-w-4xl px-5 pb-16 sm:px-8"><p className="sl-eyebrow mb-3">04 / COMMON QUESTIONS</p><MarketingFAQ items={[{question:"Which token standards are covered?",answer:"Classic SPL and supported Token-2022 configurations. Verify protocol compatibility for your specific token."},{question:"Does token creation automatically create a market?",answer:"No. A mint and a liquidity pool are distinct on-chain objects."},{question:"Can burned tokens or revoked authorities be restored?",answer:"Confirmed token burns and authority revocations are irreversible."},{question:"Does this page connect a wallet?",answer:"No. This public page presents information; opening an existing application tool is a separate action."}]}/></section>
    </div>
  </MarketingShell>
}
