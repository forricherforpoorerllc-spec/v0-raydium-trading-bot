import type { SupportingPage } from "./supporting-types"
import { coreSupportingPages } from "./supporting-core"
import { helpSupportingPages } from "./supporting-help"
import { publicGuides } from "./public-guides"
import { publicToolContent } from "./public-tool-content"

/** Static support and product documentation; does not assert unverified company or privacy promises. */
export const supportingPages: readonly SupportingPage[] = [...coreSupportingPages, ...helpSupportingPages]
const bySlug = new Map(supportingPages.map(page=>[page.slug,page]))
const paths = new Set([
  "/", "/tools", "/guides", "/pricing", "/terms",
  ...publicToolContent.map(x=>"/"+x.slug),
  ...publicGuides.map(x=>"/guides/"+x.slug),
  ...supportingPages.map(x=>"/"+x.slug),
])
if (supportingPages.length!==7 || bySlug.size!==supportingPages.length) throw new Error("Expected seven unique supporting pages")
for (const page of supportingPages) {
  if(page.description.length > 165 || page.sections.length < 4) throw new Error("Invalid editorial support page: "+page.slug)
  for(const [label,url] of [...page.links,...page.sections.flatMap(section=>section.links)]) {
    const path = url.split(/[?#]/)[0]
    if(!label.trim() || (!paths.has(path) && !path.startsWith("/dashboard/"))) {
      throw new Error("Unresolved internal support link from "+page.slug+": "+url)
    }
  }
}
export function getSupportingPage(slug:string): SupportingPage | undefined {
  return bySlug.get(slug)
}
/** Draft contact and release history may not enter the public sitemap without review. */
export const publiclySearchableSupportingPages = supportingPages.filter(page=>page.approvedForPublication!==false)
