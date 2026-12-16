import { Layers, Fingerprint, FileText, ShieldCheck } from "lucide-react"

/** Conceptual token anatomy, not a simulated app or live transaction. */
export function TokenStructure() {
  const nodes=[{icon:Fingerprint,title:"Mint",detail:"On-chain identifier"},{icon:FileText,title:"Metadata",detail:"Name, symbol & artwork"},{icon:Layers,title:"Supply",detail:"Units & decimals"},{icon:ShieldCheck,title:"Authorities",detail:"Recorded permissions"}]
  return <figure className="relative overflow-hidden rounded-2xl border border-primary/20 bg-[hsl(220_16%_7%)] p-5 sm:p-7">
    <div aria-hidden="true" className="absolute inset-0 sl-grid opacity-60"/>
    <div className="relative flex items-center justify-between gap-3"><div><p className="text-[10px] font-semibold tracking-[0.16em] text-primary">SOLANA TOKEN MODEL</p><p className="mt-1 text-lg font-semibold">Token structure</p></div><span className="rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground">CONCEPTUAL</span></div>
    <div className="relative mx-auto my-5 grid h-28 w-40 place-items-center sm:h-36">
      <svg aria-hidden="true" width="160" height="128" viewBox="0 0 160 128" fill="none" className="max-w-full">
        <path d="M80 8 146 42 80 76 14 42Z" fill="#103635" stroke="#00d9c7" strokeWidth="1.5"/>
        <path d="M14 57 80 91 146 57M14 72 80 106 146 72" stroke="#00d9c7" strokeOpacity=".48" strokeWidth="2" strokeLinejoin="round"/>
        <path d="m80 23 33 17-33 17-33-17Z" fill="#00d9c7" fillOpacity=".25" stroke="#00d9c7"/>
        <circle cx="80" cy="40" r="4" fill="#00d9c7"/><path d="M80 108v12M26 78v20m108-20v20" stroke="#00d9c7" strokeOpacity=".35" strokeDasharray="3 4"/>
      </svg>
    </div>
    <div className="relative grid grid-cols-2 gap-2.5">{nodes.map(({icon:Icon,title,detail})=><div key={title} className="rounded-xl border border-border bg-card/90 p-3"><Icon size={17} className="text-primary"/><p className="mt-2 text-sm font-semibold">{title}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{detail}</p></div>)}</div>
    <figcaption className="relative mt-4 border-t border-border pt-3 text-xs leading-5 text-muted-foreground">A conceptual overview of a token's defining properties, not live market data.</figcaption>
  </figure>
}
