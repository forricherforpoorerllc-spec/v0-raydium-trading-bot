"use client"

import { useState, useEffect, useRef } from "react"
import {
  ExternalLink, Play, Pause, StopCircle, RefreshCw, ChevronDown, ChevronUp,
  Copy, RotateCcw, Coins, Zap, TrendingUp, Terminal, AlertTriangle, Clock,
  Flame, ArrowDownToLine
} from "lucide-react"

// ─── Session data reflecting actual session JSON structure ────────────────────
const SESSIONS = [
  {
    id: "GameSol_07.05.2024_09.00.00pm",
    token: "GameSol",
    symbol: "GAMESOL",
    address: "DxNsdHVjjd7trpeXo3eojww73ZpjrwU5rmgQBU9XfB2M",
    strategy: "INCREASE_VOLUME_ONLY",
    wallets: 6,
    lap: 1,
    status: "running",
    totalVolumeSol: 1.34,
    adminWallet: "EAJ8mmeaoHRX97db5GZ9d7rMLQgKC58kzbuzhmtxmXmB",
    startedAt: "Jul 5, 2024 9:00 PM",
    timestamp: "07.05.2024_09.00.00pm",
    buys: 312,
    sells: 288,
    lapDuration: "TRADE_DURATION_VOLUME",
    poolKeys: true,
  },
  {
    id: "BunnyOnSOL_07.07.2024_04.51.23pm",
    token: "BunnyOnSOL",
    symbol: "BUNNY",
    address: "J5DQKPBtJcgEhVWWMDzGVhEeqyVy1KBoreYStqb8P6Tc",
    strategy: "INCREASE_MAKERS_VOLUME",
    wallets: 10,
    lap: 2,
    status: "paused",
    totalVolumeSol: 7.12,
    adminWallet: "9VqiQ6JGTxGrhmvtUzHbm5ovwBftgfuWS9fytTU79BtG",
    startedAt: "Jul 7, 2024 4:51 PM",
    timestamp: "07.07.2024_04.51.23pm",
    buys: 2812,
    sells: 2641,
    lapDuration: "TRADE_DURATION_MAKER",
    poolKeys: true,
  },
  {
    id: "SimSol_07.02.2024_07.23.50pm",
    token: "SimSol",
    symbol: "SIMSOL",
    address: "8NA9qCzenHTb1mp85yCazu5iMzZgUpXZUeufxFBWRu9t",
    strategy: "INCREASE_MAKERS_VOLUME",
    wallets: 8,
    lap: 3,
    status: "completed",
    totalVolumeSol: 4.82,
    adminWallet: "3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ",
    startedAt: "Jul 2, 2024 7:23 PM",
    timestamp: "07.02.2024_07.23.50pm",
    buys: 1824,
    sells: 1592,
    lapDuration: "TRADE_DURATION_MAKER",
    poolKeys: true,
  },
  {
    id: "MercuryBridge_07.07.2024_02.46.24pm",
    token: "Mercury Bridge",
    symbol: "MERC",
    address: "GCR9vfZJyFKdxr5yPN6kFsKoZXetuqp9n6P9x4sy5Hme",
    strategy: "INCREASE_VOLUME_ONLY",
    wallets: 4,
    lap: 1,
    status: "completed",
    totalVolumeSol: 0.98,
    adminWallet: "AYV6ZkP6MqdGPoVBZ79AQnDWHmTt5ieXcqCNW7XbDHYS",
    startedAt: "Jul 7, 2024 2:46 PM",
    timestamp: "07.07.2024_02.46.24pm",
    buys: 142,
    sells: 138,
    lapDuration: "TRADE_DURATION_VOLUME",
    poolKeys: true,
  },
]

// Restart checkpoints from index.ts restartOpt options
const RESTART_CHECKPOINTS = [
  { id: 1, label: "After Token Discovery",         desc: "Re-create admin wallet, deposit funds, and continue" },
  { id: 2, label: "After Admin Wallet Creation",   desc: "Deposit SOL, generate wallets, distribute" },
  { id: 3, label: "After Wallet Generation",       desc: "Re-distribute SOL to existing wallets" },
  { id: 4, label: "After Wallet Funding",          desc: "Resume trading with existing wallets" },
  { id: 5, label: "Token Transfer to Wallets",     desc: "Re-distribute admin token balance, then trade" },
  { id: 6, label: "Close Accounts & Recover",      desc: "Burn tokens, close accounts, sweep SOL to admin" },
]

const STATUS: Record<string, string> = {
  running:   "text-buy bg-buy/10 border-buy/20",
  completed: "text-muted-foreground bg-muted/40 border-border",
  paused:    "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
}

