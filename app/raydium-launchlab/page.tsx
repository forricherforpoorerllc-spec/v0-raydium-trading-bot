import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("raydium-launchlab")
export const metadata = createMarketingMetadata({path:"/raydium-launchlab",title:seoTargets["raydium-launchlab"].seoTitle,description:seoTargets["raydium-launchlab"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
