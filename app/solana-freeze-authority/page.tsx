import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("solana-freeze-authority")
export const metadata = createMarketingMetadata({path:"/solana-freeze-authority",title:seoTargets["solana-freeze-authority"].seoTitle,description:seoTargets["solana-freeze-authority"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
