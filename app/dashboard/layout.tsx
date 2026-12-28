"use client"

import { useState, useEffect } from "react"
import {
  Zap, LayoutDashboard, Rocket, Coins, Droplets, TrendingUp, Snowflake,
  Settings, ChevronLeft, ChevronRight, Menu, X, ExternalLink,
  Shield, MoreHorizontal, ListOrdered, Wallet, LifeBuoy, Flame, Key, Search
} from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import RecoveryBanner from "./RecoveryBanner"
import { HelpTooltip, PAGE_HELP } from "@/lib/dashboard-help"

/* ── Nav structure — lifecycle-oriented, SEO-rich ──────────────────────────── */
const NAV_SECTIONS = [
  {
    label: "Volume",
    items: [
      { href: "/dashboard/volume",        icon: TrendingUp, label: "Volume Bot",         sub: "Set up & monitor volume sessions" },
    ],
  },
  {
    label: "Pump.fun",
    items: [
      { href: "/dashboard/pumpfun",      icon: Rocket,     label: "Launch Token",       sub: "Create a token on Pump.fun" },
      { href: "/dashboard/pumpswap",     icon: Droplets,   label: "PumpSwap Pool",       sub: "Add liquidity to a token" },
    ],
  },
  {
    label: "Raydium",
    items: [
      { href: "/dashboard/create-token",  icon: Coins,      label: "Create Token",       sub: "Create a Solana token" },
      { href: "/dashboard/create-pool",   icon: Droplets,   label: "Create Liquidity Pool", sub: "Add liquidity on Raydium" },
      { href: "/dashboard/launchlab",     icon: Rocket,     label: "LaunchLab",          sub: "Launch on Raydium’s curve" },
    ],
  },
  {
    label: "Token-2022",
    items: [
      { href: "/dashboard/token2022/metadata", icon: Coins, label: "Metadata Authority", sub: "Update or revoke on-mint metadata" },
      { href: "/dashboard/token2022/fees", icon: Wallet, label: "Token-2022 Fees", sub: "Transfer and withdraw fees" },
    ],
  },
  {
    label: "Token Management",
    items: [
      { href: "/dashboard/freeze",        icon: Snowflake,  label: "Freeze / Unfreeze",  sub: "Manage token account status" },
      { href: "/dashboard/burn",          icon: Flame,      label: "Burn Tokens",        sub: "Permanently burn supply" },
    ],
  },
  {
    label: "Wallets & Sessions",
    items: [
      { href: "/dashboard/sessions",      icon: ListOrdered, label: "Manage Sessions",    sub: "View, resume or stop sessions" },
      { href: "/dashboard/wallets",        icon: Wallet,      label: "Manage Wallets",     sub: "View balances & manage funds" },
      { href: "/dashboard/recover",        icon: LifeBuoy,    label: "Recover Funds",      sub: "Recover eligible wallet funds" },
    ],
  },
]

const BOTTOM_NAV = [
  { href: "/dashboard/settings",     icon: Settings,        label: "Settings" },
]

const ALL_NAV = [{ href: "/dashboard", icon: LayoutDashboard, label: "Home" }, ...NAV_SECTIONS.flatMap(s => s.items), { href: "/dashboard/launch", icon: Rocket, label: "Launch Tools" }, ...BOTTOM_NAV]

