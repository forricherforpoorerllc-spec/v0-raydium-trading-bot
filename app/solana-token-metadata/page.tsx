import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("solana-token-metadata")
export const metadata = createMarketingMetadata({path:"/solana-token-metadata",title:seoTargets["solana-token-metadata"].seoTitle,description:seoTargets["solana-token-metadata"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
