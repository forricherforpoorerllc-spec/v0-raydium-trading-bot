"use client"

import { useState, useEffect } from "react"
import { ExternalLink, Play, Pause, StopCircle, RefreshCw, ChevronDown, ChevronUp, Copy } from "lucide-react"

const MOCK_SESSIONS = [
  {
    id: "GameSol_07.05.2024_09.00.00pm",
    token: "GameSol",
    address: "DxNsdHVjjd7trpeXo3eojww73ZpjrwU5rmgQBU9XfB2M",
    strategy: "INCREASE_VOLUME_ONLY",
    wallets: 6,
    lap: 1,
    status: "running",
    totalVolume: "1.34",
    adminWallet: "EAJ8mmeaoHRX97db5GZ9d7rMLQgKC58kzbuzhmtxmXmB",
    startedAt: "Jul 5, 2024 9:00 PM",
    buys: 312,
    sells: 288,
  },
  {
    id: "SimSol_07.02.2024_07.23.50pm",
    token: "SimSol",
    address: "8NA9qCzenHTb1mp85yCazu5iMzZgUpXZUeufxFBWRu9t",
    strategy: "INCREASE_MAKERS_VOLUME",
    wallets: 8,
    lap: 3,
    status: "completed",
    totalVolume: "4.82",
    adminWallet: "3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ",
    startedAt: "Jul 2, 2024 7:23 PM",
    buys: 1824,
    sells: 1592,
  },
  {
    id: "BunnyOnSOL_07.07.2024_04.51.23pm",
    token: "BunnyOnSOL",
    address: "J5DQKPBtJcgEhVWWMDzGVhEeqyVy1KBoreYStqb8P6Tc",
    strategy: "INCREASE_MAKERS_VOLUME",
    wallets: 10,
    lap: 2,
    status: "paused",
    totalVolume: "7.12",
    adminWallet: "9VqiQ6JGTxGrhmvtUzHbm5ovwBftgfuWS9fytTU79BtG",
    startedAt: "Jul 7, 2024 4:51 PM",
    buys: 2812,
    sells: 2641,
  },
  {
    id: "Mercury_Bridge_07.07.2024",
    token: "Mercury Bridge",
    address: "GCR9vfZJyFKdxr5yPN6kFsKoZXetuqp9n6P9x4sy5Hme",
    strategy: "INCREASE_VOLUME_ONLY",
    wallets: 4,
    lap: 1,
    status: "completed",
    totalVolume: "0.98",
    adminWallet: "AYV6ZkP6MqdGPoVBZ79AQnDWHmTt5ieXcqCNW7XbDHYS",
    startedAt: "Jul 7, 2024 2:46 PM",
    buys: 142,
    sells: 138,
  },
]

const LIVE_LOGS = [
  { type: "buy", wallet: 3, amount: "0.142831", token: "GameSol", tx: "4xDz3bay5BeV4HLsVjT", ts: Date.now() - 2000 },
  { type: "sell", wallet: 7, amount: "2841.22", token: "GameSol", tx: "5LUv1ttC4tFfnQBsSbk", ts: Date.now() - 4000 },
  { type: "buy", wallet: 1, amount: "0.088420", token: "GameSol", tx: "crSpzCzu6TjF4qAvdoa", ts: Date.now() - 8000 },
  { type: "sell", wallet: 4, amount: "1122.50", token: "GameSol", tx: "3BDfJpzbf38XUKFMnP2", ts: Date.now() - 12000 },
  { type: "buy", wallet: 2, amount: "0.211000", token: "GameSol", tx: "36Wn81uvTcjWTGBRiFX", ts: Date.now() - 15000 },
  { type: "buy", wallet: 5, amount: "0.076500", token: "GameSol", tx: "3oUVixX2R7YNWuudifen", ts: Date.now() - 20000 },
  { type: "sell", wallet: 6, amount: "8920.10", token: "GameSol", tx: "5rnZmr6yPuS8jG7j5vU7", ts: Date.now() - 25000 },
  { type: "buy", wallet: 3, amount: "0.095200", token: "GameSol", tx: "27m12EpcKqB93QTG9dBR", ts: Date.now() - 30000 },
]

const STATUS_BADGE: Record<string, string> = {
  running: "text-buy bg-buy/10 border-buy/20",
  completed: "text-muted-foreground bg-muted/40 border-border",
  paused: "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
}

function formatAge(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return s + "s ago"
  return Math.floor(s / 60) + "m ago"
}

