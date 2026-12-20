import type { MetadataRoute } from "next"
import { marketingUrl } from "@/lib/marketing/site-config"
import { publicToolContent } from "@/lib/marketing/public-tool-content"
import { publicGuides } from "@/lib/marketing/public-guides"
import { supportingPages } from "@/lib/marketing/supporting-pages"

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ["/", "/tools", "/guides", "/pricing", "/terms", "/privacy", ...publicToolContent.map(tool=>"/"+tool.slug), ...publicGuides.map(guide=>"/guides/"+guide.slug), ...supportingPages.map(page=>"/"+page.slug)]
  return [...new Set(paths)].map(path=>({url:marketingUrl(path)}))
}
