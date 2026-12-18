import type { MetadataRoute } from "next"
import { marketingUrl } from "@/lib/marketing/site-config"

export default function robots(): MetadataRoute.Robots {
  return {
    // Public pages are crawlable; private application and API routes are excluded.
    rules: [{ userAgent:"*", allow:"/", disallow:["/api/","/dashboard","/dashboard/","/admin-console"] }],
    sitemap: marketingUrl("/sitemap.xml"),
  }
}