export default function SessionsPage() {
  const [expandedId, setExpandedId] = useState<string | null>("GameSol_07.05.2024_09.00.00pm")
  const [logs, setLogs] = useState(LIVE_LOGS)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const interval = setInterval(() => {
      setTick((t) => t + 1)
      // Simulate new log entry
      if (Math.random() > 0.4) {
        const type = Math.random() > 0.5 ? "buy" : "sell"
        const wallet = Math.floor(Math.random() * 6) + 1
        const amount = type === "buy" ? (Math.random() * 0.2 + 0.05).toFixed(6) : (Math.random() * 5000 + 100).toFixed(2)
        const tx = Math.random().toString(36).substring(2, 21)
        setLogs((prev) => [{ type, wallet, amount, token: "GameSol", tx, ts: Date.now() }, ...prev.slice(0, 19)])
      }
    }, 1500)
    return () => clearInterval(interval)
  }, [])

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold">All Sessions</h2>
          <p className="text-xs text-muted-foreground">{MOCK_SESSIONS.length} sessions total</p>
        </div>
        <button className="flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors">
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      <div className="flex flex-col gap-3">
        {MOCK_SESSIONS.map((session) => {
          const expanded = expandedId === session.id
          return (
            <div key={session.id} className="rounded-lg border border-border bg-card overflow-hidden">
              {/* Header row */}
              <div className="flex items-center justify-between px-4 py-3 gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm">{session.token}</span>
                      <span className={`text-xs px-1.5 py-0.5 rounded border ${STATUS_BADGE[session.status]}`}>
                        {session.status}
                        {session.status === "running" && <span className="inline-block w-1.5 h-1.5 rounded-full bg-buy ml-1.5 animate-pulse" />}
                      </span>
                      <span className="text-xs text-muted-foreground hidden sm:inline">
                        {session.strategy === "INCREASE_MAKERS_VOLUME" ? "Makers+Vol" : "Vol Only"}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-muted-foreground truncate">
                      {session.address.slice(0, 20)}...
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <div className="hidden sm:flex flex-col items-end gap-0.5">
                    <span className="text-sm font-mono font-semibold">{session.totalVolume} SOL</span>
                    <span className="text-xs text-muted-foreground">{session.buys + session.sells} txns</span>
                  </div>

                  <div className="flex items-center gap-1">
                    {session.status === "running" && (
                      <button className="p-1.5 text-muted-foreground hover:text-yellow-400 transition-colors" title="Pause">
                        <Pause className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {session.status === "paused" && (
                      <button className="p-1.5 text-muted-foreground hover:text-buy transition-colors" title="Resume">
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {(session.status === "running" || session.status === "paused") && (
                      <button className="p-1.5 text-muted-foreground hover:text-destructive transition-colors" title="Stop">
                        <StopCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => setExpandedId(expanded ? null : session.id)}
                      className="p-1.5 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Expanded content */}
              {expanded && (
                <div className="border-t border-border px-4 py-4 flex flex-col gap-4">
                  {/* Meta grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: "Lap", value: session.lap },
                      { label: "Wallets", value: session.wallets },
                      { label: "Buys", value: session.buys },
                      { label: "Sells", value: session.sells },
                    ].map((item) => (
                      <div key={item.label} className="p-3 rounded-md bg-background border border-border flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">{item.label}</span>
                        <span className="text-lg font-bold font-mono">{item.value}</span>
                      </div>
                    ))}
                  </div>

                  {/* Admin wallet */}
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground uppercase tracking-wide">Admin Wallet</span>
                    <div className="flex items-center gap-2 p-2.5 rounded-md bg-background border border-border">
                      <span className="text-xs font-mono text-foreground truncate flex-1">{session.adminWallet}</span>
                      <button
                        onClick={() => navigator.clipboard.writeText(session.adminWallet)}
                        className="text-muted-foreground hover:text-primary transition-colors shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <a
                        href={"https://solscan.io/account/" + session.adminWallet}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-muted-foreground hover:text-primary transition-colors shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>

                  {/* Live log (only running sessions) */}
                  {session.status === "running" && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold">Live Log</span>
                        <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" />
                        <span className="text-xs text-muted-foreground font-mono">{logs.length} events</span>
                      </div>
                      <div className="rounded-md border border-border bg-background overflow-hidden max-h-56 overflow-y-auto">
                        {logs.slice(0, 12).map((log, i) => (
                          <div key={i} className="flex items-center justify-between px-3 py-1.5 border-b border-border last:border-0 hover:bg-secondary/20 transition-colors">
                            <div className="flex items-center gap-2.5">
                              <span className={`text-xs font-mono font-bold w-7 ${log.type === "buy" ? "text-buy" : "text-destructive"}`}>
                                {log.type.toUpperCase()}
                              </span>
                              <span className="text-xs font-mono">
                                {log.type === "buy" ? log.amount + " SOL" : parseFloat(log.amount).toLocaleString() + " " + log.token}
                              </span>
                              <span className="text-xs text-muted-foreground">W#{log.wallet}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <a
                                href={"https://solscan.io/tx/" + log.tx}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-mono text-muted-foreground hover:text-primary transition-colors flex items-center gap-1"
                              >
                                {log.tx.slice(0, 8)}
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                              <span className="text-xs text-muted-foreground w-12 text-right">{formatAge(log.ts)}</span>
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
        })}
      </div>
    </div>
  )
}
