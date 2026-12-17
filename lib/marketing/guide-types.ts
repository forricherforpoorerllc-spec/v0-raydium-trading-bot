/** Editorial model for static, intent-specific Solana guides.
 * Never infer production billing or application support from a public guide. */
export type GuideSection = { heading: string; paragraphs: readonly string[] }
export type GuideFAQ = { question: string; answer: string }
export type GuideReference = { label: string; url: string }

export type PublicGuide = {
  slug: string
  title: string
  seoTitle: string
  description: string
  category: "Create" | "Launch" | "Manage"
  summary: string
  intro: string
  takeaways: readonly string[]
  sections: readonly GuideSection[]
  faq: readonly GuideFAQ[]
  refs: readonly GuideReference[]
  relatedTools: readonly string[]
  relatedGuides: readonly string[]
  action?: { label: string; href: string; description: string }
}

export function section(heading: string, ...paragraphs: string[]): GuideSection {
  if (!heading || paragraphs.length < 2 || paragraphs.some(value => value.trim().length < 90)) {
    throw new Error("Guide sections require a useful heading and two substantive paragraphs: " + heading)
  }
  return { heading, paragraphs }
}
