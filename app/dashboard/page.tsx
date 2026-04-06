"use client"

import { useState, useEffect } from "react"
import {
  Activity, TrendingUp, Wallet, BarChart3, ArrowUpRight, ExternalLink,
  PlayCircle, RefreshCw, Zap, Clock, ChevronRight, Repeat2, Flame
} from "lucide-react"
import Link from "next/link"

// Based on real session data from actual session files
const SESSIONS = [
  {
    id: "SimSol_07.02.2024_07.23.50pm",
    token: "SimSol",
    symbol: "SIMSOL",
    address: "8NA9qCzenHTb1mp85yCazu5iMzZgUpXZUeufxFBWRu9t",
    strategy: "INCREASE_MAKERS_VOLUME",
    wallets: 8,
    lap: 3,
    status: "completed",
    totalVolumeSol: "4.82",
    buys: 1824,
    sells: 1592,
    startedAt: "Jul 2, 2024 7:23 PM",
    adminWallet: "3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ",
  },
  {
    id: "GameSol_07.05.2024_09.00.00pm",
    token: "GameSol",
    symbol: "GAMESOL",
    address: "DxNsdHVjjd7trpeXo3eojww73ZpjrwU5rmgQBU9XfB2M",
    strategy: "INCREASE_VOLUME_ONLY",
    wallets: 6,
    lap: 1,
    status: "running",
    totalVolumeSol: "1.34",
    buys: 312,
    sells: 288,
    startedAt: "Jul 5, 2024 9:00 PM",
    adminWallet: "EAJ8mmeaoHRX97db5GZ9d7rMLQgKC58kzbuzhmtxmXmB",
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
    totalVolumeSol: "7.12",
    buys: 2812,
    sells: 2641,
    startedAt: "Jul 7, 2024 4:51 PM",
    adminWallet: "9VqiQ6JGTxGrhmvtUzHbm5ovwBftgfuWS9fytTU79BtG",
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
    totalVolumeSol: "0.98",
    buys: 142,
    sells: 138,
    startedAt: "Jul 7, 2024 2:46 PM",
    adminWallet: "AYV6ZkP6MqdGPoVBZ79AQnDWHmTt5ieXcqCNW7XbDHYS",
  },
]

// Simulated live activity for the running session
const SEED_LOGS = [
  { type: "buy",  wallet: 3, amount: "0.142831", tx: "4xDz3bay5BeV4HLs", ts: Date.now() - 2000  },
  { type: "sell", wallet: 7, amount: "2841.22",  tx: "5LUv1ttC4tFfnQBS", ts: Date.now() - 4000  },
  { type: "buy",  wallet: 1, amount: "0.088420", tx: "crSpzCzu6TjF4qAv", ts: Date.now() - 8000  },
  { type: "sell", wallet: 4, amount: "1122.50",  tx: "3BDfJpzbf38XUKFm", ts: Date.now() - 12000 },
  { type: "buy",  wallet: 2, amount: "0.211000", tx: "36Wn81uvTcjWTGBR", ts: Date.now() - 16000 },
  { type: "sell", wallet: 5, amount: "4200.00",  tx: "3oUVixX2R7YNWuud", ts: Date.now() - 20000 },
]

const STATUS: Record<string, string> = {
  running:   "text-buy   bg-buy/10   border-buy/20",
  completed: "text-muted-foreground bg-muted/40 border-border",
  paused:    "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
}

function fmtAge(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return s + "s ago"
  return Math.floor(s / 60) + "m ago"
}

