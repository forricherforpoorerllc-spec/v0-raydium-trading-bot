import type { PublicGuide } from "./guide-types"
import { creationGuides } from "./guides-creation"
import { launchGuides } from "./guides-launch"
import { managementGuides } from "./guides-management"

/** Twelve hand-edited guides, with unique informational intents. */
export const publicGuides: readonly PublicGuide[] = [
  ...creationGuides,
  ...launchGuides,
  ...managementGuides,
]

const bySlug = new Map(publicGuides.map(guide => [guide.slug, guide]))
const validTools = new Set([
  "solana-token-creator", "token-2022-creator", "solana-token-burn",
  "solana-freeze-authority", "solana-token-metadata", "token-2022-transfer-fees",
  "pump-fun-token-creator", "raydium-launchlab", "solana-liquidity-pool",
  "raydium-pool-creator", "pumpswap-pool-creator",
  "solana-wallet-tools", "wallet-recovery", "solana-volume-bot",
])

if (publicGuides.length !== 12 || bySlug.size !== publicGuides.length) {
  throw new Error("SEO guide registry must contain twelve unique slugs")
}
for (const guide of publicGuides) {
  if (guide.sections.length < 6 || guide.faq.length < 3 || guide.description.length > 165) {
    throw new Error("Guide needs substantive, unique editorial content: " + guide.slug)
  }
  if (guide.relatedTools.some(slug => !validTools.has(slug)) ||
      guide.relatedGuides.some(slug => !bySlug.has(slug) || slug === guide.slug)) {
    throw new Error("Guide has a missing or self-referential related link: " + guide.slug)
  }
}
export function getPublicGuide(slug: string): PublicGuide | undefined {
  return bySlug.get(slug)
}
export const publicGuideCategories = ["Create", "Launch", "Manage"] as const
