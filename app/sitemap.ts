import type { MetadataRoute } from "next"
import { marketingUrl } from "@/lib/marketing/site-config"
import { publicToolContent } from "@/lib/marketing/public-tool-content"
import { publicGuides } from "@/lib/marketing/public-guides"
import { MARKETING_PUBLICATION_APPROVED } from "@/lib/marketing/publication"
import { publiclySearchableSupportingPages } from "@/lib/marketing/supporting-pages"

export default function sitemap(): MetadataRoute.Sitemap {
  // Do not advertise the legacy hostname or any noindexed development URLs.
  // Review domain ownership, accurate content and all pages before enabling this flag.
  if (!MARKETING_PUBLICATION_APPROVED) return []
  const paths = ["/", "/tools", "/guides", "/pricing", "/terms", ...publicToolContent.map(tool=>"/"+tool.slug), ...publicGuides.map(guide=>"/guides/"+guide.slug), ...publiclySearchableSupportingPages.map(page=>"/"+page.slug)]
  return [...new Set(paths)].map(path=>({url:marketingUrl(path)}))
}
