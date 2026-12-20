"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import {
  Activity, Wallet, BarChart3, ArrowUpRight, ExternalLink,
  PlayCircle, RefreshCw, Zap, ChevronRight, Repeat2, Flame,
  TrendingUp, TrendingDown, PauseCircle, StopCircle, XCircle, X,
  AlertTriangle, Coins, Droplets, Loader2, Rocket,
} from "lucide-react"
import Link from "next/link"
import { useSessions, useEventStream } from "@/lib/hooks"
import { toast } from "@/lib/components"
import { HelpTooltip } from "@/lib/dashboard-help"
import * as api from "@/lib/api-client"
import type { SessionEvent, SwapEvent, SessionSummary, WalletBalance } from "@/lib/types"

const STATUS: Record<string, string> = {
  starting:  "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
  stopping:  "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
  running:   "text-buy   bg-buy/10   border-buy/20",
  completed: "text-muted-foreground bg-muted/40 border-border",
  paused:    "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
  idle:      "text-muted-foreground bg-muted/40 border-border",
  error:     "text-destructive bg-destructive/10 border-destructive/20",
}

function fmtAge(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return s + "s ago"
  return Math.floor(s / 60) + "m ago"
}

const statHelp: Record<string, string> = {
  "Active Sessions": "Sessions that are currently running or paused; completed sessions are not included.",
  "Total Volume": "Combined recorded swap volume, denominated in SOL, across your sessions.",
  "Trading Wallets": "Total trading wallets allocated across listed sessions; this is not your admin wallet count.",
  "Laps Completed": "Completed trading cycles recorded by active and past sessions.",
}

function StatCard({
  icon: Icon, label, value, sub, accent = false, trend,
}: { icon: React.ElementType; label: string; value: string; sub: string; accent?: boolean; trend?: "up" | "down" | null }) {
  return (
    <div className={`p-4 rounded-lg border bg-card flex flex-col gap-3 transition-all hover:-translate-y-0.5 duration-200 ${accent ? "border-primary/30 glow-cyan-sm" : "border-border hover:border-primary/20"}`}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1 text-sm text-muted-foreground">{label}<HelpTooltip compact label={label} text={statHelp[label] || "This metric is calculated from the sessions shown on this dashboard."} /></span>
        <div className={`w-7 h-7 rounded flex items-center justify-center ${accent ? "bg-primary/20" : "bg-primary/10"}`}>
          <Icon className="w-3.5 h-3.5 text-primary" />
        </div>
      </div>
      <div>
        <div className="flex items-center gap-2">
          <span className={`text-2xl font-bold font-mono ${accent ? "text-primary" : ""}`}>{value}</span>
          {trend === "up" && <TrendingUp className="w-4 h-4 text-buy" />}
          {trend === "down" && <TrendingDown className="w-4 h-4 text-sell" />}
        </div>
        <p className="text-sm text-muted-foreground mt-0.5">{sub}</p>
      </div>
    </div>
  )
}

