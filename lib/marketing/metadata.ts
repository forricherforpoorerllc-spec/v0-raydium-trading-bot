import type { Metadata } from "next"
import { marketingSite, marketingUrl } from "./site-config"
import { MARKETING_SEARCH_RELEASE_READY } from "./publication"

/** Each future public route opts in to indexing only after verification. */
export function createMarketingMetadata(input: { path: string; title: string; description: string; published?: boolean }): Metadata {
  const canonical = marketingUrl(input.path)
  const title = `${input.title} | ${marketingSite.name}`
  const index = MARKETING_SEARCH_RELEASE_READY && input.published !== false
  return {
    title: { absolute: title },
    description: input.description,
    metadataBase: new URL(marketingSite.origin),
    alternates: { canonical },
    robots: { index, follow: index },
    openGraph: { title, description: input.description, siteName: marketingSite.name, url: canonical, type: "website", locale: marketingSite.locale },
    twitter: { card: "summary_large_image", title, description: input.description },
  }
}
