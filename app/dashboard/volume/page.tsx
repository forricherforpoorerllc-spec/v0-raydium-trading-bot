"use client"

import { useState, useEffect, useRef, useCallback, Suspense } from "react"
import { useSearchParams } from "next/navigation"
import {
  PlayCircle, Pause, Square, ChevronDown, ChevronUp,
  Wallet, Activity, ArrowUpRight, ArrowDownRight, RefreshCw,
  Info, Loader2, Copy, CheckCircle, AlertTriangle,
  Eye, EyeOff, Flame, AlertCircle, BarChart3, Cpu, Droplets,
} from "lucide-react"
import * as api from "@/lib/api-client"
import { toast } from "@/lib/components"
import type { SessionSummary, SessionEvent, SwapEvent, LapEvent } from "@/lib/types"

// ── Helpers ───────────────────────────────────────────────────────────────────
function truncate(addr: string, chars = 4) {
  if (!addr || addr.length < chars * 2 + 4) return addr
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`
}

// ── Tooltip ───────────────────────────────────────────────────────────────────
function Tip({ text }: { text: string }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative group inline-block">
      <button
        type="button"
        onMouseEnter={() => setShow(true)}
        onMouseLeave={() => setShow(false)}
        className="text-muted-foreground hover:text-foreground transition-colors"
      >
        <Info className="w-3.5 h-3.5" />
      </button>
      {show && (
        <div className="absolute left-0 bottom-full mb-1.5 w-60 p-2.5 rounded-md bg-card border border-border text-xs text-muted-foreground z-30 shadow-xl pointer-events-none">
          {text}
        </div>
      )}
    </div>
  )
}

function Label({ children, tip }: { children: React.ReactNode; tip?: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-sm font-medium text-muted-foreground uppercase tracking-wide">{children}</span>
      {tip && <Tip text={tip} />}
    </div>
  )
}

function Field({ label, tip, children }: { label: string; tip?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label tip={tip}>{label}</Label>
      {children}
    </div>
  )
}

const INPUT_CLS = "bg-input border border-border rounded-md px-3 py-2 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors w-full"

const POOL_COLORS: Record<string, string> = {
  AMM: "text-cyan-400 bg-cyan-400/10 border-cyan-400/20",
  CLMM: "text-purple-400 bg-purple-400/10 border-purple-400/20",
  CPMM: "text-blue-400 bg-blue-400/10 border-blue-400/20",
  PumpSwap: "text-orange-400 bg-orange-400/10 border-orange-400/20",
  "bonding-curve": "text-amber-400 bg-amber-400/10 border-amber-400/20",
  OTHER: "text-muted-foreground bg-muted/40 border-border",
}

function PoolBadge({ type }: { type: string }) {
  return (
    <span className={`text-xs px-1.5 py-0.5 rounded border font-medium ${POOL_COLORS[type] || POOL_COLORS.OTHER}`}>
      {type === "bonding-curve" ? "Bonding Curve" : `Raydium ${type}`}
    </span>
  )
}

function SwapRow({ ev }: { ev: SwapEvent }) {
  const isBuy = ev.type === "buy"
  return (
    <div className="flex items-center gap-2 py-1 border-b border-border/40 text-xs">
      <span className={`flex items-center gap-0.5 font-semibold ${isBuy ? "text-buy" : "text-sell"}`}>
        {isBuy ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
        {isBuy ? "BUY" : "SELL"}
      </span>
      <span className="text-muted-foreground">W{ev.wallet}</span>
      <span className="font-mono">{ev.amount} {isBuy ? "SOL" : ev.token}</span>
      <span className="ml-auto font-mono text-muted-foreground/60">{truncate(ev.tx, 4)}</span>
    </div>
  )
}

interface TokenCard {
  name: string
  symbol: string
  address: string
  logoUrl?: string | null
  poolType: string
  priceUsd: string
  volume24h: number
  liquidity: number
  pairUrl: string
  isPumpFun?: boolean
  bondingCurvePct?: number
}

// ── Main component ─────────────────────────────────────────────────────────────
function VolumeBotPageInner() {
  // View state
  const [view, setView] = useState<"setup" | "starting" | "cockpit">("setup")
  const [bootstrapping, setBootstrapping] = useState(true)
  const [activeSession, setActiveSession] = useState<SessionSummary | null>(null)
  const [sessionDetail, setSessionDetail] = useState<any | null>(null)
  const [sessionEvents, setSessionEvents] = useState<SwapEvent[]>([])
  const [cpLap, setCpLap] = useState(0)
  const [cpPhase, setCpPhase] = useState<"buy" | "sell">("buy")
  const [volumeSol, setVolumeSol] = useState(0)
  const sseRef = useRef<EventSource | null>(null)

  // Setup form state
  const [tokenAddress, setTokenAddress] = useState("")
  const [tokenCard, setTokenCard] = useState<TokenCard | null>(null)
  const [lookupLoading, setLookupLoading] = useState(false)
  const [lookupError, setLookupError] = useState("")
  const [strategy, setStrategy] = useState<"INCREASE_MAKERS_VOLUME" | "INCREASE_VOLUME_ONLY">("INCREASE_MAKERS_VOLUME")
  const [walletCount, setWalletCount] = useState(20)
  const [solAmount, setSolAmount] = useState("1")
  const [adminKeyMode, setAdminKeyMode] = useState<"generate" | "import">("generate")
  const [adminPrivKey, setAdminPrivKey] = useState("")
  const [showPrivKey, setShowPrivKey] = useState(false)
  const [preflightLoading, setPreflightLoading] = useState(false)
  const [preflightResult, setPreflightResult] = useState<{
    address: string
    balanceSol: number
    requiredSol: number
    sufficient: boolean
  } | null>(null)
  const [stealthOpen, setStealthOpen] = useState(false)
  const [startError, setStartError] = useState("")

  // Cockpit wallet actions
  const [walletBalances, setWalletBalances] = useState<any[]>([])
  const [walletsOpen, setWalletsOpen] = useState(false)
  const [walletsLoading, setWalletsLoading] = useState(false)
  const [distributeLoading, setDistributeLoading] = useState(false)
  const [collectLoading, setCollectLoading] = useState(false)
  const [sweepTarget, setSweepTarget] = useState("")
  const [sweepLoading, setSweepLoading] = useState(false)
  const [sellAllConfirm, setSellAllConfirm] = useState(false)
  const [sellAllLoading, setSellAllLoading] = useState(false)
  const [closeConfirm, setCloseConfirm] = useState(false)
  const [closeLoading, setCloseLoading] = useState(false)
  const [restartCount, setRestartCount] = useState(0)

  const lookupTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const searchParams = useSearchParams()

  // Seed token address from ?token= query param and auto-trigger lookup
  useEffect(() => {
    const t = searchParams.get("token")
    if (t && !tokenAddress) {
      setTokenAddress(t)
      doLookup(t)
    }
  }, [searchParams]) // eslint-disable-line react-hooks/exhaustive-deps

  // Load active session on mount
  useEffect(() => {
    let alive = true
    api.listSessions().then((res) => {
      if (!alive) return
      const sessions: SessionSummary[] = res.data || []
      const active = sessions.find((s) => s.status === "running" || s.status === "paused")
      if (active) {
        setActiveSession(active)
        setView("cockpit")
      }
    }).catch((e: any) => {
      if (!alive) return
      toast(e.message || "Failed to load sessions", "error")
    }).finally(() => {
      if (alive) setBootstrapping(false)
    })
    return () => {
      alive = false
    }
  }, [])

  // Token lookup (debounced)
  const doLookup = useCallback(async (addr: string) => {
    if (addr.length < 32) { setTokenCard(null); setLookupError(""); return }
    setLookupLoading(true)
    setLookupError("")
    try {
      const res = await api.lookupToken(addr)
      const d = res.data as any
      const isPumpFun = d.pool?.dex === "pump_fun" || d.pool?.poolType === "bonding-curve"
      setTokenCard({
        name: d.token?.name || "",
        symbol: d.token?.symbol || "",
        address: d.token?.address || addr,
        logoUrl: d.token?.logoUrl,
        poolType: isPumpFun ? "bonding-curve" : (d.pool?.poolType || "AMM"),
        priceUsd: d.pool?.priceUsd || "0",
        volume24h: d.pool?.volume24h || 0,
        liquidity: d.pool?.liquidity || 0,
        pairUrl: d.pool?.pairUrl || "",
        isPumpFun,
        bondingCurvePct: isPumpFun ? d.pool?.bondingCurvePct : undefined,
      })
    } catch (e: any) {
      setLookupError(e.message || "Token not found")
      setTokenCard(null)
    } finally {
      setLookupLoading(false)
    }
  }, [])

  const handleTokenInput = (val: string) => {
    setTokenAddress(val)
    if (lookupTimeout.current) clearTimeout(lookupTimeout.current)
    lookupTimeout.current = setTimeout(() => doLookup(val.trim()), 600)
  }

  // SSE subscription
  useEffect(() => {
    if (view !== "cockpit" || !activeSession) {
      sseRef.current?.close()
      sseRef.current = null
      return
    }
    const es = new EventSource(`/api/sessions/events?session=${encodeURIComponent(activeSession.id)}`)
    sseRef.current = es
    es.onmessage = (e) => {
      try {
        const event: SessionEvent = JSON.parse(e.data)
        if (event.kind === "swap") {
          const swap = event.data as SwapEvent
          setSessionEvents((prev) => [swap, ...prev].slice(0, 50))
          setCpPhase(swap.type === "buy" ? "buy" : "sell")
          if (swap.type === "buy") setVolumeSol((v) => v + parseFloat(swap.amount || "0"))
        } else if (event.kind === "lap") {
          const lap = event.data as LapEvent
          setCpLap(lap.lap)
        } else if (event.kind === "status") {
          const d = event.data as any
          setActiveSession((s) => s ? { ...s, status: d.status } : s)
        }
      } catch { /* ignore */ }
    }
    return () => { es.close(); sseRef.current = null }
  }, [view, activeSession?.id])

  // Poll session detail
  useEffect(() => {
    if (view !== "cockpit" || !activeSession) return
    let cancelled = false
    const poll = async () => {
      if (cancelled) return
      try {
        const res = await api.getSession(activeSession.id)
        if (!cancelled) {
          setSessionDetail(res.data)
          const d = res.data as any
          setActiveSession((s) => s ? { ...s, ...d } : d)
          if (d?.restartCount !== undefined) setRestartCount(d.restartCount)
        }
      } catch { /* ignore */ }
      if (!cancelled) setTimeout(poll, 5000)
    }
    poll()
    return () => { cancelled = true }
  }, [view, activeSession?.id])

  // Start session
  const handleStart = async () => {
    if (!tokenCard) return
    if (adminKeyMode === "import" && !adminPrivKey.trim()) {
      setStartError("Enter admin wallet private key or choose Generate")
      return
    }
    setStartError("")

    if (adminKeyMode === "import") {
      const requiredSol = Math.max(0, (parseFloat(solAmount) || 1) + 0.01)
      setPreflightLoading(true)
      try {
        const preflight = await api.walletPreflight(adminPrivKey.trim(), requiredSol)
        setPreflightResult(preflight.data)
        if (!preflight.data.sufficient) {
          setStartError(`Insufficient admin SOL: ${preflight.data.balanceSol.toFixed(4)} < ${preflight.data.requiredSol.toFixed(4)} required`)
          return
        }
      } catch (e: any) {
        setStartError(e.message || "Unable to validate admin wallet balance")
        return
      } finally {
        setPreflightLoading(false)
      }
    } else {
      setPreflightResult(null)
    }

    setView("starting")
    try {
      const createRes = await api.createSession({
        tokenAddress: tokenCard.address,
        tokenName: tokenCard.name,
        tokenSymbol: tokenCard.symbol,
        strategy,
        walletCount,
        adminKeyMode,
        adminPrivateKey: adminKeyMode === "import" ? adminPrivKey.trim() : undefined,
        solToDistribute: parseFloat(solAmount) || 1,
        poolInfo: {
          poolId: tokenCard.pairUrl.split("/").pop() || "",
          poolType: tokenCard.poolType === "bonding-curve" ? "PumpSwap" : tokenCard.poolType,
          baseMint: tokenCard.address,
          quoteMint: "So11111111111111111111111111111111111111112",
        },
      })
      const created = createRes.data as any
      const sessionId = created?.id || created?.sessionId
      if (!sessionId) throw new Error("Session created but no session ID returned")

      await api.startSession(sessionId)

      setActiveSession({
        id: sessionId,
        fileName: `${sessionId}_session.json`,
        token: tokenCard.name,
        symbol: tokenCard.symbol,
        tokenAddress: tokenCard.address,
        strategy,
        status: "running",
        walletCount,
        lap: 0,
        buys: 0,
        sells: 0,
        totalVolumeSol: 0,
        adminWallet: created?.adminWallet || "",
        startedAt: new Date().toISOString(),
        timestamp: new Date().toISOString(),
      })
      setVolumeSol(0); setCpLap(0); setCpPhase("buy"); setSessionEvents([])
      setView("cockpit")
    } catch (e: any) {
      setStartError(e.message || "Failed to start session")
      setView("setup")
    }
  }

  // Cockpit controls
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const handlePause = async () => {
    if (!activeSession) return
    setActionLoading("pause")
    try {
      await api.pauseSession(activeSession.id)
      setActiveSession((s) => s ? { ...s, status: "paused" } : s)
      toast("Session paused", "success")
    } catch (e: any) { toast(e.message || "Failed to pause session", "error") }
    setActionLoading(null)
  }
  const handleResume = async () => {
    if (!activeSession) return
    setActionLoading("resume")
    try {
      await api.resumeSession(activeSession.id)
      setActiveSession((s) => s ? { ...s, status: "running" } : s)
      toast("Session resumed", "success")
    } catch (e: any) { toast(e.message || "Failed to resume session", "error") }
    setActionLoading(null)
  }
  const handleStop = async () => {
    if (!activeSession) return
    setActionLoading("stop")
    try {
      await api.stopSession(activeSession.id)
      setActiveSession((s) => s ? { ...s, status: "completed" } : s)
      toast("Session stopped", "success")
    } catch (e: any) { toast(e.message || "Failed to stop session", "error") }
    setActionLoading(null)
  }
  const handleSellAll = async () => {
    if (!activeSession) return
    setSellAllLoading(true)
    try {
      await api.sellAllSession(activeSession.id)
      setActiveSession((s) => s ? { ...s, status: "completed" } : s)
      toast("Sell all executed — collecting remaining SOL", "success")
    } catch (e: any) { toast(e.message || "Sell all failed", "error") }
    setSellAllLoading(false)
    setSellAllConfirm(false)
  }
  const handleDistribute = async () => {
    if (!activeSession) return
    setDistributeLoading(true)
    try {
      await api.distributeCollect(activeSession.id, "distribute")
      toast("SOL distributed to wallets", "success")
    } catch (e: any) { toast(e.message || "Distribute failed", "error") }
    setDistributeLoading(false)
  }
  const handleCollect = async () => {
    if (!activeSession) return
    setCollectLoading(true)
    try {
      await api.distributeCollect(activeSession.id, "collect")
      toast("Funds collected to admin", "success")
    } catch (e: any) { toast(e.message || "Collect failed", "error") }
    setCollectLoading(false)
  }
  const handleSweep = async () => {
    if (!activeSession) return
    setSweepLoading(true)
    try {
      await api.sweepSession(activeSession.id, sweepTarget || undefined)
      toast("SOL swept successfully", "success")
    } catch (e: any) { toast(e.message || "Sweep failed", "error") }
    setSweepLoading(false)
  }
  const handleCloseAndBurn = async () => {
    if (!activeSession) return
    setCloseLoading(true)
    try {
      await api.closeAndBurnSession(activeSession.id)
      toast("Session closed — tokens burned, SOL recovered", "success")
      setCloseConfirm(false)
      setActiveSession(null)
      setView("setup")
    } catch (e: any) { toast(e.message || "Close & burn failed", "error") }
    setCloseLoading(false)
  }
  const loadWallets = useCallback(async () => {
    if (!activeSession) return
    setWalletsLoading(true)
    try {
      const res = await api.getWalletBalances(activeSession.id)
      setWalletBalances((res.data as any[]) || [])
    } catch (e: any) { toast(e.message || "Failed to load wallet balances", "error") }
    setWalletsLoading(false)
  }, [activeSession?.id])

  const copy = (text: string) => navigator.clipboard.writeText(text).catch(() => {})

  useEffect(() => {
    if (view !== "cockpit" || !activeSession) return
    loadWallets()
    const timer = setInterval(() => {
      loadWallets()
    }, 15000)
    return () => clearInterval(timer)
  }, [view, activeSession?.id, loadWallets])

  useEffect(() => {
    if (view !== "cockpit" || !activeSession?.tokenAddress) return
    let cancelled = false

    const refreshPumpProgress = async () => {
      try {
        const res = await api.lookupToken(activeSession.tokenAddress)
        const d = res.data as any
        const pct = d.pool?.bondingCurvePct
        if (!cancelled && typeof pct === "number") {
          setTokenCard((prev) => {
            if (!prev) {
              return {
                name: d.token?.name || activeSession.token,
                symbol: d.token?.symbol || activeSession.symbol,
                address: d.token?.address || activeSession.tokenAddress,
                logoUrl: d.token?.logoUrl,
                poolType: d.pool?.poolType || "bonding-curve",
                priceUsd: d.pool?.priceUsd || "0",
                volume24h: d.pool?.volume24h || 0,
                liquidity: d.pool?.liquidity || 0,
                pairUrl: d.pool?.pairUrl || "",
                isPumpFun: true,
                bondingCurvePct: pct,
              }
            }
            return { ...prev, bondingCurvePct: pct }
          })
        }
      } catch {
        // no-op
      }
    }

    refreshPumpProgress()
    const timer = setInterval(refreshPumpProgress, 20000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [view, activeSession?.id, activeSession?.tokenAddress])

  if (bootstrapping && view === "setup") {
    return (
      <div className="p-4 sm:p-6">
        <div className="rounded-lg border border-border bg-card p-6 flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" />
          Restoring active session...
        </div>
      </div>
    )
  }

  // ── Setup (State A) ─────────────────────────────────────────────────────────
  if (view === "setup" || view === "starting") {
    return (
      <div className="p-4 sm:p-6 flex flex-col gap-6 max-w-2xl">
        <div>
          <h1 className="text-lg font-semibold">Solana Volume Bot for Raydium and pump.fun</h1>
          <p className="text-sm text-muted-foreground">Generate organic trading activity on any Solana token — Raydium AMM, CLMM, CPMM, or PumpSwap.</p>
        </div>

        {/* Token input */}
        <div className="flex flex-col gap-2">
          <Label>Paste any Solana token address</Label>
          <div className="relative">
            <input
              value={tokenAddress}
              onChange={(e) => handleTokenInput(e.target.value)}
              className={`${INPUT_CLS} pr-10`}
              placeholder="Token mint address…"
              autoFocus
            />
            {lookupLoading && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-muted-foreground" />}
          </div>
          {lookupError && (
            <p className="flex items-center gap-1.5 text-xs text-destructive">
              <AlertCircle className="w-3.5 h-3.5" />{lookupError}
            </p>
          )}
        </div>

        {/* Token card */}
        {tokenCard && (
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-secondary/20 flex items-center gap-3">
              {tokenCard.logoUrl && (
                <img src={tokenCard.logoUrl} alt={tokenCard.symbol} className="w-7 h-7 rounded-full shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-base font-semibold">{tokenCard.name}</span>
                  <span className="text-sm text-muted-foreground font-mono">{tokenCard.symbol}</span>
                  <PoolBadge type={tokenCard.poolType} />
                </div>
                <span className="text-xs font-mono text-muted-foreground/60 truncate block">{tokenCard.address}</span>
              </div>
            </div>
            <div className="grid grid-cols-3 divide-x divide-border">
              <div className="px-3 py-2 text-center">
                <p className="text-sm font-mono font-semibold">${parseFloat(tokenCard.priceUsd).toFixed(6)}</p>
                <p className="text-sm text-muted-foreground">Price</p>
              </div>
              <div className="px-3 py-2 text-center">
                <p className="text-sm font-mono font-semibold">${(tokenCard.volume24h / 1000).toFixed(1)}K</p>
                <p className="text-sm text-muted-foreground">Vol 24h</p>
              </div>
              <div className="px-3 py-2 text-center">
                <p className="text-sm font-mono font-semibold">${(tokenCard.liquidity / 1000).toFixed(1)}K</p>
                <p className="text-sm text-muted-foreground">Liquidity</p>
              </div>
            </div>
            {tokenCard.isPumpFun && tokenCard.bondingCurvePct !== undefined && (
              <div className="px-4 py-3 border-t border-border bg-amber-400/5">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="flex items-center gap-1.5 text-amber-400 font-medium">
                    <Flame className="w-3.5 h-3.5" /> Bonding Curve Progress
                  </span>
                  <span className="font-mono text-muted-foreground">{tokenCard.bondingCurvePct}% to graduation</span>
                </div>
                <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-400 transition-all duration-500"
                    style={{ width: `${tokenCard.bondingCurvePct}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-1">Token graduates to PumpSwap when this reaches 100%. Bot auto-continues.</p>
              </div>
            )}
          </div>
        )}

        {/* Strategy */}
        <Field label="Strategy" tip="Choose how the wallet fleet operates. Makers+Volume recycles wallets each lap — every wallet counts as a unique maker on DexScreener.">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {([
              { id: "INCREASE_MAKERS_VOLUME" as const, title: "Makers + Volume", tag: "Recommended", desc: "Wallet fleet recycled each lap. Every wallet = unique maker. Best for growing maker count and volume simultaneously." },
              { id: "INCREASE_VOLUME_ONLY" as const, title: "Volume Only", tag: null, desc: "Wallets loop continuously without recycling. Optimised for raw volume metrics. Fewer unique makers." },
            ]).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStrategy(s.id)}
                className={`p-3 rounded-lg border text-left transition-colors ${strategy === s.id ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/20"}`}
              >
                <div className="flex items-center gap-2 mb-1.5">
                  <p className="text-xs font-semibold">{s.title}</p>
                  {s.tag && <span className="text-xs px-1.5 py-0.5 rounded bg-primary/15 text-primary font-medium">{s.tag}</span>}
                  {strategy === s.id && <div className="w-1.5 h-1.5 rounded-full bg-primary ml-auto" />}
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{s.desc}</p>
              </button>
            ))}
          </div>
        </Field>

        {/* Wallet count */}
        <Field label="Wallet Count" tip="Number of trading wallets per lap. More wallets = more unique makers on DexScreener. Each wallet is a separate on-chain address.">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {[1, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setWalletCount(n)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${walletCount === n ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                >
                  {n}
                </button>
              ))}
            </div>
            <input
              type="range" min={1} max={100} step={1} value={walletCount}
              onChange={(e) => setWalletCount(Number(e.target.value))}
              className="w-full accent-primary"
            />
            <p className="text-xs text-muted-foreground">{walletCount} wallets selected</p>
          </div>
        </Field>

        {/* SOL amount */}
        <Field label="SOL Amount" tip="Total SOL distributed evenly across trading wallets. This is trading capital, not the Jito tip. Recommend 1–5 SOL for organic volume profile.">
          <div className="flex items-center gap-3">
            <input
              type="number" min={0.1} step={0.1} value={solAmount}
              onChange={(e) => setSolAmount(e.target.value)}
              className="w-32 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors"
            />
            <span className="text-sm text-muted-foreground">SOL</span>
          </div>
        </Field>

        {/* Admin wallet */}
        <Field label="Admin Wallet" tip="The admin wallet funds all trading wallets and collects proceeds each lap. Must have enough SOL for distribution + Jito tips.">
          <div className="flex gap-2 mb-2">
            {(["generate", "import"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setAdminKeyMode(m)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${adminKeyMode === m ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {m === "generate" ? "Generate new" : "Import existing"}
              </button>
            ))}
          </div>
          {adminKeyMode === "generate" ? (
            <div className="flex items-center gap-2 p-2.5 rounded-md bg-primary/5 border border-primary/15 text-xs text-muted-foreground">
              <CheckCircle className="w-3.5 h-3.5 text-primary shrink-0" />
              A new keypair will be generated server-side. The admin public key is shown after the session starts. Fund it promptly.
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <div className="relative">
                <input
                  type={showPrivKey ? "text" : "password"}
                  value={adminPrivKey}
                  onChange={(e) => setAdminPrivKey(e.target.value)}
                  className={`${INPUT_CLS} pr-10`}
                  placeholder="Base58 private key…"
                />
                <button
                  type="button"
                  onClick={() => setShowPrivKey(!showPrivKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPrivKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <p className="text-xs text-muted-foreground">Public key is derived server-side. Never shared with third parties.</p>
              {preflightLoading && (
                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" /> Checking wallet balance...
                </p>
              )}
              {preflightResult && (
                <p className={`text-xs ${preflightResult.sufficient ? "text-buy" : "text-destructive"}`}>
                  Balance: {preflightResult.balanceSol.toFixed(4)} SOL (required {preflightResult.requiredSol.toFixed(4)} SOL)
                </p>
              )}
            </div>
          )}
        </Field>

        {/* Stealth settings */}
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <button
            type="button"
            onClick={() => setStealthOpen(!stealthOpen)}
            className="w-full px-4 py-3 flex items-center gap-2 hover:bg-secondary/20 transition-colors"
          >
            <Cpu className="w-3.5 h-3.5 text-primary" />
            <span className="text-sm font-semibold">Stealth Settings</span>
            <span className="text-sm text-muted-foreground ml-1">— funding jitter, timing, dust holders</span>
            <div className="ml-auto">
              {stealthOpen ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
            </div>
          </button>
          {stealthOpen && (
            <div className="px-4 pb-4 pt-2 border-t border-border">
              <div className="grid sm:grid-cols-3 gap-4">
                <div className="flex flex-col gap-1">
                  <Label tip="Randomises each wallet's funding amount by ±N%. Makes on-chain funding pattern organic.">Funding Jitter</Label>
                  <p className="text-sm font-mono font-semibold">±25%</p>
                  <p className="text-xs text-muted-foreground">Global setting</p>
                </div>
                <div className="flex flex-col gap-1">
                  <Label tip="Randomises lap duration by ±N%. Prevents bot fingerprinting via timing analysis.">Lap Jitter</Label>
                  <p className="text-sm font-mono font-semibold">±20%</p>
                  <p className="text-xs text-muted-foreground">Global setting</p>
                </div>
                <div className="flex flex-col gap-1">
                  <Label tip="Percentage of wallets left with small token balances between laps to simulate organic holders.">Dust Holders</Label>
                  <p className="text-sm font-mono font-semibold">5%</p>
                  <p className="text-xs text-muted-foreground">Global setting</p>
                </div>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Change defaults in{" "}
                <a href="/dashboard/settings" className="text-primary hover:underline">Settings → Advanced</a>
              </p>
            </div>
          )}
        </div>

        {/* Errors */}
        {startError && (
          <div className="flex items-center gap-2 p-3 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />{startError}
          </div>
        )}

        {/* Start button */}
        <button
          type="button"
          onClick={handleStart}
          disabled={!tokenCard || view === "starting" || preflightLoading}
          className="flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:pointer-events-none"
        >
          {view === "starting"
            ? <><Loader2 className="w-4 h-4 animate-spin" /> Starting…</>
            : <><PlayCircle className="w-4 h-4" /> Start Volume Bot</>}
        </button>
      </div>
    )
  }

  // ── Cockpit (State B) ────────────────────────────────────────────────────────
  const isRunning = activeSession?.status === "running"
  const isPaused = activeSession?.status === "paused"
  const tokenSymbol = activeSession?.symbol || "—"
  const tokenName = activeSession?.token || "—"
  const pairId = (sessionDetail as any)?.poolInfo?.poolId || activeSession?.tokenAddress || ""
  const dexUrl = pairId ? `https://dexscreener.com/solana/${pairId}?embed=1&theme=dark&trades=1` : ""
  const adminAddr = (sessionDetail as any)?.wallets?.[0]?.address || activeSession?.adminWallet || ""
  const lapTotal = (sessionDetail as any)?.lap || cpLap
  const graduated = (sessionDetail as any)?.poolInfo?.pumpStage === "graduated" || (sessionDetail as any)?.poolInfo?.poolType === "PumpSwap"
  const adminSol = walletBalances.find((w: any) => w.role === "admin")?.sol ?? null
  const lowBalance = adminSol !== null && adminSol < parseFloat(solAmount) * 0.5

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      {/* Header */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${isRunning ? "bg-buy animate-pulse" : isPaused ? "bg-yellow-400" : "bg-muted-foreground"}`} />
          <span className="text-base font-semibold">{tokenName}</span>
          <span className="text-sm text-muted-foreground font-mono">{tokenSymbol}</span>
          <span className={`text-sm px-1.5 py-0.5 rounded border font-medium ${activeSession?.strategy === "INCREASE_MAKERS_VOLUME" ? "text-primary bg-primary/10 border-primary/20" : "text-muted-foreground bg-muted/40 border-border"}`}>
            {activeSession?.strategy === "INCREASE_MAKERS_VOLUME" ? "Makers+Vol" : "Vol Only"}
          </span>
          {restartCount > 0 && (
            <span className="text-sm px-1.5 py-0.5 rounded border text-amber-400 bg-amber-400/10 border-amber-400/20 font-medium">
              Restart #{restartCount}
            </span>
          )}
        </div>
        <div className="ml-auto">
          <button
            onClick={() => { setActiveSession(null); setView("setup"); setTokenCard(null); setTokenAddress("") }}
            className="text-sm text-muted-foreground hover:text-foreground border border-border px-3 py-2 rounded-md transition-colors"
          >
            ← New session
          </button>
        </div>
      </div>

      {/* Graduation banner */}
      {graduated && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-400/10 border border-amber-400/20 text-sm text-amber-400 font-medium">
          <Flame className="w-3.5 h-3.5 shrink-0" />
          Token graduated to PumpSwap! Volume bot continues automatically on the new pool.
        </div>
      )}

      {/* Low balance warning */}
      {lowBalance && (
        <div className="flex items-center gap-2 p-3 rounded-lg bg-yellow-400/10 border border-yellow-400/20 text-sm text-yellow-400 font-medium">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          Admin wallet balance is low — bot will stop after this lap if not refunded.
          {adminAddr && (
            <button onClick={() => copy(adminAddr)} className="ml-auto flex items-center gap-1 hover:text-yellow-300 transition-colors">
              <Copy className="w-3 h-3" /> {truncate(adminAddr)}
            </button>
          )}
        </div>
      )}

      {/* Chart + side panel */}
      <div className="flex flex-col lg:flex-row gap-4">
        {/* DexScreener iframe (60%) */}
        <div className="lg:w-[60%] shrink-0">
          <div className="rounded-lg border border-border overflow-hidden h-[420px]">
            {dexUrl ? (
              <iframe src={dexUrl} className="w-full h-full border-0" title="DexScreener Chart" />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-card">
                <div className="text-center">
                  <BarChart3 className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                  <p className="text-xs text-muted-foreground">Chart loading…</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Side panel */}
        <div className="flex-1 flex flex-col gap-3">
          {/* Stats grid */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-lg border border-border bg-card text-center">
              <p className="text-xl font-bold font-mono">{lapTotal}</p>
              <p className="text-sm text-muted-foreground">Lap</p>
            </div>
            <div className="p-3 rounded-lg border border-border bg-card text-center">
              <p className={`text-xl font-bold font-mono ${cpPhase === "buy" ? "text-buy" : "text-sell"}`}>
                {cpPhase === "buy" ? "BUY" : "SELL"}
              </p>
              <p className="text-sm text-muted-foreground">Phase</p>
            </div>
            <div className="p-3 rounded-lg border border-border bg-card text-center">
              <p className="text-xl font-bold font-mono">{(activeSession?.totalVolumeSol || volumeSol).toFixed(2)}</p>
              <p className="text-sm text-muted-foreground">Volume (SOL)</p>
            </div>
            <div className="p-3 rounded-lg border border-border bg-card text-center">
              <p className="text-xl font-bold font-mono">{activeSession?.walletCount || 0}</p>
              <p className="text-sm text-muted-foreground">Wallets</p>
            </div>
          </div>

          {/* Controls */}
          <div className="flex flex-col gap-2 p-3 rounded-lg border border-border bg-card">
            <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Controls</p>
            <div className="flex flex-wrap gap-2">
              {isRunning ? (
                <button onClick={handlePause} disabled={actionLoading !== null} className="flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-yellow-400/30 bg-yellow-400/10 text-yellow-400 hover:bg-yellow-400/20 transition-colors font-medium disabled:opacity-50">
                  {actionLoading === "pause" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pause className="w-3.5 h-3.5" />} Pause
                </button>
              ) : isPaused ? (
                <button onClick={handleResume} disabled={actionLoading !== null} className="flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 transition-colors font-medium disabled:opacity-50">
                  {actionLoading === "resume" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlayCircle className="w-3.5 h-3.5" />} Resume
                </button>
              ) : null}
              <button onClick={handleStop} disabled={actionLoading !== null} className="flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-border bg-secondary text-muted-foreground hover:text-foreground transition-colors font-medium disabled:opacity-50">
                {actionLoading === "stop" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Square className="w-3.5 h-3.5" />} Stop
              </button>
              {!sellAllConfirm ? (
                <button onClick={() => setSellAllConfirm(true)} className="flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-sell/30 bg-sell/10 text-sell hover:bg-sell/20 transition-colors font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" /> Sell All
                </button>
              ) : (
                <div className="flex items-center gap-1.5 text-xs px-2 py-1.5 rounded-md border border-sell/30 bg-sell/10 text-sell">
                  <span className="font-medium">Confirm sell all?</span>
                  <button
                    onClick={handleSellAll}
                    disabled={sellAllLoading}
                    className="px-2 py-0.5 rounded bg-sell text-white hover:bg-sell/90 disabled:opacity-50 flex items-center gap-1"
                  >
                    {sellAllLoading && <Loader2 className="w-3 h-3 animate-spin" />} Confirm
                  </button>
                  <button onClick={() => setSellAllConfirm(false)} className="px-1.5 py-0.5 rounded border border-sell/30 hover:bg-sell/20">
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Distribute / Collect */}
          <div className="flex gap-2">
            <button onClick={handleDistribute} disabled={distributeLoading} className="flex-1 flex items-center justify-center gap-1.5 text-sm py-2.5 rounded-md border border-border bg-card hover:bg-secondary transition-colors disabled:opacity-50">
              {distributeLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Droplets className="w-3.5 h-3.5 text-primary" />}
              Distribute SOL
            </button>
            <button onClick={handleCollect} disabled={collectLoading} className="flex-1 flex items-center justify-center gap-1.5 text-sm py-2.5 rounded-md border border-border bg-card hover:bg-secondary transition-colors disabled:opacity-50">
              {collectLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wallet className="w-3.5 h-3.5 text-primary" />}
              Collect SOL
            </button>
          </div>
        </div>
      </div>

      {/* Swap log */}
      <div className="rounded-lg border border-border bg-card overflow-hidden">
        <div className="px-4 py-2.5 border-b border-border bg-secondary/20 flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-primary" />
          <span className="text-sm font-semibold">Live Swap Log</span>
          {isRunning && <span className="flex items-center gap-1 text-sm text-buy ml-auto"><span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" /> LIVE</span>}
        </div>
        <div className="px-4 py-2 max-h-36 overflow-y-auto">
          {sessionEvents.length === 0 ? (
            <p className="text-xs text-muted-foreground py-3 text-center">{isRunning ? "Waiting for swaps…" : "No swap events yet"}</p>
          ) : (
            sessionEvents.map((ev, i) => <SwapRow key={`${ev.tx}-${i}`} ev={ev} />)
          )}
        </div>
      </div>

      {/* Expandable: wallets, sweep, close */}
      <div className="rounded-lg border border-border bg-card overflow-hidden">
        <button
          type="button"
          onClick={() => { setWalletsOpen(!walletsOpen); if (!walletsOpen) loadWallets() }}
          className="w-full px-4 py-2.5 flex items-center gap-2 hover:bg-secondary/20 transition-colors"
        >
          <Wallet className="w-3.5 h-3.5 text-primary" />
          <span className="text-sm font-semibold">Wallet Balances &amp; Actions</span>
          {walletsOpen ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground ml-auto" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground ml-auto" />}
        </button>
        {walletsOpen && (
          <div className="border-t border-border">
            <div className="flex items-center justify-between px-4 py-2 border-b border-border/40">
              <p className="text-sm text-muted-foreground">{walletBalances.length} wallets</p>
              <button onClick={loadWallets} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors">
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto">
              {walletsLoading ? (
                <div className="flex items-center justify-center py-6"><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>
              ) : walletBalances.length === 0 ? (
                <p className="text-xs text-muted-foreground px-4 py-3">No wallet data. Click Refresh to load.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/20">
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">#</th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">Address</th>
                      <th className="px-3 py-2 text-right font-medium text-muted-foreground">SOL</th>
                      <th className="px-3 py-2 text-right font-medium text-muted-foreground">Tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {walletBalances.map((w: any) => (
                      <tr key={w.address} className="hover:bg-secondary/20 transition-colors">
                        <td className="px-3 py-1.5 font-mono">{w.number}</td>
                        <td className="px-3 py-1.5 font-mono text-muted-foreground">
                          <button onClick={() => copy(w.address)} className="hover:text-foreground transition-colors flex items-center gap-1">
                            {truncate(w.address, 6)} <Copy className="w-2.5 h-2.5" />
                          </button>
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">{w.sol?.toFixed(4) ?? "—"}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-muted-foreground">{w.tokens?.toFixed(0) ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="px-4 py-3 border-t border-border flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <p className="text-xs font-medium text-muted-foreground">Sweep SOL to address</p>
                <div className="flex gap-2">
                  <input
                    value={sweepTarget}
                    onChange={(e) => setSweepTarget(e.target.value)}
                    className={`${INPUT_CLS} flex-1 text-xs py-1.5`}
                    placeholder="Target wallet (blank = admin)"
                  />
                  <button
                    onClick={handleSweep}
                    disabled={sweepLoading}
                    className="shrink-0 px-3 py-1.5 rounded-md border border-border bg-secondary text-xs hover:bg-secondary/70 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {sweepLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />} Sweep
                  </button>
                </div>
              </div>
              {!closeConfirm ? (
                <button
                  onClick={() => setCloseConfirm(true)}
                  className="text-xs text-destructive border border-destructive/20 rounded-md px-3 py-1.5 hover:bg-destructive/10 transition-colors self-start"
                >
                  Close Session &amp; Burn Tokens
                </button>
              ) : (
                <div className="flex items-center gap-2 p-2.5 rounded-md bg-destructive/10 border border-destructive/20">
                  <AlertCircle className="w-3.5 h-3.5 text-destructive shrink-0" />
                  <p className="text-xs text-destructive flex-1">Burns all token accounts and sweeps SOL. Irreversible.</p>
                  <button
                    onClick={handleCloseAndBurn}
                    disabled={closeLoading}
                    className="text-xs bg-destructive text-destructive-foreground px-2.5 py-1 rounded hover:bg-destructive/90 flex items-center gap-1 disabled:opacity-50"
                  >
                    {closeLoading && <Loader2 className="w-3 h-3 animate-spin" />} Confirm
                  </button>
                  <button onClick={() => setCloseConfirm(false)} className="text-xs text-muted-foreground hover:text-foreground">Cancel</button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default function VolumeBotPage() {
  return (
    <Suspense>
      <VolumeBotPageInner />
    </Suspense>
  )
}