// Buy/sell phase cycle indicator for running sessions
// Bot cycles: BUY phase (61s) → SELL phase (30s) → repeat
function LapCycleIndicator() {
  const CYCLE = 91000 // 61s buy + 30s sell
  const BUY_DURATION = 61000
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const t = setInterval(() => setElapsed((Date.now() - start) % CYCLE), 250)
    return () => clearInterval(t)
  }, [])
  const inBuy = elapsed < BUY_DURATION
  const pct = inBuy ? (elapsed / BUY_DURATION) * 100 : ((elapsed - BUY_DURATION) / 30000) * 100
  const remaining = inBuy
    ? ((BUY_DURATION - elapsed) / 1000).toFixed(0)
    : ((CYCLE - elapsed) / 1000).toFixed(0)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <span className={`font-mono font-bold ${inBuy ? "text-buy" : "text-sell"}`}>
            {inBuy ? "BUY PHASE" : "SELL PHASE"}
          </span>
          <span className="text-muted-foreground">— {remaining}s remaining</span>
        </div>
        <span className="text-muted-foreground font-mono">{Math.round(pct)}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${inBuy ? "bg-buy" : "bg-sell"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

function SessionCard({
  session, actionLoading, onPause, onResume, onStop, onClose,
}: {
  session: SessionSummary
  actionLoading: string | null
  onPause: () => void
  onResume: () => void
  onStop: () => void
  onClose: () => void
}) {
  const [showChart, setShowChart] = useState(false)
  const [showWallets, setShowWallets] = useState(false)
  const [wallets, setWallets] = useState<WalletBalance[] | null>(null)
  const [walletsLoading, setWalletsLoading] = useState(false)

  const fetchWallets = async () => {
    if (wallets !== null) { setShowWallets(v => !v); return }
    setWalletsLoading(true)
    setShowWallets(true)
    try {
      const res = await api.getWalletBalances(session.id)
      setWallets((res.data as WalletBalance[]) ?? [])
    } catch (e: any) {
      setWallets([])
      toast(e.message || "Failed to load wallet balances", "error")
    } finally { setWalletsLoading(false) }
  }

  const busy = (key: string) => actionLoading === session.id + '_' + key
  const anyBusy = !!actionLoading
  const borderCls =
    session.status === 'running' ? 'border-buy/30' :
    session.status === 'paused'  ? 'border-yellow-500/30' :
    session.status === 'error'   ? 'border-destructive/30' :
    'border-border'

  return (
    <div className={`rounded-lg border bg-card overflow-hidden ${borderCls}`}>
      {/* Header row */}
      <div className="px-4 pt-3 pb-2 flex items-start gap-3 justify-between">
        <div className="flex flex-col gap-0.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold truncate">{session.token}</span>
            <span className="text-xs text-muted-foreground">{session.symbol}</span>
            <span className={`text-xs px-1.5 py-0.5 rounded border shrink-0 ${STATUS[session.status] || STATUS.completed}`}>
              {session.status === 'error' ? 'crashed' : session.status}
              {session.status === 'running' && (
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-buy ml-1.5 animate-pulse" />
              )}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            {session.strategy === 'INCREASE_HOLDERS' ? 'Holders + Makers + Volume' : session.strategy === 'INCREASE_MAKERS_VOLUME' ? 'Makers + Volume' : 'Volume Only'}
            {' · '}{session.walletCount} wallets · Lap {session.lap}
          </p>
          {session.tokenAddress && (
            <p className="text-sm font-mono text-muted-foreground">
              {session.tokenAddress.slice(0, 12)}…{session.tokenAddress.slice(-4)}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0 pt-0.5">
          {session.status === 'running' && (
            <button onClick={onPause} disabled={anyBusy} title="Pause"
              className="p-1.5 rounded hover:bg-yellow-500/10 hover:text-yellow-400 text-muted-foreground transition-colors disabled:opacity-40">
              {busy('pause') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PauseCircle className="w-3.5 h-3.5" />}
            </button>
          )}
          {session.status === 'paused' && (
            <button onClick={onResume} disabled={anyBusy} title="Resume"
              className="p-1.5 rounded hover:bg-buy/10 hover:text-buy text-muted-foreground transition-colors disabled:opacity-40">
              {busy('resume') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlayCircle className="w-3.5 h-3.5" />}
            </button>
          )}
          {(session.status === 'running' || session.status === 'paused') && (
            <button onClick={onStop} disabled={anyBusy} title="Stop"
              className="p-1.5 rounded hover:bg-sell/10 hover:text-sell text-muted-foreground transition-colors disabled:opacity-40">
              {busy('stop') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <StopCircle className="w-3.5 h-3.5" />}
            </button>
          )}
          <button onClick={onClose} disabled={anyBusy || ['starting','running','paused','stopping'].includes(session.status)} title="Close & recover funds"
            className="p-1.5 rounded hover:bg-destructive/10 hover:text-destructive text-muted-foreground transition-colors disabled:opacity-40">
            <XCircle className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-px bg-border mx-4 mb-3 rounded overflow-hidden text-center">
        {[
          { label: 'Volume', v: `${(session.totalVolumeSol || 0).toFixed(2)} SOL` },
          { label: 'Buys',   v: session.buys.toLocaleString() },
          { label: 'Sells',  v: session.sells.toLocaleString() },
        ].map(stat => (
          <div key={stat.label} className="bg-card py-2">
            <p className="text-sm font-mono font-semibold">{stat.v}</p>
            <p className="text-sm text-muted-foreground">{stat.label}</p>
          </div>
        ))}
      </div>

      {/* An interrupted session must reconcile before restart. */}
      {session.status === 'error' && (
        <div className="px-4 pb-3">
          <Link href={`/dashboard/recover?session=${encodeURIComponent(session.id)}`}
            className="w-full flex items-center justify-center gap-2 text-xs py-2 rounded-md border border-primary/30 bg-primary/5 hover:bg-primary/10 text-primary">
            Review session recovery
          </Link>
        </div>
      )}

      {/* DexScreener chart toggle */}
      {session.tokenAddress && (
        <div className="border-t border-border">
          <button onClick={() => setShowChart(v => !v)}
            className="w-full px-4 py-2 flex items-center justify-between text-xs text-muted-foreground hover:text-foreground hover:bg-secondary/20 transition-colors">
            <span className="flex items-center gap-1.5"><Activity className="w-3 h-3" /> DexScreener Chart</span>
            <ChevronRight className={`w-3 h-3 transition-transform duration-200 ${showChart ? 'rotate-90' : ''}`} />
          </button>
          {showChart && (
            <iframe
              src={`https://dexscreener.com/solana/${session.tokenAddress}?embed=1&theme=dark&trades=0&info=0`}
              className="w-full border-0"
              style={{ height: 260 }}
              loading="lazy"
              title={`DexScreener — ${session.token}`}
            />
          )}
        </div>
      )}

      {/* Wallet balances toggle */}
      <div className="border-t border-border">
        <button onClick={fetchWallets}
          className="w-full px-4 py-2 flex items-center justify-between text-xs text-muted-foreground hover:text-foreground hover:bg-secondary/20 transition-colors">
          <span className="flex items-center gap-1.5"><Coins className="w-3 h-3" /> Wallet Balances</span>
          {walletsLoading
            ? <Loader2 className="w-3 h-3 animate-spin" />
            : <ChevronRight className={`w-3 h-3 transition-transform duration-200 ${showWallets ? 'rotate-90' : ''}`} />
          }
        </button>
        {showWallets && wallets !== null && (
          <div className="max-h-48 overflow-y-auto divide-y divide-border">
            {wallets.length === 0 ? (
              <p className="p-3 text-xs text-muted-foreground text-center">No wallet data</p>
            ) : wallets.map((w) => (
              <div key={w.address} className="px-4 py-2 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs text-muted-foreground shrink-0">#{w.number}</span>
                  <span className="text-xs font-mono text-muted-foreground truncate">{w.address.slice(0, 10)}…{w.address.slice(-4)}</span>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs font-mono font-semibold">{w.sol.toFixed(4)} SOL</p>
                  {w.tokens > 0 && <p className="text-xs text-muted-foreground">{w.tokens.toLocaleString()} {w.tokenSymbol}</p>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default function DashboardOverview() {
  const { sessions, loading, error, refresh } = useSessions()
  const [swapLogs, setSwapLogs] = useState<SwapEvent[]>([])
  const [confirmClose, setConfirmClose] = useState<SessionSummary | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const actionBusyRef = useRef(false)

  // Undefined subscribes to owner-scoped events; null disables a stream.
  useEventStream(undefined, (event: SessionEvent) => {
    if (event.kind === 'status' || event.kind === 'error') void refresh()
    if (event.kind === 'swap') {
      setSwapLogs(prev => [event.data as SwapEvent, ...prev.slice(0, 11)])
    }
  })

  const runningSession = sessions.find((s) => s.status === "running")
  const totalVolume = sessions.reduce((a, s) => a + (s.totalVolumeSol || 0), 0)
  const totalTxns = sessions.reduce((a, s) => a + s.buys + s.sells, 0)
  const totalWallets = sessions.reduce((a, s) => a + s.walletCount, 0)
  const totalLaps = sessions.reduce((a, s) => a + s.lap, 0)
  const runningCount = sessions.filter(s => s.status === 'running').length
  const pausedCount = sessions.filter(s => s.status === 'paused').length
  const activeSessions = sessions.filter(s => s.status === 'starting' || s.status === 'running' || s.status === 'paused' || s.status === 'stopping' || s.status === 'error')
  const histSessions = sessions.filter(s => s.status !== 'running' && s.status !== 'paused' && s.status !== 'error')

  const sessionAction = useCallback(async (fn: () => Promise<any>, id: string): Promise<boolean> => {
    if (actionBusyRef.current) return false
    actionBusyRef.current = true
    setActionLoading(id)
    let succeeded = false
    try {
      await fn()
      succeeded = true
      if (id.endsWith('_stop')) toast('Stop requested — awaiting wallet settlement', 'success')
      else if (id.endsWith('_resume')) toast('Resume requested — awaiting worker confirmation', 'success')
      else if (id.endsWith('_pause')) toast('Pause acknowledged', 'success')
    } catch (e: any) {
      toast(e.message || 'Action failed', 'error')
    } finally {
      try { await refresh() } finally {
        actionBusyRef.current = false
        setActionLoading(null)
      }
    }
    return succeeded
  }, [refresh])

  const handleClose = async (s: SessionSummary) => {
    const closed = await sessionAction(async () => {
      const result = await api.closeAndBurnSession(s.id)
      if (result.data?.dryRun || result.data?.noTransactionSubmitted)
        throw new Error('Preview only — no funds moved; session remains open.')
      return result
    }, s.id + '_close')
    if (closed) setConfirmClose(null)
  }

  if (loading) {
    return (
      <div className="p-4 sm:p-6">
        <div className="rounded-lg border border-border bg-card p-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading dashboard...
        </div>
      </div>
    )
  }

  // ── First-visit welcome screen ──────────────────────────────────────────────
  // Never replace an unavailable session inventory with the welcome screen.
  if (error && sessions.length === 0) {
    return (
      <div className="p-4 sm:p-6">
        <div role="alert" className="rounded-lg border border-destructive/20 bg-card p-6 flex items-center justify-between gap-3 text-sm text-destructive">
          <span>{error}. Sessions could not be verified.</span>
          <button onClick={refresh} className="text-xs border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors">Retry</button>
        </div>
      </div>
    )
  }

  if (!loading && sessions.length === 0) {
    return (
      <div className="p-4 sm:p-8 flex flex-col items-center gap-8 max-w-3xl mx-auto">
        <div className="text-center">
          <h2 className="text-lg font-bold mb-1">Welcome to Solana Launch Tools</h2>
          <p className="text-sm text-muted-foreground max-w-xs mx-auto">
            Create or launch a token, add liquidity, or open the Volume Bot. All tools are available in the menu.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 w-full">
          {[
            {
              href: "/dashboard/pumpfun",
              icon: Flame,
              title: "Launch on Pump.fun",
              desc: "Create and launch a new token using Pump.fun’s bonding curve.",
              accent: "border-orange-500/30 hover:bg-orange-500/5",
              iconCls: "text-orange-400 bg-orange-500/10",
            },
            {
              href: "/dashboard/launchlab",
              icon: Rocket,
              title: "Launch on Raydium LaunchLab",
              desc: "Create a new token using Raydium’s bonding curve.",
              accent: "border-primary/30 hover:bg-primary/5",
              iconCls: "text-primary bg-primary/10",
            },
            {
              href: "/dashboard/create-token",
              icon: Droplets,
              title: "Create a Token",
              desc: "Create your own Solana token with its name, image and supply.",
              accent: "border-primary/30 hover:bg-primary/5",
              iconCls: "text-primary bg-primary/10",
            },
            {
              href: "/dashboard/create-pool",
              icon: Droplets,
              title: "Create a Raydium Pool",
              desc: "Add liquidity to a token you already own.",
              accent: "border-primary/30 hover:bg-primary/5",
              iconCls: "text-primary bg-primary/10",
            },
            {
              href: "/dashboard/pumpswap",
              icon: Droplets,
              title: "Create a PumpSwap Pool",
              desc: "Add liquidity to an existing classic Solana token on PumpSwap.",
              accent: "border-primary/30 hover:bg-primary/5",
              iconCls: "text-primary bg-primary/10",
            },
            {
              href: "/dashboard/volume",
              icon: Activity,
              title: "Volume Bot",
              desc: "Configure or open a volume session for an existing token.",
              accent: "border-buy/30 hover:bg-buy/5",
              iconCls: "text-buy bg-buy/10",
            },
          ].map((card) => (
            <Link
              key={card.href}
              href={card.href}
              className={`p-5 rounded-xl border bg-card flex flex-col gap-3 transition-all hover:-translate-y-0.5 duration-200 group ${card.accent}`}
            >
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${card.iconCls}`}>
                <card.icon className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold">{card.title}</p>
                <p className="text-sm text-muted-foreground mt-1 leading-relaxed">{card.desc}</p>
              </div>
              <ArrowUpRight className="w-4 h-4 text-muted-foreground group-hover:text-foreground self-end mt-auto transition-colors" />
            </Link>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6">
      {/* Close session confirm modal */}
      {confirmClose && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-sm mx-4 rounded-xl border border-border bg-card p-5 shadow-2xl flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-destructive shrink-0" />
                <p className="text-sm font-semibold">Close Session?</p>
              </div>
              <button onClick={() => setConfirmClose(null)} className="text-muted-foreground hover:text-foreground transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              This will close empty token accounts for <span className="font-medium text-foreground">"{confirmClose.token}"</span>, return remaining SOL to the administrator, and archive recovery keys. Wallets holding tokens cannot be closed; no tokens are burned.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmClose(null)}
                className="flex-1 text-xs py-2 rounded-md border border-border hover:bg-secondary transition-colors">
                Cancel
              </button>
              <button
                onClick={() => handleClose(confirmClose)}
                disabled={actionLoading !== null}
                className="flex-1 text-xs py-2 rounded-md bg-destructive text-destructive-foreground hover:bg-destructive/90 transition-colors font-semibold">
                Close Session
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">All sessions, wallet activity, and bot status</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={refresh} className="flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <Link href="/dashboard/volume"
            className="flex items-center gap-1.5 text-xs bg-primary text-primary-foreground rounded-md px-3 py-1.5 hover:bg-primary/90 transition-colors font-semibold">
            <PlayCircle className="w-3.5 h-3.5" /> New Volume Session
          </Link>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Activity} label="Active Sessions" value={String(runningCount + pausedCount)}
          sub={`${runningCount} running · ${pausedCount} paused`} accent trend={runningCount > 0 ? "up" : null} />
        <StatCard icon={BarChart3} label="Total Volume" value={totalVolume.toFixed(2) + " SOL"}
          sub={`${sessions.length} sessions combined`} trend={totalVolume > 0 ? "up" : null} />
        <StatCard icon={Wallet} label="Trading Wallets" value={totalWallets.toString()}
          sub="across all sessions" />
        <StatCard icon={Repeat2} label="Laps Completed" value={totalLaps.toString()}
          sub={`${totalTxns.toLocaleString()} total swaps`} trend={totalLaps > 0 ? "up" : null} />
      </div>

      {/* Running session banner */}
      {runningSession && (
        <div className="rounded-lg border border-buy/30 bg-buy/5 p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="w-2 h-2 rounded-full bg-buy animate-pulse" />
              <div>
                <p className="text-sm font-semibold">
                  {runningSession.token}
                  <span className="text-muted-foreground font-normal ml-2 text-xs">({runningSession.symbol})</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {runningSession.strategy === "INCREASE_HOLDERS" ? "Holders + Makers + Volume" : runningSession.strategy === "INCREASE_MAKERS_VOLUME" ? "Makers + Volume" : "Volume Only"}
                  {" · "}{runningSession.walletCount} wallets{" · "}Lap {runningSession.lap}
                </p>
              </div>
            </div>
            <Link href="/dashboard/volume"
              className="text-xs text-primary hover:underline flex items-center gap-1 shrink-0">
              Manage <ExternalLink className="w-3 h-3" />
            </Link>
          </div>
          <LapCycleIndicator />
          <div className="grid grid-cols-3 gap-3 pt-1">
            {[
              { label: "Volume", value: (runningSession.totalVolumeSol || 0).toFixed(2) + " SOL" },
              { label: "Buys",   value: runningSession.buys.toLocaleString() },
              { label: "Sells",  value: runningSession.sells.toLocaleString() },
            ].map((item) => (
              <div key={item.label} className="text-center">
                <p className="text-sm font-bold font-mono">{item.value}</p>
                <p className="text-sm text-muted-foreground">{item.label}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active sessions */}
      {activeSessions.length > 0 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Active Sessions</p>
          <div className="grid lg:grid-cols-2 gap-3">
            {activeSessions.map((s) => (
              <SessionCard
                key={s.id}
                session={s}
                actionLoading={actionLoading}
                onPause={() => sessionAction(() => api.pauseSession(s.id), s.id + '_pause')}
                onResume={() => sessionAction(() => api.resumeSession(s.id), s.id + '_resume')}
                onStop={() => sessionAction(() => api.stopSession(s.id), s.id + '_stop')}
                onClose={() => setConfirmClose(s)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Live log + history */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Live activity log */}
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold flex items-center gap-1">Live Swap Log <HelpTooltip compact label="Live Swap Log" text="New transaction events from your running session appear here. Open each confirmed transaction to inspect its explorer receipt." /></span>
              {swapLogs.length > 0 && <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" />}
            </div>
            <div className="flex items-center gap-1.5">
              <Flame className="w-3 h-3 text-primary" />
              <span className="text-xs font-mono text-muted-foreground">{runningSession ? runningSession.token : ""}</span>
            </div>
          </div>
          <div className="divide-y divide-border overflow-hidden">
            {swapLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                {runningSession ? "Waiting for swap events..." : "Start a session to see live swaps"}
              </div>
            ) : swapLogs.slice(0, 10).map((log, i) => (
              <div
                key={i}
                className={`px-4 py-2.5 flex items-center justify-between gap-3 transition-all ${i === 0 ? "bg-secondary/30" : "hover:bg-secondary/10"}`}
              >
                <div className="flex items-center gap-3">
                  <span className={`text-xs font-mono font-bold w-8 ${log.type === "buy" ? "text-buy" : "text-sell"}`}>
                    {log.type.toUpperCase()}
                  </span>
                  <div>
                    <p className="text-xs font-mono font-medium">
                      {log.type === "buy"
                        ? `${log.amount} SOL`
                          : `${parseFloat(String(log.amount)).toLocaleString()} ${log.token || ""}`}
                    </p>
                    <p className="text-xs text-muted-foreground">W#{log.wallet}</p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <a href={`https://solscan.io/tx/${log.tx}`} target="_blank" rel="noopener noreferrer"
                    className="text-xs font-mono text-muted-foreground hover:text-primary transition-colors flex items-center gap-1">
                    {log.tx.slice(0, 8)}<ExternalLink className="w-2.5 h-2.5" />
                  </a>
                  <p className="text-xs text-muted-foreground">{fmtAge(log.ts)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Session history */}
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <span className="text-sm font-semibold">History</span>
            <Link href="/dashboard/sessions" className="text-xs text-primary hover:underline flex items-center gap-1">
              View all <ChevronRight className="w-3 h-3" />
            </Link>
          </div>
          {histSessions.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">No completed sessions yet</div>
          ) : (
            <div className="divide-y divide-border">
              {histSessions.slice(0, 6).map((s) => (
                <div key={s.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-secondary/20 transition-colors">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">{s.token}</span>
                      <span className={`text-xs px-1.5 py-0.5 rounded border ${STATUS[s.status] || STATUS.completed}`}>
                        {s.status}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {s.walletCount}W · Lap {s.lap} · {(s.buys + s.sells).toLocaleString()} txns
                    </span>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-mono font-semibold">{(s.totalVolumeSol || 0).toFixed(2)} SOL</p>
                    <p className="text-xs text-muted-foreground">{s.startedAt || '—'}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quick actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {[
          { href: "/dashboard/pumpfun",     icon: Flame,     label: "New pump.fun Launch", desc: "Launch on bonding curve" },
          { href: "/dashboard/volume",      icon: Activity,  label: "New Volume Bot",       desc: "Multi-wallet volume" },
          { href: "/dashboard/create-pool", icon: Droplets,  label: "Create Pool",          desc: "Raydium CPMM deploy" },
          { href: "/dashboard/launch",      icon: Rocket,    label: "LaunchLab / PumpSwap", desc: "Curve token or direct pool" },
        ].map((item) => (
          <Link key={item.href} href={item.href}
            className="p-4 rounded-lg border border-border bg-card hover:border-primary/30 hover:bg-primary/5 transition-colors group flex flex-col gap-2">
            <item.icon className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />
            <div>
              <p className="text-sm font-semibold">{item.label}</p>
              <p className="text-sm text-muted-foreground">{item.desc}</p>
            </div>
            <ArrowUpRight className="w-3 h-3 text-muted-foreground group-hover:text-primary transition-colors self-end mt-auto" />
          </Link>
        ))}
      </div>
    </div>
  )
}
