import type { Metadata } from "next"
import { marketingSite, marketingUrl } from "./site-config"

/** Each future public route opts in to indexing only after verification. */
export function createMarketingMetadata(input: { path: string; title: string; description: string }): Metadata {
  const canonical = marketingUrl(input.path)
  const title = `${input.title} | ${marketingSite.name}`
  return {
    title: { absolute: title },
    description: input.description,
    metadataBase: new URL(marketingSite.origin),
    alternates: { canonical },
    openGraph: { title, description: input.description, siteName: marketingSite.name, url: canonical, type: "website", locale: marketingSite.locale },
    twitter: { card: "summary_large_image", title, description: input.description },
  }
}
