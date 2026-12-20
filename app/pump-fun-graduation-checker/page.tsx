import {FreeToolPage} from "@/components/marketing/FreeToolPage"
import {TokenLookupClient} from "@/components/marketing/TokenLookupClient"
import {getPublicTool} from "@/lib/marketing/public-tool-content"
import {createMarketingMetadata} from "@/lib/marketing/metadata"
import {seoTargets} from "@/lib/marketing/seo-targets"
const slug="pump-fun-graduation-checker"
const tool=getPublicTool(slug)
export const metadata=createMarketingMetadata({path:"/"+slug,title:seoTargets[slug].seoTitle,description:seoTargets[slug].seoDescription})
export default function Page(){return <FreeToolPage slug={slug}><TokenLookupClient view="graduation"/></FreeToolPage>}
