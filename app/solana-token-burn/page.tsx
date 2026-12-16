import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
const tool = getPublicTool("solana-token-burn")
export const metadata = createMarketingMetadata({path:"/solana-token-burn",title:tool.title,description:tool.desc})
export default function Page(){return <MarketingToolPage tool={tool}/>}
