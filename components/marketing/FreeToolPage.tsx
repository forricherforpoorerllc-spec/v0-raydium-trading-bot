import Link from "next/link"
import { ArrowRight, CheckCircle2 } from "lucide-react"
import { MarketingShell } from "@/components/marketing/Shell"
import { MarketingBreadcrumbs } from "@/components/marketing/Breadcrumbs"
import { MarketingFAQ } from "@/components/marketing/FAQ"
import { MarketingToolCard } from "@/components/marketing/ToolCard"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { guidesForFreeTool } from "@/lib/marketing/free-tool-guide-links"
import { getPublicGuide } from "@/lib/marketing/public-guides"
import { marketingUrl } from "@/lib/marketing/site-config"

/** Static, crawlable editorial shell with the actual interactive free tool above the fold. */
export function FreeToolPage({slug,children}:{slug:string;children:React.ReactNode}){
  const tool=getPublicTool(slug)
  const guides=guidesForFreeTool(slug).map(guideSlug=>getPublicGuide(guideSlug)).filter(guide=>guide!==undefined)
  const applicationSchema={
    "@context":"https://schema.org",
    "@type":"WebApplication",
    "@id":marketingUrl("/"+slug)+"#application",
    name:tool.title,
    description:tool.desc,
    url:marketingUrl("/"+slug),
    applicationCategory:"UtilitiesApplication",
    operatingSystem:"Any",
    browserRequirements:"Requires JavaScript",
    isAccessibleForFree:true,
    offers:{"@type":"Offer",price:0,priceCurrency:"USD"},
  }
  const schema={"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:[
    {"@type":"ListItem",position:1,name:"Home",item:marketingUrl("/")},
    {"@type":"ListItem",position:2,name:"Tools",item:marketingUrl("/tools")},
    {"@type":"ListItem",position:3,name:tool.title,item:marketingUrl("/"+slug)},
  ]}
  return <MarketingShell>
    <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(schema).replace(/</g,"\\u003c")}}/>
    <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(applicationSchema).replace(/</g,"\\u003c")}}/>
    <section className="sl-hero border-b border-border">
      <div className="mx-auto max-w-5xl px-5 pb-7 pt-6 sm:px-8 sm:pb-10">
        <MarketingBreadcrumbs items={[{label:"Tools",href:"/tools"},{label:tool.title}]}/>
        <p className="sl-eyebrow mt-6">{tool.tag}</p>
        <h1 className="mt-2 max-w-4xl text-3xl font-bold tracking-tight sm:text-5xl">{tool.title}</h1>
        <p className="mt-3 max-w-3xl text-sm leading-7 text-muted-foreground sm:text-base">{tool.desc}</p>
      </div>
    </section>
    <div className="mx-auto max-w-5xl px-5 pb-12 pt-6 sm:px-8">
      <div id="use-free-tool" className="sl-panel min-w-0 p-4 sm:p-7">{children}</div>
      <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_280px]">
        <div className="space-y-8">
          {tool.sections.map(([heading,description],index)=><section id={"topic-"+(index+1)} key={heading}>
            <h2 className="text-xl font-semibold sm:text-2xl">{heading}</h2>
            <p className="mt-3 text-sm leading-7 text-muted-foreground sm:text-base">{description}</p>
          </section>)}
          <MarketingFAQ items={tool.faq.map(([question,answer])=>({question,answer}))}/>
        </div>
        <aside className="space-y-5">
          <section className="sl-panel p-5">
            <h2 className="font-semibold">Use your result</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Explore the existing creation and launch tools when you are ready to take the next step.</p>
            <div className="mt-4 space-y-3">{tool.related.slice(0,3).map(s=><Link key={s} href={"/"+s} className="flex items-center gap-2 text-sm text-primary hover:underline"><ArrowRight size={15}/>{getPublicTool(s).title}</Link>)}</div>
          </section>
          <section className="sl-panel p-5">
            <h2 className="flex items-center gap-2 font-semibold"><CheckCircle2 size={16} className="text-primary"/>Read-only by design</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">The free checkers do not require a wallet, private key, signing approval or token purchase.</p>
          </section>
        </aside>
      </div>
      {guides.length>0&&<section aria-label="Related guides" className="mt-10">
        <h2 className="text-xl font-semibold">Related guides</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">{guides.map(guide=><Link key={guide.slug} href={"/guides/"+guide.slug} className="sl-panel group p-4 hover:border-primary/50">
          <h3 className="flex items-center gap-2 font-semibold">{guide.title}<ArrowRight size={15} className="shrink-0 text-primary"/></h3>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">{guide.summary}</p>
        </Link>)}</div>
      </section>}
      {tool.refs.length>0&&<section className="mt-9 border-t border-border pt-5"><h2 className="text-sm font-semibold">Reference documentation</h2><div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">{tool.refs.map(([label,url])=><a key={url} href={url} target="_blank" rel="noopener noreferrer" className="text-sm text-primary hover:underline">{label} ↗</a>)}</div></section>}
      <section className="mt-10"><h2 className="text-xl font-semibold">Related tools</h2><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{tool.related.map((s,i)=><MarketingToolCard key={s} tool={getPublicTool(s)} index={i}/>)}</div></section>
    </div>
  </MarketingShell>
}
