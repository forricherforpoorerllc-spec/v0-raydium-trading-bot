/** Editorial, bidirectional links by task; no search-volume claims. */
export const freeToolGuideLinks: Readonly<Record<string, readonly string[]>> = {
  "how-to-create-a-solana-token": [
    "solana-token-checker",
    "solana-token-metadata-checker",
    "solana-token-cost-calculator"
  ],
  "solana-token-creation-cost": [
    "solana-token-cost-calculator"
  ],
  "spl-vs-token-2022": [
    "solana-token-checker",
    "solana-token-metadata-checker"
  ],
  "how-to-create-a-solana-meme-coin": [
    "solana-token-cost-calculator",
    "pump-fun-graduation-checker"
  ],
  "pump-fun-vs-raydium-launchlab": [
    "pump-fun-graduation-checker",
    "solana-token-cost-calculator"
  ],
  "how-to-create-a-raydium-liquidity-pool": [
    "solana-token-checker",
    "solana-token-cost-calculator"
  ],
  "how-to-create-a-pumpswap-pool": [
    "pump-fun-graduation-checker",
    "solana-token-checker"
  ],
  "raydium-cpmm-vs-amm-v4": [
    "solana-token-checker"
  ],
  "solana-mint-vs-freeze-authority": [
    "solana-token-checker"
  ],
  "solana-trading-volume-explained": [
    "solana-token-checker"
  ]
}

export function freeToolsForGuide(guideSlug: string): readonly string[] {
  return freeToolGuideLinks[guideSlug] ?? []
}

export function guidesForFreeTool(toolSlug: string): string[] {
  return Object.entries(freeToolGuideLinks).filter(([, tools]) => tools.includes(toolSlug)).map(([guide]) => guide)
}
