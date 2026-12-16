import { MarketingShell } from "@/components/marketing/Shell"
import { MarketingToolCard } from "@/components/marketing/ToolCard"
import { MarketingBreadcrumbs } from "@/components/marketing/Breadcrumbs"
import { publicToolContent } from "@/lib/marketing/public-tool-content"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
export const metadata = createMarketingMetadata({path:"/tools",title:"Solana Token Tools",description:"Browse token creation and management tools for classic SPL and supported Token-2022 operations."})
export default function ToolsPage() {
  return <MarketingShell><div className="mx-auto max-w-7xl px-5 py-10 sm:px-8"><MarketingBreadcrumbs items={[{label:"Tools"}]}/><h1 className="mt-6 text-4xl font-bold tracking-tight">Solana token tools</h1><p className="mt-4 max-w-2xl text-lg text-muted-foreground">Token creation, standards and management. Explore each operation, the requirements and what changes on-chain.</p><div className="mt-8 grid gap-3 min-[370px]:grid-cols-2 lg:grid-cols-3">{publicToolContent.map((tool,index)=><MarketingToolCard key={tool.slug} tool={tool} index={index}/>)}</div></div></MarketingShell>
}
