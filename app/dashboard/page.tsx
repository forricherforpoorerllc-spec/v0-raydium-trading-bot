"use client"

import { useState, useEffect, useCallback } from "react"
import {
  Activity, Wallet, BarChart3, ArrowUpRight, ExternalLink,
  PlayCircle, RefreshCw, Zap, ChevronRight, Repeat2, Flame,
  TrendingUp, TrendingDown, PauseCircle, StopCircle, XCircle, X,
  AlertTriangle, Coins, RotateCcw, Droplets, Loader2, DollarSign,
} from "lucide-react"
import Link from "next/link"
import { useSessions, useEventStream, useAnalytics } from "@/lib/hooks"
import { toast } from "@/lib/components"
import * as api from "@/lib/api-client"
import type { SessionEvent, SwapEvent, SessionSummary, WalletBalance } from "@/lib/types"

const STATUS: Record<string, string> = {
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

function StatCard({
  icon: Icon, label, value, sub, accent = false, trend,
}: { icon: React.ElementType; label: string; value: string; sub: string; accent?: boolean; trend?: "up" | "down" | null }) {
  return (
    <div className={`p-4 rounded-lg border bg-card flex flex-col gap-3 transition-all hover:-translate-y-0.5 duration-200 ${accent ? "border-primary/30 glow-cyan-sm" : "border-border hover:border-primary/20"}`}>
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{label}</span>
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
  session, actionLoading, onPause, onResume, onStop, onClose, onResumeCrashed,
}: {
  session: SessionSummary
  actionLoading: string | null
  onPause: () => void
  onResume: () => void
  onStop: () => void
  onClose: () => void
  onResumeCrashed: () => void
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
            {session.strategy === 'INCREASE_MAKERS_VOLUME' ? 'Makers + Volume' : 'Volume Only'}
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
          <button onClick={onClose} disabled={anyBusy} title="Close & burn"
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

      {/* Crashed: resume from checkpoint */}
      {session.status === 'error' && (
        <div className="px-4 pb-3">
          <button onClick={onResumeCrashed} disabled={anyBusy}
            className="w-full flex items-center justify-center gap-2 text-xs py-2 rounded-md border border-primary/30 bg-primary/5 hover:bg-primary/10 text-primary transition-colors disabled:opacity-40">
            {busy('resume_crashed') ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
            Resume from checkpoint (lap {session.lap})
          </button>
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

// ── Revenue Analytics Panel ───────────────────────────────────────────────────
// Operator-only view showing collected revenue, projections, and 30-day chart.
function RevenuePanel() {
  const { data, loading } = useAnalytics()
  const [solPrice, setSolPrice] = useState<number>(0)
  const [expanded, setExpanded] = useState(false)
  const [projSol, setProjSol]   = useState("5")
  const [projSpd, setProjSpd]   = useState("10")

  useEffect(() => {
    fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd")
      .then(r => r.json())
      .then((d: any) => { if (d?.solana?.usd) setSolPrice(d.solana.usd) })
      .catch(() => {})
  }, [])

  if (loading) return null // render nothing while loading — doesn't block dashboard

  const s = data?.summary
  const totalFeeSol: number = s?.totalFeeSol ?? 0
  const totalSessions: number = s?.totalSessions ?? 0
  const avgFee: number = s?.avgFeePerSessionSol ?? 0
  const projDaily: number = s?.projectedDailyFeeSol ?? 0
  const projMonthly: number = s?.projectedMonthlyFeeSol ?? 0
  const last30: { date: string; feeSol: number; volumeSol: number }[] = s?.last30Days ?? []

  // Custom projection from user inputs
  const FEE_RATE = 0.015
  const customDaily = parseFloat(projSol || "0") * parseFloat(projSpd || "0") * FEE_RATE
  const customMonthly = customDaily * 30
  const customAnnual  = customDaily * 365

  // Sparkline — max bucket value for scaling
  const maxFee = Math.max(...last30.map(b => b.feeSol), 0.001)

  return (
    <div className="rounded-lg border border-primary/20 bg-card overflow-hidden">
      {/* Header */}
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="w-full px-4 py-3 flex items-center justify-between hover:bg-secondary/20 transition-colors"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded bg-primary/10 flex items-center justify-center">
            <DollarSign className="w-3.5 h-3.5 text-primary" />
          </div>
          <span className="text-sm font-semibold">Revenue Overview</span>
          {totalFeeSol > 0 && (
            <span className="text-xs px-2 py-0.5 rounded border border-buy/30 bg-buy/10 text-buy font-mono font-semibold">
              {totalFeeSol.toFixed(4)} SOL
            </span>
          )}
        </div>
        <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`} />
      </button>

      {expanded && (
        <div className="border-t border-border p-4 flex flex-col gap-5">
          {/* Key metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              {
                label: "Total Collected",
                value: totalFeeSol.toFixed(4) + " SOL",
                sub: solPrice > 0 ? `≈ $${(totalFeeSol * solPrice).toFixed(2)}` : "—",
                accent: true,
              },
              {
                label: "Sessions Billed",
                value: totalSessions.toString(),
                sub: `avg ${avgFee.toFixed(4)} SOL each`,
                accent: false,
              },
              {
                label: "Daily Run Rate",
                value: projDaily.toFixed(4) + " SOL",
                sub: solPrice > 0 ? `≈ $${(projDaily * solPrice).toFixed(2)}/day` : "7-day avg",
                accent: false,
              },
              {
                label: "30-Day Projected",
                value: projMonthly.toFixed(3) + " SOL",
                sub: solPrice > 0 ? `≈ $${(projMonthly * solPrice).toFixed(2)}` : "based on run rate",
                accent: false,
              },
            ].map(card => (
              <div key={card.label}
                className={`p-3 rounded-lg border flex flex-col gap-1 ${card.accent ? 'border-primary/30 bg-primary/5' : 'border-border bg-secondary/10'}`}>
                <p className="text-xs text-muted-foreground">{card.label}</p>
                <p className={`text-lg font-bold font-mono ${card.accent ? 'text-primary' : ''}`}>{card.value}</p>
                <p className="text-xs text-muted-foreground">{card.sub}</p>
              </div>
            ))}
          </div>

          {/* 30-day fee sparkline */}
          {last30.some(b => b.feeSol > 0) && (
            <div>
              <p className="text-xs text-muted-foreground mb-2 font-medium uppercase tracking-wide">30-Day Fee History</p>
              <div className="flex items-end gap-px h-16">
                {last30.map((bucket) => {
                  const heightPct = (bucket.feeSol / maxFee) * 100
                  return (
                    <div key={bucket.date} className="flex-1 flex flex-col items-center justify-end h-full group relative">
                      <div
                        className="w-full bg-primary/40 group-hover:bg-primary transition-colors rounded-sm"
                        style={{ height: `${Math.max(heightPct, bucket.feeSol > 0 ? 4 : 0)}%` }}
                      />
                      {/* Tooltip */}
                      <div className="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 hidden group-hover:flex flex-col items-center z-10 pointer-events-none">
                        <div className="bg-card border border-border rounded px-2 py-1 text-xs whitespace-nowrap shadow-xl">
                          <p className="font-mono font-semibold">{bucket.feeSol.toFixed(4)} SOL</p>
                          <p className="text-muted-foreground">{bucket.date}</p>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
              <div className="flex justify-between text-xs text-muted-foreground mt-1">
                <span>{last30[0]?.date.slice(5)}</span>
                <span>{last30[last30.length - 1]?.date.slice(5)}</span>
              </div>
            </div>
          )}

          {/* Projection calculator */}
          <div>
            <p className="text-xs text-muted-foreground mb-3 font-medium uppercase tracking-wide">Earnings Projector</p>
            <div className="flex flex-wrap items-end gap-3 mb-4">
              <div className="flex flex-col gap-1">
                <label className="text-xs text-muted-foreground">SOL per session</label>
                <input
                  type="number" min="0.1" step="0.5"
                  value={projSol}
                  onChange={e => setProjSol(e.target.value)}
                  className="w-28 bg-input border border-border rounded px-2 py-1.5 text-sm font-mono focus:outline-none focus:border-primary transition-colors"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-xs text-muted-foreground">Sessions / day</label>
                <input
                  type="number" min="1" step="1"
                  value={projSpd}
                  onChange={e => setProjSpd(e.target.value)}
                  className="w-28 bg-input border border-border rounded px-2 py-1.5 text-sm font-mono focus:outline-none focus:border-primary transition-colors"
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">@ 1.5% fee rate</span>
                <span className="text-sm font-mono pt-1 text-muted-foreground">
                  {customDaily.toFixed(4)} SOL/day
                </span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: "Monthly",  sol: customMonthly },
                { label: "Annually", sol: customAnnual  },
                { label: "Monthly $", sol: -1, usd: solPrice > 0 ? customMonthly * solPrice : null },
              ].map(item => (
                <div key={item.label} className="p-3 rounded-lg border border-border bg-secondary/10 flex flex-col gap-1">
                  <p className="text-xs text-muted-foreground">{item.label}</p>
                  {item.usd != null ? (
                    <p className="text-base font-bold font-mono text-buy">
                      {item.usd !== null ? `$${item.usd.toFixed(2)}` : "—"}
                    </p>
                  ) : (
                    <p className="text-base font-bold font-mono">{item.sol.toFixed(3)} SOL</p>
                  )}
                  {item.usd == null && solPrice > 0 && (
                    <p className="text-xs text-muted-foreground">${(item.sol * solPrice).toFixed(2)}</p>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Projection table */}
          <div>
            <p className="text-xs text-muted-foreground mb-2 font-medium uppercase tracking-wide">Monthly SOL at Scale</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left py-2 pr-3 text-muted-foreground font-medium">Sessions/day ↓ · SOL/session →</th>
                    {[1, 2, 5, 10].map(s => (
                      <th key={s} className="text-right py-2 px-2 text-muted-foreground font-medium">{s} SOL</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[1, 5, 10, 20, 50].map(spd => (
                    <tr key={spd} className="border-b border-border/40 hover:bg-secondary/20 transition-colors">
                      <td className="py-2 pr-3 font-mono text-muted-foreground">{spd}×/day</td>
                      {[1, 2, 5, 10].map(sol => {
                        const monthly = sol * spd * FEE_RATE * 30
                        return (
                          <td key={sol} className="py-2 px-2 text-right font-mono">
                            <span className={monthly >= 1 ? "text-buy font-semibold" : ""}>
                              {monthly.toFixed(monthly >= 1 ? 2 : 3)}
                            </span>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-muted-foreground mt-2">Values in SOL/month. Rate: 1.5% per distribute.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function DashboardOverview() {
  const { sessions, loading, refresh } = useSessions()
  const [swapLogs, setSwapLogs] = useState<SwapEvent[]>([])
  const [confirmClose, setConfirmClose] = useState<SessionSummary | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  useEventStream(null, (event: SessionEvent) => {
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
  const activeSessions = sessions.filter(s => s.status === 'running' || s.status === 'paused' || s.status === 'error')
  const histSessions = sessions.filter(s => s.status !== 'running' && s.status !== 'paused' && s.status !== 'error')

  const sessionAction = useCallback(async (fn: () => Promise<any>, id: string) => {
    setActionLoading(id)
    try { await fn() } catch (e: any) { toast(e.message || "Action failed", "error") } finally {
      setActionLoading(null)
      refresh()
    }
  }, [refresh])

  const handleClose = async (s: SessionSummary) => {
    await sessionAction(() => api.closeAndBurnSession(s.id), s.id + '_close')
    setConfirmClose(null)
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
  if (!loading && sessions.length === 0) {
    return (
      <div className="p-4 sm:p-8 flex flex-col items-center gap-8 max-w-3xl mx-auto">
        <div className="text-center">
          <h2 className="text-lg font-bold mb-1">Welcome to the Solana Volume Bot Dashboard</h2>
          <p className="text-sm text-muted-foreground max-w-xs mx-auto">
            Choose a pipeline to get started. You can always create more sessions later.
          </p>
        </div>
        <div className="grid sm:grid-cols-3 gap-4 w-full">
          {[
            {
              href: "/dashboard/pumpfun",
              icon: Flame,
              title: "pump.fun Launch",
              desc: "Zero liquidity launch via pump.fun bonding curve. No SOL needed upfront.",
              accent: "border-orange-500/30 hover:bg-orange-500/5",
              iconCls: "text-orange-400 bg-orange-500/10",
            },
            {
              href: "/dashboard/create-token",
              icon: Droplets,
              title: "Raydium Pool",
              desc: "Mint a new SPL token and immediately deploy a Raydium CPMM pool.",
              accent: "border-primary/30 hover:bg-primary/5",
              iconCls: "text-primary bg-primary/10",
            },
            {
              href: "/dashboard/volume",
              icon: Activity,
              title: "Have a Token?",
              desc: "Already have a pool? Start the multi-wallet volume bot directly.",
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
              This will close <span className="font-medium text-foreground">"{confirmClose.token}"</span> and burn all associated token accounts. This cannot be undone.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmClose(null)}
                className="flex-1 text-xs py-2 rounded-md border border-border hover:bg-secondary transition-colors">
                Cancel
              </button>
              <button
                onClick={() => handleClose(confirmClose)}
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
          <h1 className="text-lg font-semibold">Raydium and pump.fun Volume Bot Dashboard</h1>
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

      {/* Revenue analytics (operator view) */}
      <RevenuePanel />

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
                  {runningSession.strategy === "INCREASE_MAKERS_VOLUME" ? "Makers + Volume" : "Volume Only"}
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
                onResumeCrashed={() => sessionAction(() => api.startSession(s.id, s.lap), s.id + '_resume_crashed')}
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
              <span className="text-sm font-semibold">Live Swap Log</span>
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
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { href: "/dashboard/pumpfun",     icon: Flame,     label: "New pump.fun Launch", desc: "Launch on bonding curve" },
          { href: "/dashboard/volume",      icon: Activity,  label: "New Volume Bot",       desc: "Multi-wallet volume" },
          { href: "/dashboard/create-pool", icon: Droplets,  label: "Create Pool",          desc: "Raydium CPMM deploy" },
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
