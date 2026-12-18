import { publicToolContent } from "./public-tool-content"

/** Categorize by stable slug, never a marketing label that editors may rewrite. */
export const publicCategories = [
  {
    id: "free",
    title: "Free Solana checkers & calculators",
    description: "Check token mints, DEX liquidity, Pump.fun graduation, metadata and launch costs before choosing a paid tool.",
    slugs: ["solana-token-checker", "pump-fun-graduation-checker", "solana-token-metadata-checker", "solana-token-cost-calculator"],
  },
  {
    id: "create",
    title: "Create tokens",
    description: "Create an SPL token or choose Token-2022 features such as on-mint metadata and transfer fees.",
    slugs: ["solana-token-creator", "token-2022-creator"],
  },
  {
    id: "launch",
    title: "Launch tokens and create pools",
    description: "Launch on Pump.fun or Raydium LaunchLab, or add liquidity to a token you already own.",
    slugs: ["pump-fun-token-creator", "raydium-launchlab", "raydium-pool-creator", "pumpswap-pool-creator", "solana-liquidity-pool"],
  },
  {
    id: "manage",
    title: "Manage your token",
    description: "Burn tokens, freeze or thaw accounts, edit Token-2022 metadata and collect eligible transfer fees.",
    slugs: ["solana-token-burn", "solana-freeze-authority", "solana-token-metadata", "token-2022-transfer-fees"],
  },
  {
    id: "learn",
    title: "Wallets, recovery and volume",
    description: "Manage session wallets, recover eligible funds and understand the metrics behind trading activity.",
    slugs: ["solana-wallet-tools", "wallet-recovery", "solana-volume-bot"],
  },
] as const

export function categoryTools(category: typeof publicCategories[number]) {
  const bySlug = new Map(publicToolContent.map(tool => [tool.slug, tool]))
  return category.slugs.map(slug => {
    const tool = bySlug.get(slug)
    if (!tool) throw new Error("Missing marketing page for category slug: " + slug)
    return tool
  })
}
