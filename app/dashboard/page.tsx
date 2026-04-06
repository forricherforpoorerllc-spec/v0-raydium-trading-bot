"use client"

import { useState, useEffect } from "react"
import { Activity, TrendingUp, Wallet, BarChart3, ArrowUpRight, ArrowDownRight, ExternalLink, RefreshCw, PlayCircle } from "lucide-react"
import Link from "next/link"

const MOCK_SESSIONS = [
  {
    id: "SimSol_07.02.2024",
    token: "SimSol",
    address: "8NA9qCzenHTb1mp85yCazu5iMzZgUpXZUeufxFBWRu9t",
    strategy: "INCREASE_MAKERS_VOLUME",
    wallets: 8,
    lap: 3,
    status: "completed",
    totalVolume: "4.82 SOL",
    startedAt: "Jul 2, 2024 7:23 PM",
  },
  {
    id: "GameSol_07.05.2024",
    token: "GameSol",
    address: "DxNsdHVjjd7trpeXo3eojww73ZpjrwU5rmgQBU9XfB2M",
    strategy: "INCREASE_VOLUME_ONLY",
    wallets: 6,
    lap: 1,
    status: "running",
    totalVolume: "1.34 SOL",
    startedAt: "Jul 5, 2024 9:00 PM",
  },
  {
    id: "BunnySOL_07.07.2024",
    token: "BunnyOnSOL",
    address: "So11111111111111111111111111111111111111112",
    strategy: "INCREASE_MAKERS_VOLUME",
    wallets: 10,
    lap: 2,
    status: "paused",
    totalVolume: "7.12 SOL",
    startedAt: "Jul 7, 2024 4:51 PM",
  },
]

const MOCK_ACTIVITY = [
  { type: "buy", wallet: 3, amount: "0.142831", token: "GameSol", tx: "4xDz3bay5BeV4HLs", time: "2s ago" },
  { type: "sell", wallet: 7, amount: "2841.22", token: "GameSol", tx: "5LUv1ttC4tFfnQBS", time: "4s ago" },
  { type: "buy", wallet: 1, amount: "0.088420", token: "GameSol", tx: "crSpzCzu6TjF4qAv", time: "8s ago" },
  { type: "sell", wallet: 4, amount: "1122.50", token: "GameSol", tx: "3BDfJpzbf38XUKFm", time: "12s ago" },
  { type: "buy", wallet: 2, amount: "0.211000", token: "GameSol", tx: "36Wn81uvTcjWTGBR", time: "15s ago" },
  { type: "sell", wallet: 5, amount: "4200.00", token: "GameSol", tx: "3oUVixX2R7YNWuud", time: "18s ago" },
]

const STATUS_COLORS = {
  running: "text-buy bg-buy/10 border-buy/20",
  completed: "text-muted-foreground bg-muted/40 border-border",
  paused: "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
}

function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  trend,
}: {
  icon: React.ElementType
  label: string
  value: string
  sub: string
  trend?: "up" | "down"
}) {
  return (
    <div className="p-4 rounded-lg border border-border bg-card flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        <div className="w-7 h-7 rounded bg-primary/10 flex items-center justify-center">
          <Icon className="w-3.5 h-3.5 text-primary" />
        </div>
      </div>
      <div>
        <div className="flex items-end gap-1.5">
          <span className="text-2xl font-bold font-mono">{value}</span>
          {trend && (
            trend === "up"
              ? <ArrowUpRight className="w-4 h-4 text-buy mb-0.5" />
              : <ArrowDownRight className="w-4 h-4 text-sell mb-0.5" />
          )}
        </div>
        <span className="text-xs text-muted-foreground">{sub}</span>
      </div>
    </div>
  )
}

export default function DashboardOverview() {
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const interval = setInterval(() => setTick((t) => t + 1), 2000)
    return () => clearInterval(interval)
  }, [])

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6">
      {/* Quick actions */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Dashboard Overview</h2>
          <p className="text-xs text-muted-foreground">Monitor active sessions and bot performance</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors">
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <Link
            href="/dashboard/new-session"
            className="flex items-center gap-1.5 text-xs bg-primary text-primary-foreground rounded-md px-3 py-1.5 hover:bg-primary/90 transition-colors font-medium"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            New Session
          </Link>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Activity} label="Active Sessions" value="1" sub="1 running, 2 paused" trend="up" />
        <StatCard icon={BarChart3} label="Total Volume" value="13.28" sub="SOL generated" trend="up" />
        <StatCard icon={Wallet} label="Trading Wallets" value="24" sub="across all sessions" />
        <StatCard icon={TrendingUp} label="Transactions" value="4,812" sub="buys + sells" trend="up" />
      </div>

      {/* Active session alert */}
      <div className="flex items-center justify-between p-4 rounded-lg border border-buy/30 bg-buy/5">
        <div className="flex items-center gap-3">
          <span className="w-2 h-2 rounded-full bg-buy animate-pulse" />
          <div>
            <p className="text-sm font-medium">GameSol session running</p>
            <p className="text-xs text-muted-foreground">Lap 1 — Volume Only — 6 wallets active</p>
          </div>
        </div>
        <Link href="/dashboard/sessions" className="text-xs text-primary hover:underline flex items-center gap-1">
          View <ExternalLink className="w-3 h-3" />
        </Link>
      </div>

      {/* Two column: sessions + activity */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Recent sessions */}
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <span className="text-xs font-semibold">Recent Sessions</span>
            <Link href="/dashboard/sessions" className="text-xs text-primary hover:underline">View all</Link>
          </div>
          <div className="divide-y divide-border">
            {MOCK_SESSIONS.map((session) => (
              <div key={session.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-secondary/30 transition-colors">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium truncate">{session.token}</span>
                    <span className={`text-xs px-1.5 py-0.5 rounded border ${STATUS_COLORS[session.status as keyof typeof STATUS_COLORS]}`}>
                      {session.status}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground font-mono truncate">
                    {session.address.slice(0, 16)}...
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {session.wallets} wallets · Lap {session.lap} · {session.strategy === "INCREASE_MAKERS_VOLUME" ? "Makers+Vol" : "Vol Only"}
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-sm font-mono font-medium">{session.totalVolume}</span>
                  <p className="text-xs text-muted-foreground">{session.startedAt}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live activity */}
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">Live Activity</span>
              <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" />
            </div>
            <span className="text-xs text-muted-foreground font-mono">GameSol</span>
          </div>
          <div className="divide-y divide-border">
            {MOCK_ACTIVITY.map((log, i) => (
              <div key={i} className="px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className={`text-xs font-mono font-semibold w-8 ${
                      log.type === "buy" ? "text-buy" : "text-sell"
                    }`}
                  >
                    {log.type.toUpperCase()}
                  </span>
                  <div>
                    <p className="text-xs font-medium">
                      {log.type === "buy"
                        ? `${log.amount} SOL`
                        : `${parseFloat(log.amount).toLocaleString()} ${log.token}`}
                    </p>
                    <p className="text-xs text-muted-foreground">Wallet #{log.wallet}</p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <a
                    href={`https://solscan.io/tx/${log.tx}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-mono text-muted-foreground hover:text-primary transition-colors flex items-center gap-1"
                  >
                    {log.tx.slice(0, 8)}
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                  <p className="text-xs text-muted-foreground">{log.time}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
