import { MarketingToolPage } from "@/components/marketing/ToolPage"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { seoTargets } from "@/lib/marketing/seo-targets"
const tool = getPublicTool("token-2022-transfer-fees")
export const metadata = createMarketingMetadata({path:"/token-2022-transfer-fees",title:seoTargets["token-2022-transfer-fees"].seoTitle,description:tool.desc})
export default function Page(){return <MarketingToolPage tool={tool}/>}
