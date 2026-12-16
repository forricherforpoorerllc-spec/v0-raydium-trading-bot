import Link from "next/link"

/** Visible, static navigation. Page-specific JSON-LD can be added when routes publish. */
export function MarketingBreadcrumbs({ items }: { items: readonly { label: string; href?: string }[] }) {
  return <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
    <ol className="flex flex-wrap items-center gap-2">
      <li><Link href="/">Home</Link></li>
      {items.map((item, i) => <li key={item.label} className="flex items-center gap-2">
        <span aria-hidden="true">/</span>
        {item.href && i < items.length - 1 ? <Link href={item.href}>{item.label}</Link> : <span aria-current="page">{item.label}</span>}
      </li>)}
    </ol>
  </nav>
}
