import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("solana-wallet-tools")
export const metadata = createMarketingMetadata({path:"/solana-wallet-tools",title:seoTargets["solana-wallet-tools"].seoTitle,description:seoTargets["solana-wallet-tools"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
