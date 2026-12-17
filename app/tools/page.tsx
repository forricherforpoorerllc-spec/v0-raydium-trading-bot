import Link from "next/link"
import { MarketingShell } from "@/components/marketing/Shell"
import { MarketingToolCard } from "@/components/marketing/ToolCard"
import { MarketingBreadcrumbs } from "@/components/marketing/Breadcrumbs"
import { publicCategories, categoryTools } from "@/lib/marketing/public-categories"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
export const metadata=createMarketingMetadata({path:"/tools",title:"Solana Token Tools & Free Checkers | Launch & Manage",description:"Use free Solana token, Pump.fun graduation and metadata checkers or estimate launch costs. Explore SPL creation, Raydium pools and token tools."})
export default function ToolsPage(){
 return <MarketingShell><section className="sl-hero border-b border-border"><div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14"><MarketingBreadcrumbs items={[{label:"Tools"}]}/><p className="sl-eyebrow mt-6">TOOL DIRECTORY</p><h1 className="mt-2 text-4xl font-bold tracking-tight sm:text-5xl">Solana token tools</h1><p className="mt-4 max-w-2xl text-lg leading-7 text-muted-foreground">Check an existing token for free, estimate launch costs, or create, launch and manage a token. Choose the task you want to complete. <Link href="/guides" className="text-primary underline underline-offset-4">Not sure where to start? Read the guides.</Link></p><nav aria-label="Tool categories" className="mt-6 flex flex-wrap gap-2">{publicCategories.map(c=><a key={c.id} href={"#"+c.id} className="sl-secondary">{c.title}</a>)}</nav></div></section>
 <div className="mx-auto max-w-7xl space-y-12 px-5 py-10 sm:px-8">{publicCategories.map((category,i)=><section key={category.id} id={category.id}><p className="sl-eyebrow">{String(i+1).padStart(2,"0")} / {category.title.toUpperCase()}</p><h2 className="mt-2 text-2xl font-semibold tracking-tight">{category.title}</h2><p className="mt-2 text-muted-foreground">{category.description}</p><div className="mt-5 grid grid-cols-1 gap-3 min-[370px]:grid-cols-2 lg:grid-cols-3">{categoryTools(category).map((tool,index)=><MarketingToolCard key={tool.slug} tool={tool} index={index}/>)}</div></section>)}</div></MarketingShell>
}
