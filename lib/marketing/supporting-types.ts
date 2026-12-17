/** Public help pages are factual descriptions of the reviewed app, not legal or billing promises. */
export type SupportingPage = {
  slug: string
  title: string
  seoTitle: string
  description: string
  eyebrow: string
  intro: string
  links: readonly [label: string, href: string][]
  sections: readonly { heading: string; paragraphs: readonly string[]; links: readonly [label: string, href: string][] }[]
  /** Changelog and support must await verified public publication and a real contact route. */
  approvedForPublication?: boolean
}
