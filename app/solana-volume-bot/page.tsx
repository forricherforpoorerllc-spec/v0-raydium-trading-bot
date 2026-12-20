import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("solana-volume-bot")
export const metadata = createMarketingMetadata({path:"/solana-volume-bot",title:seoTargets["solana-volume-bot"].seoTitle,description:seoTargets["solana-volume-bot"].seoDescription})
export default function Page(){return <MarketingToolPage tool={tool}/>}