const SUBTITLES: Record<string, string> = {
  "/dashboard":              "Get started or view your session activity",
  "/dashboard/pumpswap":     "Create a PumpSwap pool for an existing token",
  "/dashboard/launchlab":    "Launch a token on Raydium LaunchLab",
  "/dashboard/pumpfun":      "Launch a bonding curve token on pump.fun",
  "/dashboard/create-token": "Mint a new SPL token on Solana",
  "/dashboard/create-pool":  "Create a Raydium liquidity pool",
  "/dashboard/volume":       "Configure and monitor your volume session",
  "/dashboard/freeze":       "Freeze, thaw & monitor token holders",
  "/dashboard/burn":         "Permanently burn SPL tokens from supply",
  "/dashboard/token2022/metadata": "Manage Token-2022 on-mint metadata and authority",
  "/dashboard/token2022/fees": "Manage Token-2022 fee-aware transfers and withheld fees",
  "/dashboard/settings":     "RPC, Jito, alerts & advanced config",
  "/dashboard/sessions":     "Browse, control & restart sessions",
  "/dashboard/wallets":      "Wallet balances & fund management",
  "/dashboard/recover":      "Close accounts, sweep funds, resume sessions",
  // Legacy routes still reachable
  "/dashboard/launch":       "Launch a new token on pump.fun or Raydium",
  "/dashboard/new-session":  "Configure & launch a new volume session",
}

