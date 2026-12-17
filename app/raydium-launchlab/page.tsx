import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
const tool = getPublicTool("raydium-launchlab")
export const metadata = createMarketingMetadata({path:"/raydium-launchlab",title:tool.title,description:tool.desc})
export default function Page(){return <MarketingToolPage tool={tool}/>}
