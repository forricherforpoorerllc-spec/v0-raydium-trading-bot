import Link from "next/link"
import { ArrowRight, BookOpen, ChevronRight } from "lucide-react"
import { MarketingShell } from "./Shell"
import { MarketingBreadcrumbs } from "./Breadcrumbs"
import type { SupportingPage } from "@/lib/marketing/supporting-types"
import { marketingSite, marketingUrl } from "@/lib/marketing/site-config"

function PageSchema({page}:{page:SupportingPage}) {
  const url=marketingUrl("/"+page.slug)
  const breadcrumbs={
    "@context":"https://schema.org", "@type":"BreadcrumbList",
    itemListElement:[
      {"@type":"ListItem",position:1,name:"Home",item:marketingUrl("/")},
      {"@type":"ListItem",position:2,name:page.title,item:url}
    ]
  }
  const webpage={
    "@context":"https://schema.org", "@type":"WebPage",
    name:page.title, description:page.description, url,
    inLanguage:"en", isPartOf:{"@type":"WebSite",name:marketingSite.name,url:marketingSite.origin}
  }
  return <>{[breadcrumbs,webpage].map((data,i)=><script key={i} type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(data).replace(/</g,"\\u003c")}}/>)}</>
}

export function MarketingSupportingPage({page}:{page:SupportingPage}) {
  return <MarketingShell>
    <PageSchema page={page}/>
    <header className="sl-hero border-b border-border">
      <div className="mx-auto max-w-7xl px-5 pb-8 pt-5 sm:px-8 sm:pb-12">
        <MarketingBreadcrumbs items={[{label:page.title}]}/>
        <p className="sl-eyebrow mt-6">{page.eyebrow}</p>
        <h1 className="mt-3 max-w-4xl text-3xl font-bold leading-tight tracking-tight sm:text-5xl">{page.title}</h1>
        <p className="mt-4 max-w-3xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">{page.intro}</p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Link href={page.links[0][1]} className="sl-primary">{page.links[0][0]}<ArrowRight size={16}/></Link>
          <Link href={page.links[1][1]} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">{page.links[1][0]}<ChevronRight size={15}/></Link>
        </div>
      </div>
    </header>
    <div className="mx-auto grid max-w-7xl gap-8 px-5 py-9 sm:px-8 sm:py-12 lg:grid-cols-[minmax(0,1fr)_265px] lg:gap-12">
      <article className="min-w-0 max-w-3xl space-y-8">
        {page.sections.map((section,i)=><section id={"topic-"+(i+1)} key={section.heading} className="scroll-mt-24 border-b border-border pb-8 last:border-b-0">
          <h2 className="text-xl font-semibold leading-7 tracking-tight sm:text-2xl">{section.heading}</h2>
          {section.paragraphs.map(text=><p key={text} className="mt-4 text-base leading-8 text-muted-foreground">{text}</p>)}
          {page.slug==="support"&&section.heading==="How to contact support"&&<a className="mt-4 inline-flex min-h-11 items-center text-primary underline" href="mailto:underdoglocalinc@gmail.com">Email underdoglocalinc@gmail.com</a>}
          <div className="mt-4 flex flex-wrap gap-2">{section.links.map(([label,href])=><Link key={href} href={href} className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-2 text-sm text-primary hover:border-primary/50">{label}<ArrowRight size={14}/></Link>)}</div>
        </section>)}
        <section className="sl-panel p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Explore more</h2>
          <div className="mt-3 flex flex-wrap gap-2">{page.links.map(([label,href])=><Link key={href} href={href} className="sl-secondary text-sm">{label}<ArrowRight size={15}/></Link>)}</div>
        </section>
      </article>
      <aside className="hidden lg:block">
        <div className="sticky top-24 space-y-5">
          <nav aria-label="On this page" className="sl-panel p-4">
            <h2 className="font-semibold">On this page</h2>
            <ol className="mt-3 space-y-1">{page.sections.map((section,i)=><li key={section.heading}><a href={"#topic-"+(i+1)} className="block rounded-md px-2 py-2 text-sm leading-5 text-muted-foreground hover:bg-primary/5 hover:text-primary">{section.heading}</a></li>)}</ol>
          </nav>
          <Link href="/guides" className="sl-panel flex items-center gap-3 p-4 text-sm font-semibold hover:text-primary"><BookOpen size={19} className="shrink-0 text-primary"/>All guides<ArrowRight size={16} className="ml-auto"/></Link>
        </div>
      </aside>
    </div>
  </MarketingShell>
}