/* ── Live SOL price hook ───────────────────────────────────────────────────── */
function useSolPrice() {
  const [data, setData] = useState<{ price: number; change: number } | null>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true", { signal: ctrl.signal })
      .then(r => r.json())
      .then((d: Record<string, Record<string, number>>) => {
        if (d?.solana) setData({ price: d.solana.usd, change: d.solana.usd_24h_change })
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [])
  return data
}

/* ── Live TPS hook ─────────────────────────────────────────────────────────── */
function useTps() {
  const [tps, setTps] = useState<number | null>(null)
  useEffect(() => {
    const ctrl = new AbortController()
    fetch("https://api.mainnet-beta.solana.com", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getRecentPerformanceSamples", params: [4] }),
      signal: ctrl.signal,
    })
      .then(r => r.json())
      .then((d: { result?: Array<{ numTransactions: number; samplePeriodSecs: number }> }) => {
        const s = d?.result
        if (s?.length) setTps(Math.round(s.reduce((a, x) => a + x.numTransactions / x.samplePeriodSecs, 0) / s.length))
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [])
  return tps
}

/* ── Mobile bottom tab config ──────────────────────────────────────────────── */
const MOBILE_TABS = [
  { href: "/dashboard",              icon: LayoutDashboard, label: "Home" },
  { href: "/dashboard/pumpfun",      icon: Rocket,          label: "Launch" },
  { href: "/dashboard/volume",       icon: TrendingUp,      label: "Volume Bot" },
  { href: "/dashboard/settings",     icon: Settings,        label: "More" },
]

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [restoreRequest, setRestoreRequest] = useState(0)
  const [pendingHref, setPendingHref] = useState<string | null>(null)
  const pathname = usePathname()
  const router = useRouter()
  const sol = useSolPrice()
  const tps = useTps()

  // Prefetch every nav route on mount so clicks are instant
  useEffect(() => {
    ALL_NAV.forEach((n) => router.prefetch(n.href))
  }, [router])

  // Clear pending state as soon as the actual route lands
  useEffect(() => {
    setPendingHref(null)
  }, [pathname])

  const isActive = (href: string) => {
    const active = pendingHref ?? pathname
    if (href === "/dashboard") return active === "/dashboard"
    return active.startsWith(href)
  }

  const handleNav = (href: string) => {
    setMobileOpen(false)
    if (href !== pathname) setPendingHref(href)
  }

  const SidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <Link href="/" className="flex items-center gap-2.5 px-4 py-4 border-b border-border hover:bg-secondary/30 transition-colors">
        <div className="w-7 h-7 rounded bg-primary flex items-center justify-center shrink-0">
          <Zap className="w-4 h-4 text-primary-foreground" />
        </div>
        {!collapsed && (
          <div>
            <span className="font-semibold text-sm tracking-tight">Solana Launch Tools</span>
            <div className="flex items-center gap-1 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-buy" />
              <span className="text-xs text-muted-foreground">Mainnet</span>
            </div>
          </div>
        )}
      </Link>

      {/* Nav sections */}
      <nav className="flex-1 px-2 py-3 flex flex-col gap-3 overflow-y-auto">
        <Link href="/dashboard" onClick={() => handleNav("/dashboard")} aria-current={isActive("/dashboard") ? "page" : undefined} title={collapsed ? "Home" : undefined} className={`flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm ${isActive("/dashboard") ? "bg-primary/10 text-primary border border-primary/20" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"}`}>
          <LayoutDashboard className="w-4 h-4 shrink-0" />{!collapsed && <span className="font-medium">Home</span>}
        </Link>
        <Link href="/tools#free" prefetch={false} title="Free tools" aria-label="Free tools" onClick={()=>setMobileOpen(false)} className="flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm text-muted-foreground hover:bg-secondary/60 hover:text-foreground">
          <Search className="w-4 h-4 shrink-0"/>{!collapsed&&<span className="flex flex-col min-w-0"><span className="font-medium">Free tools</span><span className="text-xs text-muted-foreground/80">Check tokens and launch costs</span></span>}
        </Link>
        {NAV_SECTIONS.map((section) => (
          <div key={section.label}>
            {!collapsed && (
              <p className="px-2.5 mb-1.5 text-xs font-bold text-muted-foreground/50 uppercase tracking-[0.15em]">{section.label}</p>
            )}
            <div className="flex flex-col gap-0.5">
              {section.items.map((item) => {
                const active = isActive(item.href)
                const pending = pendingHref === item.href
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => handleNav(item.href)}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? item.label : undefined}
                    className={`group flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm transition-all duration-100 ${
                      active
                        ? "bg-primary/10 text-primary border border-primary/20 shadow-sm shadow-primary/5"
                        : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                    }`}
                  >
                    <item.icon className={`w-4 h-4 shrink-0 transition-all ${active ? "text-primary" : "group-hover:text-foreground"} ${pending ? "animate-pulse" : ""}`} />
                    {!collapsed && (
                      <div className="flex flex-col min-w-0">
                        <span className="truncate font-medium text-sm">{item.label}</span>
                        <span className="text-xs text-muted-foreground/80 leading-snug">{item.sub}</span>
                      </div>
                    )}
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom nav items + branding */}
      <div className="px-2 pb-3 border-t border-border pt-3 flex flex-col gap-1">
        <button type="button" title={collapsed ? "Restore Access" : undefined} aria-label="Restore Access" onClick={() => { setMobileOpen(false); setRestoreRequest(n => n + 1) }} className="flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm text-muted-foreground hover:text-foreground hover:bg-secondary/60 text-left">
          <Key className="w-4 h-4 shrink-0" />{!collapsed && <span className="flex flex-col min-w-0"><span className="font-medium">Restore Access</span><span className="text-xs text-muted-foreground/70">Use your recovery code</span></span>}
        </button>
        {BOTTOM_NAV.map((item) => {
          const active = isActive(item.href)
          const pending = pendingHref === item.href
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => handleNav(item.href)}
              title={collapsed ? item.label : undefined}
              className={`flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm transition-all duration-100 ${
                active
                  ? "bg-primary/10 text-primary border border-primary/20"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
              }`}
            >
              <item.icon className={`w-4 h-4 shrink-0 ${pending ? "animate-pulse" : ""}`} />
              {!collapsed && <span className="font-medium text-sm">{item.label}</span>}
            </Link>
          )
        })}
        {!collapsed && (
          <div className="px-2.5 py-2.5 mt-1 rounded-lg bg-primary/5 border border-primary/10">
            <p className="text-xs text-primary font-semibold uppercase tracking-wider">Platform tools</p>
            <p className="text-xs text-muted-foreground mt-0.5">Paid workflows include disclosed service and network fees</p>
          </div>
        )}
      </div>
    </div>
  )

  const currentPage = ALL_NAV.find((n) => isActive(n.href))

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Sidebar — desktop */}
      <aside
        className={`hidden md:flex flex-col border-r border-border bg-card/80 backdrop-blur-sm transition-all duration-200 shrink-0 relative ${
          collapsed ? "w-[52px]" : "w-60"
        }`}
      >
        <SidebarContent />
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="absolute top-[68px] -right-3 w-6 h-6 rounded-full border border-border bg-card flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors z-20 shadow-sm"
        >
          {collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronLeft className="w-3 h-3" />}
        </button>
      </aside>

      {/* Sidebar — mobile overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-64 bg-card border-r border-border shadow-2xl">
            <SidebarContent />
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Navigation progress bar — shows instantly on click */}
        <div className={`h-[2px] w-full shrink-0 overflow-hidden transition-opacity duration-150 ${pendingHref ? "opacity-100" : "opacity-0"}`}>
          <div className="h-full bg-primary animate-[navprogress_1.2s_ease-in-out_infinite]" style={{ width: "100%" }} />
        </div>
        {/* Topbar */}
        <header className="h-14 border-b border-border bg-card/50 backdrop-blur-sm flex items-center justify-between px-4 sm:px-6 shrink-0">
          <div className="flex items-center gap-3">
            <button className="md:hidden text-muted-foreground hover:text-foreground" onClick={() => setMobileOpen(true)}>
              <Menu className="w-5 h-5" />
            </button>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="text-lg font-semibold">{currentPage?.label ?? "Dashboard"}</h1>
                <HelpTooltip label={currentPage?.label ?? "Dashboard"} text={PAGE_HELP[pathname] ?? "Open a dashboard section to see its controls and the available actions."} />
              </div>
              <p className="text-sm text-muted-foreground hidden sm:block">{SUBTITLES[pathname] || ""}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link href="/dashboard/volume" className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/20">
              <TrendingUp className="h-4 w-4" /> Volume Bot
            </Link>
            {/* SOL Price */}
            {sol && (
              <div className="hidden sm:flex items-center gap-1.5 text-sm border border-border rounded-md px-2.5 py-1.5 bg-background font-mono">
                <span className="text-muted-foreground">SOL</span>
                <span className="font-semibold">${sol.price.toFixed(2)}</span>
                <span className={sol.change >= 0 ? "text-buy" : "text-sell"}>
                  {sol.change >= 0 ? "+" : ""}{sol.change.toFixed(1)}%
                </span>
              </div>
            )}
            {/* TPS + Network */}
            <div className="hidden lg:flex items-center gap-1.5 text-sm border border-border rounded-md px-2.5 py-1.5 bg-background">
              <span className={`w-1.5 h-1.5 rounded-full ${tps && tps > 1000 ? "bg-buy" : tps ? "bg-amber" : "bg-muted-foreground"} animate-pulse`} />
              <span className="font-mono text-muted-foreground">{tps ? `${tps.toLocaleString()} TPS` : "..."}</span>
            </div>
            {/* Network badge */}
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground border border-border rounded-md px-2.5 py-1.5 bg-background">
              <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" />
              <span className="font-mono hidden sm:inline">Mainnet</span>
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto pb-16 md:pb-0">
          {children}
        </main>
        <RecoveryBanner restoreRequest={restoreRequest} />

        {/* Mobile bottom tabs */}
        <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-card/95 backdrop-blur-md border-t border-border flex items-center justify-around h-14 z-40">
          {MOBILE_TABS.map((tab) => {
            const active = isActive(tab.href)
            return (
              <Link
                key={tab.href}
                href={tab.href}
                onClick={tab.label === "More" ? (event) => { event.preventDefault(); setMobileOpen(true) } : undefined}
                className={`flex flex-col items-center gap-0.5 px-2 py-1.5 text-xs transition-colors ${
                  active ? "text-primary" : "text-muted-foreground"
                }`}
              >
                <tab.icon className="w-5 h-5" />
                <span>{tab.label}</span>
              </Link>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
