import type { MetadataRoute } from "next"

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://raydiumPump.com"

  // Only index the public landing page.
  // Dashboard routes are blocked by robots.txt (they require a session cookie)
  // so including them here would create a sitemap/robots contradiction.
  return [
    { url: base,               lastModified: new Date(), changeFrequency: "weekly", priority: 1.0 },
    { url: `${base}/terms`,  lastModified: new Date(), changeFrequency: "monthly", priority: 0.3 },
  ]
}
