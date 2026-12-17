import Link from "next/link"
import { ArrowUpRight, Coins, Layers, Flame, Snowflake, FileText, Wallet, Droplets, Rocket, BookOpen, KeyRound, Search, Activity, Image, Calculator } from "lucide-react"
import type { PublicToolContent } from "@/lib/marketing/public-tool-content"
const iconBySlug={ "solana-token-creator":Coins,"token-2022-creator":Layers,"solana-token-burn":Flame,"solana-freeze-authority":Snowflake,"solana-token-metadata":FileText,"token-2022-transfer-fees":Wallet,"pump-fun-token-creator":Rocket,"raydium-launchlab":Rocket,"solana-liquidity-pool":Droplets,"raydium-pool-creator":Droplets,"pumpswap-pool-creator":Droplets,"solana-wallet-tools":Wallet,"wallet-recovery":KeyRound,"solana-volume-bot":BookOpen,"solana-token-checker":Search,"pump-fun-graduation-checker":Activity,"solana-token-metadata-checker":Image,"solana-token-cost-calculator":Calculator }
const summary: Record<string,string> = {
  "solana-token-creator": "Set supply, artwork and authorities.",
  "token-2022-creator": "Choose metadata and transfer-fee options.",
  "pump-fun-token-creator": "Create a token on Pump.fun’s bonding curve.",
  "raydium-launchlab": "Launch on Raydium with an optional first buy.",
  "raydium-pool-creator": "Seed a Raydium pool with SOL and tokens.",
  "pumpswap-pool-creator": "Add liquidity for a compatible SPL token.",
  "solana-liquidity-pool": "Compare pool types and starting liquidity.",
  "solana-token-burn": "Burn part or all of your token balance.",
  "solana-freeze-authority": "Freeze or thaw eligible token accounts.",
  "solana-token-metadata": "Update Token-2022 name, ticker or URI.",
  "token-2022-transfer-fees": "Collect eligible withheld token fees.",
  "solana-wallet-tools": "Check SOL and token balances by session.",
  "wallet-recovery": "Restore sessions and recover eligible SOL.",
  "solana-volume-bot": "Understand trades, wallets and volume.",
  "solana-token-checker": "Check mint authorities and indexed liquidity.",
  "pump-fun-graduation-checker": "Verify curve completion and PumpSwap migration.",
  "solana-token-metadata-checker": "Inspect token metadata, URIs and logo health.",
  "solana-token-cost-calculator": "Estimate launch and liquidity budgets in SOL.",
}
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
