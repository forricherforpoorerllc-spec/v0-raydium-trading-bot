/** Lightweight server-rendered procedural steps based on verified application forms. */
export function ToolQuickSteps({title,steps}:{title:string;steps:readonly string[]}) {
  return <section id="how-to-use" className="sl-panel overflow-hidden">
    <div className="border-b border-border bg-primary/5 px-5 py-4">
      <p className="text-xs font-bold uppercase tracking-[.13em] text-primary">Using the existing application</p>
      <h2 className="mt-1 text-xl font-semibold">How to use the {title}</h2>
    </div>
    <ol className="grid gap-0 divide-y divide-border">
      {steps.map((step,i)=><li key={i} className="flex gap-4 px-5 py-4">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-primary/20 bg-primary/10 text-xs font-semibold text-primary">{String(i+1).padStart(2,"0")}</span>
        <p className="self-center text-sm leading-6 text-muted-foreground">{step}</p>
      </li>)}
    </ol>
  </section>
}
