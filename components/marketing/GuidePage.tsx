import Link from "next/link"
import { ArrowRight, BookOpen, CheckCircle2, ChevronRight } from "lucide-react"
import type { PublicGuide } from "@/lib/marketing/guide-types"
import { getPublicGuide } from "@/lib/marketing/public-guides"
import { freeToolsForGuide } from "@/lib/marketing/free-tool-guide-links"
import { getPublicTool } from "@/lib/marketing/public-tool-content"
import { marketingSite, marketingUrl } from "@/lib/marketing/site-config"
import { MarketingShell } from "./Shell"
import { MarketingBreadcrumbs } from "./Breadcrumbs"
import { MarketingFAQ } from "./FAQ"

function SafeSchema({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{
    __html: JSON.stringify(data).replace(/</g, "\\u003c"),
  }}/>
}

function GuideCard({ slug }: { slug: string }) {
  const guide = getPublicGuide(slug)
  if (!guide) return null
  return <Link href={"/guides/" + guide.slug} className="sl-panel group flex h-full flex-col p-4 sm:p-5">
    <p className="text-[11px] font-bold uppercase tracking-wider text-primary">{guide.category} guide</p>
    <h3 className="mt-2 text-base font-semibold leading-6 sm:text-lg">{guide.title}</h3>
    <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{guide.summary}</p>
    <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">Read guide <ArrowRight size={15}/></span>
  </Link>
}

export function MarketingGuidePage({ guide }: { guide: PublicGuide }) {
  const freeTools = freeToolsForGuide(guide.slug).map(getPublicTool)
  const canonical = marketingUrl("/guides/" + guide.slug)
  const breadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: marketingUrl("/") },
      { "@type": "ListItem", position: 2, name: "Guides", item: marketingUrl("/guides") },
      { "@type": "ListItem", position: 3, name: guide.title, item: canonical },
    ],
  }
  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    mainEntityOfPage: canonical,
    inLanguage: "en",
    author: { "@type": "Organization", name: marketingSite.name },
    publisher: { "@type": "Organization", name: marketingSite.name, url: marketingSite.origin },
    isAccessibleForFree: true,
  }

  return <MarketingShell>
    <SafeSchema data={breadcrumbs}/><SafeSchema data={article}/>
    <header className="sl-hero border-b border-border">
      <div className="mx-auto max-w-7xl px-5 pb-8 pt-6 sm:px-8 sm:pb-12">
        <MarketingBreadcrumbs items={[{ label:"Guides",href:"/guides" },{ label:guide.category + " guide" }]}/>
        <p className="sl-eyebrow mt-7">{guide.category.toUpperCase()} · PRACTICAL GUIDE</p>
        <h1 className="mt-3 max-w-4xl text-3xl font-bold leading-tight tracking-tight sm:text-5xl">{guide.title}</h1>
        <p className="mt-4 max-w-3xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">{guide.intro}</p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {guide.action && <Link prefetch={false} href={guide.action.href} className="sl-primary">{guide.action.label}<ArrowRight size={16}/></Link>}
          <span className="hidden sm:inline-flex"><a href="#guide-start" className="sl-secondary">Read the guide <ChevronRight size={16}/></a></span>
        </div>
      </div>
    </header>
    <div className="mx-auto grid max-w-7xl gap-8 px-5 py-9 sm:px-8 sm:py-12 lg:grid-cols-[minmax(0,1fr)_265px] lg:gap-14">
      <article className="min-w-0 max-w-3xl">
        <section aria-label="Key points" className="sl-panel p-5 sm:p-6">
          <h2 className="text-lg font-semibold">What to know first</h2>
          <ul className="mt-4 space-y-3">{guide.takeaways.map(item=><li key={item} className="flex gap-3 text-sm leading-6 text-muted-foreground"><CheckCircle2 size={17} className="mt-1 shrink-0 text-primary"/><span>{item}</span></li>)}</ul>
        </section>
        {freeTools.length > 0 && <section aria-label="Try a free tool" className="sl-panel mt-6 p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Try a free tool</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {freeTools.map(tool => <Link key={tool.slug} href={"/" + tool.slug} className="group rounded-lg border border-border p-3 hover:border-primary/50">
              <span className="flex items-center gap-2 text-sm font-semibold text-primary">{tool.title}<ArrowRight size={15} className="shrink-0"/></span>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{tool.desc}</p>
            </Link>)}
          </div>
        </section>}
        <div id="guide-start" className="mt-9 space-y-9">
          {guide.sections.map((section,i)=><section id={"step-"+(i+1)} key={section.heading} className="scroll-mt-24 border-b border-border pb-8 last:border-b-0">
            <div className="flex items-start gap-3"><span aria-hidden="true" className="mt-1 rounded-md border border-primary/20 bg-primary/5 px-2 py-1 text-xs font-mono text-primary">{String(i+1).padStart(2,"0")}</span>
            <h2 className="text-xl font-semibold leading-7 tracking-tight sm:text-2xl">{section.heading}</h2></div>
            {section.paragraphs.map(paragraph=><p key={paragraph} className="mt-4 text-base leading-8 text-muted-foreground">{paragraph}</p>)}
          </section>)}
        </div>
        {guide.action && <section className="sl-panel mt-8 p-5 sm:p-6">
          <h2 className="text-xl font-semibold">Your next step</h2>
          <p className="mt-2 text-sm leading-7 text-muted-foreground">{guide.action.description}</p>
          <Link prefetch={false} href={guide.action.href} className="sl-primary mt-4 w-fit">{guide.action.label}<ArrowRight size={16}/></Link>
        </section>}
        <div className="mt-10"><MarketingFAQ items={guide.faq}/></div>
        <section className="sl-panel mt-9 p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Official documentation</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Check the underlying protocol rules and current fees before signing a transaction.</p>
          <ul className="mt-4 space-y-3">{guide.refs.map(ref=><li key={ref.url}><a href={ref.url} target="_blank" rel="noopener noreferrer" className="break-words text-sm text-primary underline underline-offset-4">{ref.label}</a></li>)}</ul>
        </section>
      </article>
      <aside className="hidden lg:block">
        <div className="sticky top-24 space-y-5">
          <nav aria-label="In this guide" className="sl-panel p-4">
            <h2 className="font-semibold">In this guide</h2>
            <ol className="mt-3 space-y-1">{guide.sections.map((section,i)=><li key={section.heading}><a href={"#step-"+(i+1)} className="block rounded-md px-2 py-2 text-sm leading-5 text-muted-foreground hover:bg-primary/5 hover:text-primary">{section.heading}</a></li>)}</ol>
          </nav>
          <Link href="/guides" className="sl-panel flex items-center gap-3 p-4 text-sm font-semibold hover:text-primary"><BookOpen size={19} className="shrink-0 text-primary"/>All guides <ArrowRight size={16} className="ml-auto"/></Link>
        </div>
      </aside>
    </div>
    <section className="sl-band">
      <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8">
        <p className="sl-eyebrow">KEEP EXPLORING</p>
        <h2 className="mt-2 text-2xl font-semibold">Related guides</h2>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{guide.relatedGuides.map(slug=><GuideCard key={slug} slug={slug}/>)}</div>
        <h2 className="mt-9 text-xl font-semibold">Tools mentioned in this guide</h2>
        <div className="mt-4 flex flex-wrap gap-2">{guide.relatedTools.map(slug=>{
          const tool=getPublicTool(slug)
          return <Link key={slug} href={"/"+slug} className="sl-secondary text-sm">{tool.title}<ArrowRight size={14}/></Link>
        })}</div>
      </div>
    </section>
  </MarketingShell>
}
