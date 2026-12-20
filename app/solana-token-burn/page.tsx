import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("solana-token-burn")
export const metadata = createMarketingMetadata({path:"/solana-token-burn",title:seoTargets["solana-token-burn"].seoTitle,description:seoTargets["solana-token-burn"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
