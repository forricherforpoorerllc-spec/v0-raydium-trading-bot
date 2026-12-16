"use client"

import { useState, useEffect, useRef } from "react"
import {
  ExternalLink, Play, Pause, StopCircle, RefreshCw, ChevronDown, ChevronUp,
  Copy, RotateCcw, Coins, Zap, TrendingUp, Terminal, AlertTriangle, Clock,
  Flame, ArrowDownToLine
} from "lucide-react"
import { useSessions, useEventStream, useWalletBalances } from "@/lib/hooks"
import { toast } from "@/lib/components"
import { HelpTooltip } from "@/lib/dashboard-help"
import * as api from "@/lib/api-client"
import type { SessionSummary, SwapEvent, SessionEvent } from "@/lib/types"

// Restart checkpoints — each number sets the starting lap for the trading subprocess
const RESTART_CHECKPOINTS = [
  { id: 1, label: "Fresh Start (Lap 1)",         desc: "Start trading from lap 1. Wallets must already have SOL distributed." },
  { id: 2, label: "Resume from Lap 2",           desc: "Skip lap 1, begin the second trading lap cycle." },
  { id: 3, label: "Resume from Lap 3",           desc: "Skip laps 1-2, begin from lap 3. Wallets should be funded." },
  { id: 4, label: "Resume from Lap 4",           desc: "Skip laps 1-3, resume mid-session from lap 4." },
  { id: 5, label: "Resume from Lap 5",           desc: "Skip laps 1-4, continue from lap 5 of a long-running session." },
  { id: 6, label: "Resume from Lap 6",           desc: "Skip laps 1-5, continue from lap 6. Verify wallet funding first." },
]

const STATUS: Record<string, string> = {
  starting:  "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
  stopping:  "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
  running:   "text-buy bg-buy/10 border-buy/20",
  completed: "text-muted-foreground bg-muted/40 border-border",
  paused:    "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
  idle:      "text-muted-foreground bg-muted/40 border-border",
  error:     "text-destructive bg-destructive/10 border-destructive/20",
}

function fmtAge(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return s + "s"
  return Math.floor(s / 60) + "m"
}

