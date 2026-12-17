import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
const tool = getPublicTool("pumpswap-pool-creator")
export const metadata = createMarketingMetadata({path:"/pumpswap-pool-creator",title:tool.title,description:tool.desc})
export default function Page(){return <MarketingToolPage tool={tool}/>}
