import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("wallet-recovery")
export const metadata = createMarketingMetadata({path:"/wallet-recovery",title:seoTargets["wallet-recovery"].seoTitle,description:seoTargets["wallet-recovery"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
