import type { MetadataRoute } from "next"

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/terms"],
        disallow: ["/api/", "/dashboard/"],
      },
    ],
    sitemap: "https://raydiumPump.com/sitemap.xml",
  }
}
