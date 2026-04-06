"use client"

import { useState } from "react"
import { Zap, LayoutDashboard, PlayCircle, History, Wallet, Settings, ChevronLeft, ChevronRight, Menu, X, ExternalLink, Bell } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"

const NAV_ITEMS = [
  { href: "/dashboard", icon: LayoutDashboard, label: "Overview" },
  { href: "/dashboard/new-session", icon: PlayCircle, label: "New Session" },
  { href: "/dashboard/sessions", icon: History, label: "Sessions" },
  { href: "/dashboard/wallets", icon: Wallet, label: "Wallets" },
  { href: "/dashboard/settings", icon: Settings, label: "Settings" },
]

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const pathname = usePathname()

  const SidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className="flex items-center gap-2.5 px-4 py-4 border-b border-border">
        <div className="w-7 h-7 rounded bg-primary flex items-center justify-center shrink-0">
          <Zap className="w-4 h-4 text-primary-foreground" />
        </div>
        {!collapsed && (
          <div>
            <span className="font-semibold text-sm tracking-tight">RayVolume</span>
            <div className="flex items-center gap-1 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-buy" />
              <span className="text-xs text-muted-foreground">Mainnet</span>
            </div>
          </div>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 px-2 py-4 flex flex-col gap-1">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-2.5 py-2 rounded-md text-sm transition-colors ${
                active
                  ? "bg-primary/10 text-primary border border-primary/20"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary"
              }`}
            >
              <item.icon className="w-4 h-4 shrink-0" />
              {!collapsed && <span>{item.label}</span>}
            </Link>
          )
        })}
      </nav>

      {/* Bottom */}
      <div className="px-2 pb-4 border-t border-border pt-4 flex flex-col gap-2">
        {!collapsed && (
          <div className="px-2.5 py-3 rounded-md bg-primary/5 border border-primary/15">
            <p className="text-xs text-primary font-medium mb-1">Pro Session Active</p>
            <p className="text-xs text-muted-foreground">1.5 SOL charged</p>
          </div>
        )}
        <a
          href="https://solscan.io"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2 px-2.5 py-2 text-xs text-muted-foreground hover:text-foreground rounded-md hover:bg-secondary transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          {!collapsed && <span>Solscan Explorer</span>}
        </a>
      </div>
    </div>
  )

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Sidebar — desktop */}
      <aside
        className={`hidden md:flex flex-col border-r border-border bg-card transition-all duration-200 shrink-0 ${
          collapsed ? "w-14" : "w-56"
        }`}
      >
        <SidebarContent />
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="absolute top-1/2 -translate-y-1/2 -right-3 w-6 h-6 rounded-full border border-border bg-card flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors z-10"
          style={{ marginLeft: collapsed ? "3.25rem" : "13.75rem" }}
        >
          {collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
        </button>
      </aside>

      {/* Sidebar — mobile overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-64 bg-card border-r border-border">
            <SidebarContent />
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Topbar */}
        <header className="h-14 border-b border-border bg-card/50 flex items-center justify-between px-4 sm:px-6 shrink-0">
          <div className="flex items-center gap-3">
            <button
              className="md:hidden text-muted-foreground hover:text-foreground"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-sm font-semibold">
                {NAV_ITEMS.find((n) => n.href === pathname)?.label ?? "Dashboard"}
              </h1>
              <p className="text-xs text-muted-foreground hidden sm:block">
                {pathname === "/dashboard" && "Session overview and bot status"}
                {pathname === "/dashboard/new-session" && "Configure and launch a new bot session"}
                {pathname === "/dashboard/sessions" && "Browse and resume past sessions"}
                {pathname === "/dashboard/wallets" && "Wallet balances and fund management"}
                {pathname === "/dashboard/settings" && "RPC, slippage, and timing configuration"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-md px-2.5 py-1.5 bg-background">
              <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" />
              <span className="font-mono">Connected</span>
            </div>
            <button className="relative text-muted-foreground hover:text-foreground transition-colors">
              <Bell className="w-4.5 h-4.5" />
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-primary rounded-full" />
            </button>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
