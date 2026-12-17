import Link from "next/link"
import { ArrowUpRight, Coins, Layers, Flame, Snowflake, FileText, Wallet, Droplets, Rocket, BookOpen, KeyRound } from "lucide-react"
import type { PublicToolContent } from "@/lib/marketing/public-tool-content"
const iconBySlug={ "solana-token-creator":Coins,"token-2022-creator":Layers,"solana-token-burn":Flame,"solana-freeze-authority":Snowflake,"solana-token-metadata":FileText,"token-2022-transfer-fees":Wallet,"pump-fun-token-creator":Rocket,"raydium-launchlab":Rocket,"solana-liquidity-pool":Droplets,"raydium-pool-creator":Droplets,"pumpswap-pool-creator":Droplets,"solana-wallet-tools":Wallet,"wallet-recovery":KeyRound,"solana-volume-bot":BookOpen }
const summary:Record<string,string>={"solana-token-creator":"Create a token with your supply, logo and permissions.","token-2022-creator":"Set up Token-2022 metadata or transfer fees.","solana-token-burn":"Burn part or all of the tokens you control.","solana-freeze-authority":"Freeze or thaw accounts you are authorized to manage.","solana-token-metadata":"Update your token name, ticker or metadata link.","token-2022-transfer-fees":"Check and collect eligible withheld token fees."}
export function MarketingToolCard({tool,index=0}:{tool:PublicToolContent;index?:number}) {
  const Icon=iconBySlug[tool.slug as keyof typeof iconBySlug]??Layers
  return <Link href={"/"+tool.slug} className="sl-panel group relative flex h-full min-w-0 flex-col p-4 sm:p-5">
    <div className="flex items-center justify-between gap-2"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-primary/15 bg-primary/10 text-primary sm:h-11 sm:w-11"><Icon size={20}/></span><ArrowUpRight size={16} className="shrink-0 text-muted-foreground group-hover:text-primary"/></div>
    <p className="mt-4 text-[10px] font-semibold tracking-wider text-primary sm:text-[11px]">{tool.tag}</p>
    <h3 className="mt-1.5 text-base font-semibold leading-5 tracking-tight sm:text-xl sm:leading-7">{tool.title}</h3>
    <p className="mt-2 text-xs leading-5 text-muted-foreground sm:text-sm sm:leading-6">{summary[tool.slug]??tool.desc}</p>
    <span className="mt-5 hidden text-xs font-medium text-muted-foreground group-hover:text-primary sm:inline">Explore tool <span aria-hidden="true">↗</span></span>
  </Link>
}
