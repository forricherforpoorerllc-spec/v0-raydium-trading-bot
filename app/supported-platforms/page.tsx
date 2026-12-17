import { MarketingSupportingPage } from "@/components/marketing/SupportingPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getSupportingPage } from "@/lib/marketing/supporting-pages"

const page = getSupportingPage("supported-platforms")
if (!page) throw new Error("Missing supported-platforms supporting content")
export const metadata = createMarketingMetadata({
  path: "/supported-platforms",
  title: page.seoTitle,
  description: page.description,
  published: page.approvedForPublication !== false,
})
export default function Page(){return <MarketingSupportingPage page={page!}/>}