function StatCard({
  icon: Icon, label, value, sub, accent = false,
}: { icon: React.ElementType; label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className={`p-4 rounded-lg border bg-card flex flex-col gap-3 ${accent ? "border-primary/30 glow-cyan-sm" : "border-border"}`}>
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        <div className={`w-7 h-7 rounded flex items-center justify-center ${accent ? "bg-primary/20" : "bg-primary/10"}`}>
          <Icon className="w-3.5 h-3.5 text-primary" />
        </div>
      </div>
      <div>
        <span className={`text-2xl font-bold font-mono ${accent ? "text-primary" : ""}`}>{value}</span>
        <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>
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

export default function DashboardOverview() {
  const [logs, setLogs] = useState(SEED_LOGS)
  const [tick, setTick] = useState(0)

  const runningSession = SESSIONS.find((s) => s.status === "running")
  const totalVolume = SESSIONS.reduce((a, s) => a + parseFloat(s.totalVolumeSol), 0)
  const totalTxns = SESSIONS.reduce((a, s) => a + s.buys + s.sells, 0)
  const totalWallets = SESSIONS.reduce((a, s) => a + s.wallets, 0)
  const totalLaps = SESSIONS.reduce((a, s) => a + s.lap, 0)

  useEffect(() => {
    const t = setInterval(() => {
      setTick((p) => p + 1)
      if (Math.random() > 0.35) {
        const type = Math.random() > 0.52 ? "buy" : "sell"
        const wallet = Math.floor(Math.random() * 6) + 1
        const amount = type === "buy"
          ? (Math.random() * 0.2 + 0.04).toFixed(6)
          : (Math.random() * 6000 + 80).toFixed(2)
        const tx = Math.random().toString(36).substring(2, 19)
        setLogs((prev) => [{ type, wallet, amount, tx, ts: Date.now() }, ...prev.slice(0, 11)])
      }
    }, 1800)
    return () => clearInterval(t)
  }, [])

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Dashboard Overview</h2>
          <p className="text-xs text-muted-foreground">All sessions, wallet activity, and bot status</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <Link href="/dashboard/new-session"
            className="flex items-center gap-1.5 text-xs bg-primary text-primary-foreground rounded-md px-3 py-1.5 hover:bg-primary/90 transition-colors font-semibold">
            <PlayCircle className="w-3.5 h-3.5" /> New Session
          </Link>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Activity} label="Active Sessions" value="1"
          sub="1 running · 1 paused" accent />
        <StatCard icon={BarChart3} label="Total Volume" value={totalVolume.toFixed(2) + " SOL"}
          sub={`${SESSIONS.length} sessions combined`} />
        <StatCard icon={Wallet} label="Trading Wallets" value={totalWallets.toString()}
          sub="across all sessions" />
        <StatCard icon={Repeat2} label="Laps Completed" value={totalLaps.toString()}
          sub={`${totalTxns.toLocaleString()} total swaps`} />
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
                  {runningSession.strategy === "INCREASE_MAKERS_VOLUME" ? "Makers + Volume" : "Volume Only"}
                  {" · "}{runningSession.wallets} wallets{" · "}Lap {runningSession.lap}
                </p>
              </div>
            </div>
            <Link href="/dashboard/sessions"
              className="text-xs text-primary hover:underline flex items-center gap-1 shrink-0">
              Manage <ExternalLink className="w-3 h-3" />
            </Link>
          </div>
          <LapCycleIndicator />
          <div className="grid grid-cols-3 gap-3 pt-1">
            {[
              { label: "Volume", value: runningSession.totalVolumeSol + " SOL" },
              { label: "Buys",   value: (runningSession.buys + tick * 2).toLocaleString() },
              { label: "Sells",  value: (runningSession.sells + tick).toLocaleString() },
            ].map((item) => (
              <div key={item.label} className="text-center">
                <p className="text-sm font-bold font-mono">{item.value}</p>
                <p className="text-xs text-muted-foreground">{item.label}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Two-column: sessions + live log */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Sessions list */}
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <span className="text-xs font-semibold">Sessions</span>
            <Link href="/dashboard/sessions" className="text-xs text-primary hover:underline flex items-center gap-1">
              View all <ChevronRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="divide-y divide-border">
            {SESSIONS.map((s) => (
              <div key={s.id}
                className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-secondary/20 transition-colors">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium">{s.token}</span>
                    <span className={`text-xs px-1.5 py-0.5 rounded border ${STATUS[s.status]}`}>
                      {s.status}
                      {s.status === "running" && (
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-buy ml-1.5 animate-pulse" />
                      )}
                    </span>
                    <span className="text-xs text-muted-foreground hidden sm:inline">
                      {s.strategy === "INCREASE_MAKERS_VOLUME" ? "Makers+Vol" : "Vol Only"}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-muted-foreground">
                    {s.address.slice(0, 14)}...
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {s.wallets}W · Lap {s.lap} · {(s.buys + s.sells).toLocaleString()} txns
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-mono font-semibold">{s.totalVolumeSol} SOL</p>
                  <p className="text-xs text-muted-foreground">{s.startedAt}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live activity log */}
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">Live Swap Log</span>
              <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" />
            </div>
            <div className="flex items-center gap-1.5">
              <Flame className="w-3 h-3 text-primary" />
              <span className="text-xs font-mono text-muted-foreground">GameSol</span>
            </div>
          </div>
          <div className="divide-y divide-border overflow-hidden">
            {logs.slice(0, 10).map((log, i) => (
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
                        : `${parseFloat(log.amount).toLocaleString()} GAMESOL`}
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
      </div>

      {/* Quick links */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { href: "/dashboard/new-session", icon: PlayCircle, label: "New Session",   desc: "Launch bot on a token" },
          { href: "/dashboard/sessions",    icon: Activity,   label: "All Sessions", desc: "Manage & resume" },
          { href: "/dashboard/wallets",     icon: Wallet,     label: "Wallets",      desc: "Balances & keys" },
          { href: "/dashboard/settings",    icon: Zap,        label: "Config",       desc: "RPC & timing" },
        ].map((item) => (
          <Link key={item.href} href={item.href}
            className="p-4 rounded-lg border border-border bg-card hover:border-primary/30 hover:bg-primary/5 transition-colors group flex flex-col gap-2">
            <item.icon className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />
            <div>
              <p className="text-xs font-semibold">{item.label}</p>
              <p className="text-xs text-muted-foreground">{item.desc}</p>
            </div>
            <ArrowUpRight className="w-3 h-3 text-muted-foreground group-hover:text-primary transition-colors self-end mt-auto" />
          </Link>
        ))}
      </div>
    </div>
  )
}
