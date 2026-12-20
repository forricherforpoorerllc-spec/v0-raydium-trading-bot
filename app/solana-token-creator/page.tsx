import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("solana-token-creator")
export const metadata = createMarketingMetadata({path:"/solana-token-creator",title:seoTargets["solana-token-creator"].seoTitle,description:seoTargets["solana-token-creator"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
