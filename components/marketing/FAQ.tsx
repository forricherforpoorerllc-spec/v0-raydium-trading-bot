/** Native disclosure: visible server-rendered content, no client bundle or animation. */
export function MarketingFAQ({ items }: { items: readonly { question: string; answer: string }[] }) {
  return <section aria-label="Frequently asked questions" className="space-y-3">
    <h2 className="text-xl font-semibold">Frequently asked questions</h2>
    {items.map(item => <details key={item.question} className="rounded-lg border border-border bg-card p-4">
      <summary className="cursor-pointer font-medium">{item.question}</summary>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{item.answer}</p>
    </details>)}
  </section>
}
