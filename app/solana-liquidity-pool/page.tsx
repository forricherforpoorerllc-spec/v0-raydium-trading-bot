import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("solana-liquidity-pool")
export const metadata = createMarketingMetadata({path:"/solana-liquidity-pool",title:seoTargets["solana-liquidity-pool"].seoTitle,description:seoTargets["solana-liquidity-pool"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
