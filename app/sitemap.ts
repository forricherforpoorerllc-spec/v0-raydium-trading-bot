import type { MetadataRoute } from "next"

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://rayvolume.com"

  return [
    { url: base, lastModified: new Date(), changeFrequency: "weekly", priority: 1.0 },
    { url: `${base}/dashboard`, lastModified: new Date(), changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/dashboard/pumpfun`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/dashboard/create-token`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/dashboard/create-pool`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/dashboard/volume`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/dashboard/freeze`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/dashboard/settings`, lastModified: new Date(), changeFrequency: "monthly", priority: 0.4 },
  ]
}
