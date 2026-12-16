import { Plus } from "lucide-react"
/** Native disclosure, accessible without client JavaScript. */
export function MarketingFAQ({ items }: { items: readonly { question: string; answer: string }[] }) {
  return <section aria-label="Frequently asked questions">
    <h2 className="mb-5 text-2xl font-semibold tracking-tight">Frequently asked questions</h2>
    <div className="sl-panel overflow-hidden">{items.map(item => <details key={item.question} className="group border-b border-border last:border-b-0 px-4 sm:px-5">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 text-sm font-medium sm:text-base">{item.question}<Plus size={17} className="shrink-0 text-primary transition-transform group-open:rotate-45"/></summary>
      <p className="pb-5 text-sm leading-7 text-muted-foreground">{item.answer}</p>
    </details>)}</div>
  </section>
}