// Lap cycle progress bar (61s buy + 30s sell)
function CycleBar({ strategy }: { strategy: string }) {
  const BUY = strategy === "INCREASE_MAKERS_VOLUME" ? 61000 : 600000
  const SELL = strategy === "INCREASE_MAKERS_VOLUME" ? 30000 : 600000
  const CYCLE = BUY + SELL
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const t = setInterval(() => setElapsed((Date.now() - start) % CYCLE), 250)
    return () => clearInterval(t)
  }, [])
  const inBuy = elapsed < BUY
  const pct = inBuy ? (elapsed / BUY) * 100 : ((elapsed - BUY) / SELL) * 100
  const remaining = inBuy ? ((BUY - elapsed) / 1000).toFixed(0) : ((CYCLE - elapsed) / 1000).toFixed(0)
  return (
    <div className="flex items-center gap-3 text-xs">
      <span className={`font-mono font-bold w-20 shrink-0 ${inBuy ? "text-buy" : "text-sell"}`}>
        {inBuy ? "BUY" : "SELL"} {remaining}s
      </span>
      <div className="flex-1 h-1 rounded-full bg-secondary overflow-hidden">
        <div className={`h-full rounded-full transition-all duration-300 ${inBuy ? "bg-buy" : "bg-sell"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

// ─── Session card ─────────────────────────────────────────────────────────────
function SessionCard({ session, onRefresh }: { session: SessionSummary; onRefresh: () => Promise<void>; key?: React.Key }) {
  const [expanded, setExpanded] = useState(session.status === "starting" || session.status === "running")
  const [swapLogs, setSwapLogs] = useState<SwapEvent[]>([])
  const [copied, setCopied] = useState(false)
  const [showRestart, setShowRestart] = useState(false)
  const [closeLoading, setCloseLoading] = useState(false)
  const [closeError, setCloseError] = useState("")

  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const actionInFlight = useRef(false)
  // One action at a time, including rapid double clicks. POST acknowledgments
  // do not prove that a trade or wallet collection has finalized.
  const runSessionAction = async (
    action: string, request: () => Promise<unknown>, acceptedMessage: string,
  ) => {
    if (actionInFlight.current) return
    actionInFlight.current = true
    setActionLoading(action)
    try {
      await request()
      if (action === "restart") setShowRestart(false)
      toast(acceptedMessage, "success")
    } catch (e: any) {
      toast(e?.message || `Failed to ${action} session`, "error")
    } finally {
      try { await onRefresh() } finally {
        actionInFlight.current = false
        setActionLoading(null)
      }
    }
  }
  const { balances, loading: balancesLoading, refresh: refreshBalances } = useWalletBalances(expanded ? session.id : null)

  // Only an expanded card needs its own detailed swap feed. The page has
  // one global status stream; collapsed cards open no SSE connection.
  useEventStream(expanded ? session.id : null, (event: SessionEvent) => {
    if (event.kind === 'swap') {
      setSwapLogs(prev => [event.data as SwapEvent, ...prev.slice(0, 19)])
    }
  })

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {session.status === "running" && <Flame className="w-4 h-4 text-primary shrink-0 animate-pulse" />}
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-0.5">
              <span className="font-semibold text-sm">{session.token}</span>
              <span className={`text-xs px-1.5 py-0.5 rounded border ${STATUS[session.status]}`}>
                {session.status}
                {session.status === "running" && <span className="inline-block w-1.5 h-1.5 rounded-full bg-buy ml-1.5 animate-pulse" />}
              </span>
              <span className="text-xs text-muted-foreground hidden sm:inline">
                {session.strategy === "INCREASE_MAKERS_VOLUME" ? "Makers+Vol" : session.strategy === "INCREASE_HOLDERS" ? "Holders" : "Vol Only"}
              </span>
              <span className="text-xs text-muted-foreground hidden sm:inline">
                Lap {session.lap}
              </span>
            </div>
            <span className="text-xs font-mono text-muted-foreground">
              {session.tokenAddress ? `${session.tokenAddress.slice(0, 16)}...${session.tokenAddress.slice(-6)}` : "—"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden sm:flex flex-col items-end gap-0.5">
            <span className="text-sm font-mono font-semibold">{(session.totalVolumeSol || 0).toFixed(2)} SOL</span>
            <span className="text-xs text-muted-foreground">{(session.buys + session.sells).toLocaleString()} txns</span>
          </div>

          <div className="flex items-center gap-1">
            {session.status === "running" && (
              <button onClick={() => runSessionAction(
                "pause", () => api.pauseSession(session.id), "Pause acknowledged by the session manager"
              )}
                disabled={actionLoading !== null}
                className="p-1.5 text-muted-foreground hover:text-yellow-400 transition-colors disabled:opacity-50" title="Pause (Ctrl+S in CLI)">
                {actionLoading === "pause" ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
            )}
            {session.status === "paused" && (
              <button onClick={() => runSessionAction(
                "resume", () => api.resumeSession(session.id), "Resume requested — awaiting worker status"
              )}
                disabled={actionLoading !== null}
                className="p-1.5 text-muted-foreground hover:text-buy transition-colors disabled:opacity-50" title="Resume">
                {actionLoading === "resume" ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              </button>
            )}
            {(session.status === "starting" || session.status === "running" || session.status === "paused") && (
              <button onClick={() => runSessionAction(
                "stop", () => api.stopSession(session.id), "Stop requested — awaiting wallet settlement"
              )}
                disabled={actionLoading !== null}
                className="p-1.5 text-muted-foreground hover:text-destructive transition-colors disabled:opacity-50" title="Stop session">
                {actionLoading === "stop" ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <StopCircle className="w-3.5 h-3.5" />}
              </button>
            )}
            {!["starting", "running", "paused", "stopping", "error"].includes(session.status) && (
              <button
                onClick={() => setShowRestart(!showRestart)}
                className="p-1.5 text-muted-foreground hover:text-primary transition-colors" title="Restart from checkpoint"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
            <button onClick={() => setExpanded(!expanded)} className="p-1.5 text-muted-foreground hover:text-foreground transition-colors">
              {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Running session: live cycle bar */}
      {session.status === "running" && (
        <div className="px-4 pb-3">
          <CycleBar strategy={session.strategy} />
        </div>
      )}

      {/* Restart checkpoint panel */}
      {showRestart && (
        <div className="border-t border-border px-4 py-4 bg-background">
          <div className="flex items-center gap-2 mb-3">
            <RotateCcw className="w-3.5 h-3.5 text-primary" />
            <span className="text-sm font-semibold">Restart from Checkpoint</span>
            <span className="text-sm text-muted-foreground">— worker startup checks wallet funding and transaction journals</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            {RESTART_CHECKPOINTS.map((cp) => (
              <button key={cp.id}
                onClick={() => runSessionAction(
                  "restart",
                  () => api.startSession(session.id, cp.id),
                  "Restart requested — awaiting verified worker readiness"
                )}
                disabled={actionLoading !== null}
                className="flex items-start gap-3 p-3 rounded-md border border-border bg-card hover:border-primary/30 hover:bg-primary/5 text-left transition-colors">
                <span className="text-sm font-mono font-bold text-primary shrink-0 mt-0.5">{cp.id}</span>
                <div>
                  <p className="text-sm font-semibold">{cp.label}</p>
                  <p className="text-sm text-muted-foreground mt-0.5">{cp.desc}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Expanded content */}
      {expanded && (
        <div className="border-t border-border px-4 py-4 flex flex-col gap-4">
          {/* Metrics grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: "Lap",       value: session.lap.toString(),              icon: Clock },
              { label: "Wallets",   value: session.walletCount.toString(),          icon: Zap },
              { label: "Buys",      value: session.buys.toLocaleString(),       icon: TrendingUp },
              { label: "Sells",     value: session.sells.toLocaleString(),      icon: Coins },
            ].map((item) => (
              <div key={item.label} className="p-3 rounded-md bg-background border border-border flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">{item.label}</span>
                <span className="text-2xl font-bold font-mono">{item.value}</span>
              </div>
            ))}
          </div>

          {/* Session info rows */}
          <div className="rounded-md border border-border bg-background overflow-hidden text-sm">
            {[
              { label: "Strategy",    value: session.strategy === "INCREASE_MAKERS_VOLUME" ? "Increase Makers + Volume" : "Volume Only" },
              { label: "Lap Duration", value: session.strategy === "INCREASE_MAKERS_VOLUME" ? "~3 min (181,000ms)" : "~20 min (1,200,000ms)" },
              { label: "Session File", value: session.fileName || `${session.token}_session.json` },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between px-3 py-2.5 border-b border-border last:border-0">
                <span className="text-muted-foreground">{row.label}</span>
                <span className="font-mono">{row.value}</span>
              </div>
            ))}
          </div>

          {/* Admin wallet */}
          <div className="flex flex-col gap-1.5">
            <span className="text-sm text-muted-foreground uppercase tracking-wide">Admin Wallet</span>
            <div className="flex items-center gap-2 p-2.5 rounded-md bg-background border border-border">
              <span className="text-sm font-mono flex-1 truncate">{session.adminWallet}</span>
              <button onClick={() => handleCopy(session.adminWallet)}
                className="text-muted-foreground hover:text-primary transition-colors shrink-0">
                <Copy className="w-3.5 h-3.5" />
              </button>
              {copied && <span className="text-xs text-buy">Copied</span>}
              <a href={`https://solscan.io/account/${session.adminWallet}`} target="_blank" rel="noopener noreferrer"
                className="text-muted-foreground hover:text-primary transition-colors shrink-0">
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Wallet balances */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground uppercase tracking-wide flex items-center gap-1">Wallet Balances <HelpTooltip compact label="Wallet Balances" text="Wallet SOL and token balances for this session; values may update as transactions finalize." /></span>
              <button
                onClick={refreshBalances}
                className="text-xs text-muted-foreground hover:text-primary transition-colors"
              >
                {balancesLoading ? "Refreshing..." : "Refresh balances"}
              </button>
            </div>

            {balancesLoading && balances.length === 0 ? (
              <div className="p-3 rounded-md border border-border bg-background text-sm text-muted-foreground">Loading wallet balances...</div>
            ) : balances.length === 0 ? (
              <div className="p-3 rounded-md border border-border bg-background text-sm text-muted-foreground">No wallet balance data yet.</div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-md bg-background border border-border flex flex-col gap-1">
                    <span className="text-sm text-muted-foreground">Wallets Visible</span>
                    <span className="text-2xl font-bold font-mono">{balances.length}</span>
                  </div>
                  <div className="p-3 rounded-md bg-background border border-border flex flex-col gap-1">
                    <span className="text-sm text-muted-foreground">Total SOL</span>
                    <span className="text-2xl font-bold font-mono">{balances.reduce((sum, wallet) => sum + (wallet.sol || 0), 0).toFixed(3)}</span>
                  </div>
                  <div className="p-3 rounded-md bg-background border border-border flex flex-col gap-1">
                    <span className="text-sm text-muted-foreground">Token Holdings</span>
                    <span className="text-2xl font-bold font-mono">{balances.reduce((sum, wallet) => sum + (wallet.tokens || 0), 0).toFixed(2)}</span>
                  </div>
                  <div className="p-3 rounded-md bg-background border border-border flex flex-col gap-1">
                    <span className="text-sm text-muted-foreground">Funded Wallets</span>
                    <span className="text-2xl font-bold font-mono">{balances.filter((wallet) => (wallet.sol || 0) > 0.00001 || (wallet.tokens || 0) > 0).length}</span>
                  </div>
                </div>

                <div className="rounded-md border border-border bg-background overflow-hidden">
                  {balances.slice(0, 12).map((wallet) => (
                    <div key={`${wallet.role}-${wallet.number}-${wallet.address}`} className="grid grid-cols-[70px_1fr_90px_110px] gap-3 px-3 py-2 border-b border-border last:border-0 text-xs items-center">
                      <span className={`font-mono ${wallet.role === "admin" ? "text-primary" : "text-muted-foreground"}`}>
                        {wallet.role === "admin" ? "ADMIN" :
                          wallet.role === "holder" ? "HOLDER" :
                          wallet.role === "archived" ? "ARCH" : `W${wallet.number}`}
                      </span>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-foreground truncate">{wallet.address}</span>
                        <a href={`https://solscan.io/account/${wallet.address}`} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-primary transition-colors shrink-0">
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                      <span className="font-mono text-foreground text-right">{(wallet.sol || 0).toFixed(4)} SOL</span>
                      <span className="font-mono text-foreground text-right">{(wallet.tokens || 0).toFixed(2)} {wallet.tokenSymbol}</span>
                    </div>
                  ))}
                </div>

                {balances.length > 12 && (
                  <p className="text-xs text-muted-foreground">Showing first 12 of {balances.length} wallets across active, archived and holder generations. Refresh keeps balances current.</p>
                )}
              </>
            )}
          </div>

          {/* Close & recover option (for completed/paused) */}
          {!["starting", "running", "paused", "stopping"].includes(session.status) && (
            <div className="flex items-start gap-3 p-3 rounded-md border border-border bg-background">
              <ArrowDownToLine className="w-4 h-4 text-primary shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-sm font-semibold mb-1">Close &amp; Recover Funds</p>
                <p className="text-sm text-muted-foreground mb-2">
                  Requires zero token balances; closes empty token accounts, reclaims any available rent, returns SOL to admin, and archives wallet recovery keys. No tokens are burned.
                </p>
                {closeError && <p className="text-sm text-destructive mb-2">{closeError}</p>}
                <button
                  onClick={async () => {
                    setCloseLoading(true)
                    setCloseError("")
                    try {
                      const result = await api.closeAndBurnSession(session.id)
                      if (result.data?.dryRun || result.data?.noTransactionSubmitted) {
                        setCloseError('Preview only: no accounts closed, no SOL transferred, session preserved.')
                      } else await onRefresh()
                    } catch (e: any) {
                      setCloseError(e.message || "Close and recover failed")
                    } finally {
                      setCloseLoading(false)
                    }
                  }}
                  disabled={closeLoading}
                  className="text-sm bg-secondary border border-border rounded-md px-3 py-1.5 hover:bg-secondary/80 transition-colors font-medium disabled:opacity-60"
                >
                  {closeLoading ? "Closing..." : "Run Close & Recover"}
                </button>
              </div>
            </div>
          )}

          {/* Live swap log (running sessions) */}
          {session.status === "running" && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-primary" />
                <span className="text-sm font-semibold">Live Swap Log</span>
                <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" />
                <span className="text-xs font-mono text-muted-foreground font-mono">{swapLogs.length} events</span>
              </div>
              <div className="rounded-md border border-border bg-background overflow-hidden max-h-60 overflow-y-auto">
                {swapLogs.length === 0 ? (
                  <div className="p-4 text-center text-xs text-muted-foreground">Waiting for swaps...</div>
                ) : swapLogs.slice(0, 14).map((log, i) => (
                  <div key={i}
                    className={`flex items-center justify-between px-3 py-2 border-b border-border last:border-0 transition-colors ${i === 0 ? "bg-secondary/30" : "hover:bg-secondary/10"}`}>
                    <div className="flex items-center gap-2.5">
                      <span className={`text-xs font-mono font-bold w-8 ${log.type === "buy" ? "text-buy" : "text-sell"}`}>
                        {log.type.toUpperCase()}
                      </span>
                      <span className="text-xs font-mono">
                        {log.type === "buy"
                          ? log.amount + " SOL"
                          : parseFloat(String(log.amount)).toLocaleString() + " " + (log.token || session.symbol)}
                      </span>
                      <span className="text-xs text-muted-foreground">W#{log.wallet}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <a href={`https://solscan.io/tx/${log.tx}`} target="_blank" rel="noopener noreferrer"
                        className="text-xs font-mono text-muted-foreground hover:text-primary transition-colors flex items-center gap-1">
                        {log.tx.slice(0, 8)}<ExternalLink className="w-2.5 h-2.5" />
                      </a>
                      <span className="text-xs text-muted-foreground w-10 text-right">{fmtAge(log.ts)}ago</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function SessionsPage() {
  const { sessions, loading, error, refresh } = useSessions()
  // Status controls follow worker events without waiting for the 30-second
  // polling fallback. One owner-scoped stream serves the whole Sessions page.
  useEventStream(undefined, (event: SessionEvent) => {
    if (event.kind === "status" || event.kind === "error") void refresh()
  }, false)
  const [filter, setFilter] = useState<"all" | "running" | "paused" | "completed">("all")
  const filtered = filter === "all" ? sessions : sessions.filter((s) => s.status === filter)

  const counts = {
    all:       sessions.length,
    running:   sessions.filter((s) => s.status === "running").length,
    paused:    sessions.filter((s) => s.status === "paused").length,
    completed: sessions.filter((s) => s.status === "completed").length,
  }

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-1">Sessions <HelpTooltip label="Sessions" text="Review active and completed sessions. Pause, resume or stop from each session only when that action is available." /></h2>
          <p className="text-sm text-muted-foreground">
            {sessions.length} sessions total · {counts.running} running · {counts.paused} paused
          </p>
        </div>
        <button onClick={refresh} className="flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 flex-wrap">
        {(["all", "running", "paused", "completed"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${filter === f ? "bg-primary/10 text-primary border border-primary/20" : "text-muted-foreground hover:text-foreground border border-transparent"}`}>
            {f.charAt(0).toUpperCase() + f.slice(1)}
            <span className="ml-1.5 text-muted-foreground">({counts[f]})</span>
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="text-sm text-destructive border border-destructive/20 bg-destructive/5 rounded-md p-3">
          {error}. Displayed session status may be outdated. Use Refresh to reconnect.
        </div>
      )}

      {/* Session cards */}
      <div className="flex flex-col gap-3">
        {filtered.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground text-sm">
            No {filter} sessions found.
          </div>
        ) : (
          filtered.map((s) => <SessionCard key={s.id} session={s} onRefresh={refresh} />)
        )}
      </div>

      {/* Info footer */}
      <div className="flex items-start gap-2 p-3 rounded-md border border-border bg-card text-sm text-muted-foreground">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-muted-foreground" />
        Session files are saved as <span className="font-mono text-foreground mx-1">{"<TokenName>_<timestamp>_session.json"}</span> in the <span className="font-mono text-foreground mx-1">/sessions</span> directory. Use the restart button to resume any checkpoint.
      </div>
    </div>
  )
}
