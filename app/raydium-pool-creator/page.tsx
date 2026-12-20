import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("raydium-pool-creator")
export const metadata = createMarketingMetadata({path:"/raydium-pool-creator",title:seoTargets["raydium-pool-creator"].seoTitle,description:seoTargets["raydium-pool-creator"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
