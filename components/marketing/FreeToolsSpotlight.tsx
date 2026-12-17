import Link from "next/link"
import { ArrowRight, ArrowUpRight, Search, Activity, Image as ImageIcon, Calculator, CheckCircle2 } from "lucide-react"

const freeTools = [
  {
    href: "/solana-token-checker",
    title: "Token & DEX Checker",
    detail: "Inspect token supply, authorities and markets.",
    Icon: Search,
    number: "01",
  },
  {
    href: "/pump-fun-graduation-checker",
    title: "Pump.fun Graduation",
    detail: "Check live curve status and migration.",
    Icon: Activity,
    number: "02",
  },
  {
    href: "/solana-token-metadata-checker",
    title: "Metadata & Logo",
    detail: "Find token details and artwork issues.",
    Icon: ImageIcon,
    number: "03",
  },
  {
    href: "/solana-token-cost-calculator",
    title: "Launch Cost Calculator",
    detail: "Estimate SOL before creating or launching.",
    Icon: Calculator,
    number: "04",
  },
] as const

/** Compact discovery band; existing homepage hero and paid-tool grid remain unchanged. */
export function FreeToolsSpotlight() {
  return (
    <section id="free-tools" aria-labelledby="free-tools-heading" className="mx-auto max-w-7xl px-5 pb-5 pt-6 sm:px-8 sm:pb-8 sm:pt-8">
      <div className="relative isolate overflow-hidden rounded-2xl border border-primary/25 bg-card px-4 py-5 shadow-[0_14px_50px_rgba(0,0,0,0.14)] sm:px-6 sm:py-6 lg:px-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-32 -z-10 h-72 w-72 rounded-full bg-primary/10 blur-3xl" />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
              <CheckCircle2 size={14} aria-hidden="true" />
              Free · No wallet needed
            </p>
            <h2 id="free-tools-heading" className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
              Explore a token before your next move.
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Check Solana tokens and markets, verify Pump.fun graduation, inspect metadata or estimate launch costs.
            </p>
          </div>
          <Link href="/tools#free" className="inline-flex shrink-0 items-center gap-2 self-start rounded-lg border border-primary/30 bg-primary/10 px-4 py-2.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/15 sm:self-auto">
            All free tools <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div className="mt-5 grid grid-cols-1 gap-2.5 min-[370px]:grid-cols-2 lg:grid-cols-4">
          {freeTools.map(({ href, title, detail, Icon, number }) => (
            <Link
              key={href}
              href={href}
              className="group relative flex min-w-0 flex-col rounded-xl border border-border bg-background/70 p-3.5 transition-colors hover:border-primary/60 hover:bg-primary/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:p-4"
            >
              <div className="flex items-center justify-between">
                <span className="grid h-10 w-10 place-items-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
                  <Icon size={21} aria-hidden="true" />
                </span>
                <span className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                  {number}
                  <ArrowUpRight size={15} aria-hidden="true" className="transition-colors group-hover:text-primary" />
                </span>
              </div>
              <h3 className="mt-3 text-sm font-semibold leading-5 sm:text-base">{title}</h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{detail}</p>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}
