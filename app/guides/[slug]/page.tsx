import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { MarketingGuidePage } from "@/components/marketing/GuidePage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicGuide, publicGuides } from "@/lib/marketing/public-guides"

export const dynamicParams = false
export function generateStaticParams() {
  return publicGuides.map(guide => ({ slug: guide.slug }))
}
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const guide = getPublicGuide(slug)
  if (!guide) return { robots: { index: false, follow: false } }
  return createMarketingMetadata({
    path: "/guides/" + guide.slug,
    title: guide.seoTitle,
    description: guide.description,
  })
}
export default async function GuideRoute({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const guide = getPublicGuide(slug)
  if (!guide) notFound()
  return <MarketingGuidePage guide={guide}/>
}
