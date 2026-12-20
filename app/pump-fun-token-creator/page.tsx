import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("pump-fun-token-creator")
export const metadata = createMarketingMetadata({path:"/pump-fun-token-creator",title:seoTargets["pump-fun-token-creator"].seoTitle,description:seoTargets["pump-fun-token-creator"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
