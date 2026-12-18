import "./marketing.css"
import "./hero-reference.css"
import { MarketingHeader } from "./Header"
import { MarketingFooter } from "./Footer"
import { MarketingTraffic } from "./MarketingTraffic"
export function MarketingShell({children}:{children:React.ReactNode}) {
  return <div className="sl-public min-h-screen bg-background text-foreground"><a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-card focus:p-3">Skip to content</a><MarketingTraffic/><MarketingHeader/><main id="main-content">{children}</main><MarketingFooter/></div>
}
