import Link from "next/link"
import { ArrowUpRight, Coins, Layers, Flame, Snowflake, FileText, Wallet } from "lucide-react"
import type { PublicToolContent } from "@/lib/marketing/public-tool-content"
const icons = [Coins, Layers, Flame, Snowflake, FileText, Wallet]
export function MarketingToolCard({tool,index=0}:{tool:PublicToolContent;index?:number}) {
  const Icon=icons[index%icons.length]
  return <Link href={"/"+tool.slug} className="group flex h-full flex-col rounded-xl border border-border bg-card p-5 hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
    <div className="flex items-center justify-between"><span className="grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary"><Icon size={21}/></span><ArrowUpRight size={18} className="text-muted-foreground group-hover:text-primary"/></div>
    <p className="mt-5 text-xs font-semibold tracking-wider text-primary">{tool.tag}</p>
    <h3 className="mt-2 text-lg font-semibold">{tool.title}</h3><p className="mt-2 text-sm leading-relaxed text-muted-foreground">{tool.desc}</p>
  </Link>
}
