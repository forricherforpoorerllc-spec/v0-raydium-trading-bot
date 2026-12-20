import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("pumpswap-pool-creator")
export const metadata = createMarketingMetadata({path:"/pumpswap-pool-creator",title:seoTargets["pumpswap-pool-creator"].seoTitle,description:seoTargets["pumpswap-pool-creator"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
