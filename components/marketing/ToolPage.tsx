import Link from "next/link"
import { ArrowRight, CheckCircle2, ChevronRight, Info } from "lucide-react"
import { MarketingShell } from "./Shell"
import { MarketingBreadcrumbs } from "./Breadcrumbs"
import { MarketingFAQ } from "./FAQ"
import { MarketingToolCard } from "./ToolCard"
import { ProductScreenshot, hasProductScreenshot } from "./ProductScreenshot"
import { marketingUrl } from "@/lib/marketing/site-config"
import { ToolQuickSteps } from "./ToolQuickSteps"
import { getPublicTool, type PublicToolContent } from "@/lib/marketing/public-tool-content"
import { publicGuides } from "@/lib/marketing/public-guides"
export function MarketingToolPage({tool}:{tool:PublicToolContent}) {
  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {"@type":"ListItem",position:1,name:"Home",item:marketingUrl("/")},
      {"@type":"ListItem",position:2,name:"Tools",item:marketingUrl("/tools")},
      {"@type":"ListItem",position:3,name:tool.title,item:marketingUrl("/"+tool.slug)},
    ],
  }
  const guideLinks = publicGuides.filter(guide=>guide.relatedTools.includes(tool.slug)).slice(0,2)
  return <MarketingShell>
    <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(breadcrumbSchema).replace(/</g, "\\u003c")}} />
    <section className="sl-hero relative overflow-hidden border-b border-border">
      <div aria-hidden="true" className="sl-grid absolute inset-0"/>
      <div className="relative mx-auto max-w-7xl px-5 pt-6 sm:px-8"><MarketingBreadcrumbs items={[{label:"Tools",href:"/tools"},{label:tool.crumbLabel || tool.title}]}/></div>
      <div className="relative mx-auto grid max-w-7xl gap-5 px-5 pb-8 pt-8 sm:px-8 sm:pb-12 lg:grid-cols-[1.3fr_0.7fr] lg:items-center lg:gap-12">
        <div><p className="sl-eyebrow">{tool.tag}</p><h1 className="mt-3 text-[clamp(2.3rem,4.3vw,3.7rem)] font-bold leading-[1.1] tracking-[-0.045em]">{tool.title}</h1><p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground sm:text-lg">{tool.desc}</p><div className="mt-5 flex flex-wrap gap-3">{tool.href && tool.action ? <Link prefetch={false} href={tool.href} className="sl-primary">{tool.action}<ArrowRight size={16}/></Link> : null}<a href={tool.steps ? "#how-to-use" : "#topic-1"} className="sl-secondary">{tool.steps ? "How it works" : "Explore the guide"}</a></div></div>
        {hasProductScreenshot(tool.slug) ? <ProductScreenshot slug={tool.slug}/> : <aside className="sl-panel hidden p-4 sm:p-6 lg:block"><div className="flex items-center gap-2"><Info size={18} className="text-primary"/><h2 className="text-sm font-semibold sm:text-base">{tool.guideTitle || "At a glance"}</h2></div><p className="mt-2 text-sm leading-6 text-muted-foreground">{tool.guideLead || "Understand the key steps, costs, and permissions before you begin."}</p><ul className="mt-3 space-y-2.5 text-sm leading-6">{tool.sections.slice(0,3).map(([heading],index)=><li key={heading}><a href={"#topic-"+(index+1)} className="flex items-start gap-2 text-foreground hover:text-primary"><CheckCircle2 size={15} className="mt-1 shrink-0 text-primary"/><span>{heading}</span></a></li>)}</ul></aside>}
      </div>
    </section>
    <div className="mx-auto grid max-w-7xl gap-7 px-5 py-8 sm:px-8 sm:py-12 lg:grid-cols-[250px_minmax(0,1fr)] lg:gap-14">
      <aside className="hidden lg:sticky lg:top-24 lg:block lg:h-fit"><details open className="sl-panel p-4 sm:p-5"><summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold">On this page <ChevronRight size={16} className="text-primary"/></summary><nav aria-label="On this page" className="mt-3 grid gap-1 text-sm text-muted-foreground">{tool.steps && <a href="#how-to-use" className="rounded-md px-2 py-2 font-medium text-primary hover:bg-primary/5">How to use this tool</a>}{tool.sections.map(([heading],i)=><a key={heading} href={"#topic-"+(i+1)} className="rounded-md px-2 py-2 hover:bg-primary/5 hover:text-primary"><span className="mr-2 font-mono text-[11px] text-primary">{String(i+1).padStart(2,"0")}</span>{heading}</a>)}</nav></details></aside>
      <article className="min-w-0 max-w-3xl space-y-8 sm:space-y-10">{tool.steps && <ToolQuickSteps steps={tool.steps}/>}{tool.sections.map(([heading,body],i)=><section key={heading} id={"topic-"+(i+1)} className="border-b border-border pb-7 sm:pb-9"><div className="flex items-start gap-3"><span aria-hidden="true" className="mt-0.5 rounded-md border border-primary/15 bg-primary/5 px-2 py-1 text-xs font-mono text-primary">{String(i+1).padStart(2,"0")}</span><h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{heading}</h2></div><p className="mt-3 text-base leading-7 text-muted-foreground sm:leading-8">{body}</p></section>)}{tool.ctaTitle && tool.ctaText && tool.href && tool.action ? <section className="sl-panel flex flex-col gap-4 border-primary/20 bg-primary/5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"><div className="max-w-lg"><h2 className="text-xl font-semibold">{tool.ctaTitle}</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{tool.ctaText}</p></div><Link prefetch={false} href={tool.href} className="sl-primary w-fit shrink-0">{tool.action}<ArrowRight size={16}/></Link></section> : null}<MarketingFAQ items={tool.faq.map(([question,answer])=>({question,answer}))}/><section className="sl-panel p-5 sm:p-6"><h2 className="text-lg font-semibold">Helpful guides</h2><div className="mt-3 grid gap-3">{guideLinks.map(guide=><Link key={guide.slug} href={"/guides/"+guide.slug} className="flex items-center justify-between gap-3 rounded-lg border border-border px-4 py-3 text-sm font-medium hover:text-primary"><span>{guide.title}</span><ArrowRight size={16} className="shrink-0 text-primary"/></Link>)}</div></section><section className="sl-panel p-5"><h2 className="text-lg font-semibold">Protocol references</h2><ul className="mt-3 space-y-3">{tool.refs.map(([label,url])=><li key={url}><a className="break-words text-sm text-primary underline underline-offset-4" href={url}>{label}</a></li>)}</ul></section></article>
    </div>
    <section className="sl-band"><div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-12"><p className="sl-eyebrow">CONTINUE READING</p><h2 className="mb-5 mt-2 text-2xl font-semibold">Related tools</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{tool.related.map((slug,i)=><MarketingToolCard key={slug} tool={getPublicTool(slug)} index={i}/>)}</div></div></section>
  </MarketingShell>
}
