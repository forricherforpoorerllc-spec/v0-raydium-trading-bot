import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { MarketingShell } from "./Shell"
import { MarketingBreadcrumbs } from "./Breadcrumbs"
import { MarketingFAQ } from "./FAQ"
import { MarketingToolCard } from "./ToolCard"
import { getPublicTool, type PublicToolContent } from "@/lib/marketing/public-tool-content"
export function MarketingToolPage({tool}:{tool:PublicToolContent}) {
  return <MarketingShell>
    <div className="mx-auto max-w-7xl px-4 pt-7 sm:px-6"><MarketingBreadcrumbs items={[{label:"Tools",href:"/tools"},{label:tool.title}]}/></div>
    <section className="border-b border-border"><div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 sm:py-16 lg:grid-cols-[1.25fr_0.75fr] lg:items-center">
      <div><p className="text-xs font-semibold tracking-widest text-primary">{tool.tag}</p><h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">{tool.title}</h1><p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">{tool.desc}</p><Link prefetch={false} href={tool.href} className="mt-6 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-3 font-semibold text-primary-foreground">{tool.action}<ArrowRight size={17}/></Link></div>
      <aside className="rounded-xl border border-border bg-card p-6"><h2 className="text-lg font-semibold">Before using this tool</h2><ul className="mt-4 list-disc space-y-3 pl-5 text-sm leading-relaxed text-muted-foreground"><li>Verify the token mint, program and account ownership.</li><li>Review permissions, transaction costs and irreversible effects.</li><li>Check the confirmed on-chain result before retrying.</li></ul></aside>
    </div></section>
    <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[minmax(0,1fr)_260px]">
      <article className="space-y-9">{tool.sections.map(([heading,body],i)=><section key={heading} id={"topic-"+(i+1)}><h2 className="text-2xl font-semibold tracking-tight">{heading}</h2><p className="mt-3 max-w-3xl text-base leading-8 text-muted-foreground">{body}</p></section>)}<MarketingFAQ items={tool.faq.map(([question,answer])=>({question,answer}))}/><section><h2 className="text-xl font-semibold">Protocol references</h2><ul className="mt-3 space-y-2">{tool.refs.map(([label,url])=><li key={url}><a className="text-primary underline underline-offset-4" href={url}>{label}</a></li>)}</ul></section></article>
      <aside className="h-fit rounded-xl border border-border bg-card p-5 lg:sticky lg:top-24"><h2 className="font-semibold">On this page</h2><nav aria-label="On this page" className="mt-3 space-y-3 text-sm text-muted-foreground">{tool.sections.map(([heading],i)=><a key={heading} href={"#topic-"+(i+1)} className="block hover:text-primary">{heading}</a>)}</nav></aside>
    </div><section className="mx-auto max-w-7xl px-4 pb-12 sm:px-6"><h2 className="mb-5 text-2xl font-semibold">Related tools</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{tool.related.map((slug,i)=><MarketingToolCard key={slug} tool={getPublicTool(slug)} index={i}/>)}</div></section>
  </MarketingShell>
}
