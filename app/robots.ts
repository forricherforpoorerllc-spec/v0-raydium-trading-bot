import type { MetadataRoute } from "next"
import { marketingUrl } from "@/lib/marketing/site-config"
import { MARKETING_PUBLICATION_APPROVED } from "@/lib/marketing/publication"

export default function robots(): MetadataRoute.Robots {
  return {
    // Private tools cannot appear in public discovery, including the bare dashboard path.
    // Allow crawling of preview pages so page-level noindex can be observed.
    rules: [{ userAgent:"*", allow:"/", disallow:["/api/","/dashboard","/dashboard/","/admin-console"] }],
    ...(MARKETING_PUBLICATION_APPROVED ? { sitemap: marketingUrl("/sitemap.xml") } : {}),
  }
}