function fmtAge(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return s + "s"
  return Math.floor(s / 60) + "m"
}

// Lap cycle progress bar (61s buy + 30s sell)
function CycleBar({ strategy }: { strategy: string }) {
  const BUY = strategy === "INCREASE_MAKERS_VOLUME" ? 61000 : 61000
  const SELL = strategy === "INCREASE_MAKERS_VOLUME" ? 30000 : 30000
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
function SessionCard({ session }: { session: typeof SESSIONS[0] }) {
  const [expanded, setExpanded] = useState(session.status === "running")
  const [logs, setLogs] = useState(() =>
    Array.from({ length: 8 }, (_, i) => {
      const type = i % 3 === 0 ? "sell" : "buy"
      const wallet = (i % session.wallets) + 1
      const amount = type === "buy"
        ? (Math.random() * 0.2 + 0.04).toFixed(6)
        : (Math.random() * 6000 + 100).toFixed(2)
      const tx = Math.random().toString(36).substring(2, 19)
      return { type, wallet, amount, tx, ts: Date.now() - i * 3000 }
    })
  )
  const [copied, setCopied] = useState(false)
  const [showRestart, setShowRestart] = useState(false)

  useEffect(() => {
    if (session.status !== "running") return
    const t = setInterval(() => {
      if (Math.random() > 0.3) {
        const type = Math.random() > 0.52 ? "buy" : "sell"
        const wallet = Math.floor(Math.random() * session.wallets) + 1
        const amount = type === "buy"
          ? (Math.random() * 0.2 + 0.04).toFixed(6)
          : (Math.random() * 6000 + 100).toFixed(2)
        const tx = Math.random().toString(36).substring(2, 19)
        setLogs((prev) => [{ type, wallet, amount, tx, ts: Date.now() }, ...prev.slice(0, 19)])
      }
    }, 1800)
    return () => clearInterval(t)
  }, [session.status, session.wallets])

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const lapDurationMs = session.lapDuration === "TRADE_DURATION_MAKER" ? 181000 : 1200000
  const lapDurationLabel = session.lapDuration === "TRADE_DURATION_MAKER" ? "~3 min" : "~20 min"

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
                {session.strategy === "INCREASE_MAKERS_VOLUME" ? "Makers+Vol" : "Vol Only"}
              </span>
              <span className="text-xs text-muted-foreground hidden sm:inline">
                Lap {session.lap}
              </span>
            </div>
            <span className="text-xs font-mono text-muted-foreground">
              {session.address.slice(0, 16)}...{session.address.slice(-6)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden sm:flex flex-col items-end gap-0.5">
            <span className="text-sm font-mono font-semibold">{session.totalVolumeSol.toFixed(2)} SOL</span>
            <span className="text-xs text-muted-foreground">{(session.buys + session.sells).toLocaleString()} txns</span>
          </div>

          <div className="flex items-center gap-1">
            {session.status === "running" && (
              <button className="p-1.5 text-muted-foreground hover:text-yellow-400 transition-colors" title="Pause (Ctrl+S in CLI)">
                <Pause className="w-3.5 h-3.5" />
              </button>
            )}
            {session.status === "paused" && (
              <button className="p-1.5 text-muted-foreground hover:text-buy transition-colors" title="Resume">
                <Play className="w-3.5 h-3.5" />
              </button>
            )}
            {(session.status === "running" || session.status === "paused") && (
              <button className="p-1.5 text-muted-foreground hover:text-destructive transition-colors" title="Stop session">
                <StopCircle className="w-3.5 h-3.5" />
              </button>
            )}
            {session.status !== "running" && (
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
            <span className="text-xs font-semibold">Restart from Checkpoint</span>
            <span className="text-xs text-muted-foreground">— maps to sessionOpt 2 in index.ts</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            {RESTART_CHECKPOINTS.map((cp) => (
              <button key={cp.id}
                onClick={() => { setShowRestart(false); alert(`Restarting from: ${cp.label}`) }}
                className="flex items-start gap-3 p-3 rounded-md border border-border bg-card hover:border-primary/30 hover:bg-primary/5 text-left transition-colors">
                <span className="text-xs font-mono font-bold text-primary shrink-0 mt-0.5">{cp.id}</span>
                <div>
                  <p className="text-xs font-semibold">{cp.label}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{cp.desc}</p>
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
              { label: "Wallets",   value: session.wallets.toString(),          icon: Zap },
              { label: "Buys",      value: session.buys.toLocaleString(),       icon: TrendingUp },
              { label: "Sells",     value: session.sells.toLocaleString(),      icon: Coins },
            ].map((item) => (
              <div key={item.label} className="p-3 rounded-md bg-background border border-border flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{item.label}</span>
                <span className="text-xl font-bold font-mono">{item.value}</span>
              </div>
            ))}
          </div>

          {/* Session info rows */}
          <div className="rounded-md border border-border bg-background overflow-hidden text-xs">
            {[
              { label: "Strategy",    value: session.strategy === "INCREASE_MAKERS_VOLUME" ? "Increase Makers + Volume" : "Volume Only" },
              { label: "Lap Duration", value: lapDurationLabel + ` (${lapDurationMs.toLocaleString()}ms)` },
              { label: "Pool Keys",   value: session.poolKeys ? "Cached in session file" : "Not found" },
              { label: "Session File", value: `${session.token}_${session.timestamp}_session.json` },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between px-3 py-2.5 border-b border-border last:border-0">
                <span className="text-muted-foreground">{row.label}</span>
                <span className="font-mono">{row.value}</span>
              </div>
            ))}
          </div>

          {/* Admin wallet */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground uppercase tracking-wide">Admin Wallet</span>
            <div className="flex items-center gap-2 p-2.5 rounded-md bg-background border border-border">
              <span className="text-xs font-mono flex-1 truncate">{session.adminWallet}</span>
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

          {/* Close & recover option (for completed/paused) */}
          {session.status !== "running" && (
            <div className="flex items-start gap-3 p-3 rounded-md border border-border bg-background">
              <ArrowDownToLine className="w-4 h-4 text-primary shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-xs font-semibold mb-1">Close &amp; Recover Funds</p>
                <p className="text-xs text-muted-foreground mb-2">
                  Runs <span className="font-mono text-foreground">closeTokenAccountsAndSendBalance()</span> — burns remaining tokens, closes SPL accounts (reclaims rent ~0.002 SOL each), sweeps all SOL to admin.
                </p>
                <button className="text-xs bg-secondary border border-border rounded-md px-3 py-1.5 hover:bg-secondary/80 transition-colors font-medium">
                  Run Close &amp; Recover
                </button>
              </div>
            </div>
          )}

          {/* Live swap log (running sessions) */}
          {session.status === "running" && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-primary" />
                <span className="text-xs font-semibold">Live Swap Log</span>
                <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" />
                <span className="text-xs text-muted-foreground font-mono">{logs.length} events</span>
              </div>
              <div className="rounded-md border border-border bg-background overflow-hidden max-h-60 overflow-y-auto">
                {logs.slice(0, 14).map((log, i) => (
                  <div key={i}
                    className={`flex items-center justify-between px-3 py-2 border-b border-border last:border-0 transition-colors ${i === 0 ? "bg-secondary/30" : "hover:bg-secondary/10"}`}>
                    <div className="flex items-center gap-2.5">
                      <span className={`text-xs font-mono font-bold w-8 ${log.type === "buy" ? "text-buy" : "text-sell"}`}>
                        {log.type.toUpperCase()}
                      </span>
                      <span className="text-xs font-mono">
                        {log.type === "buy"
                          ? log.amount + " SOL"
                          : parseFloat(log.amount).toLocaleString() + " " + session.symbol}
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
  const [filter, setFilter] = useState<"all" | "running" | "paused" | "completed">("all")
  const filtered = filter === "all" ? SESSIONS : SESSIONS.filter((s) => s.status === filter)

  const counts = {
    all:       SESSIONS.length,
    running:   SESSIONS.filter((s) => s.status === "running").length,
    paused:    SESSIONS.filter((s) => s.status === "paused").length,
    completed: SESSIONS.filter((s) => s.status === "completed").length,
  }

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Sessions</h2>
          <p className="text-xs text-muted-foreground">
            {SESSIONS.length} sessions total · {counts.running} running · {counts.paused} paused
          </p>
        </div>
        <button className="flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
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

      {/* Session cards */}
      <div className="flex flex-col gap-3">
        {filtered.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground text-sm">
            No {filter} sessions found.
          </div>
        ) : (
          filtered.map((s) => <SessionCard key={s.id} session={s} />)
        )}
      </div>

      {/* Info footer */}
      <div className="flex items-start gap-2 p-3 rounded-md border border-border bg-card text-xs text-muted-foreground">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-muted-foreground" />
        Session files are saved as <span className="font-mono text-foreground mx-1">{"<TokenName>_<timestamp>_session.json"}</span> in the <span className="font-mono text-foreground mx-1">/sessions</span> directory. Use the restart button to resume any checkpoint.
      </div>
    </div>
  )
}
