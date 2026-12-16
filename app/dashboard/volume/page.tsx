"use client"

import { useState, useEffect, useRef, useCallback, Suspense } from "react"
import { useSearchParams } from "next/navigation"
import {
  PlayCircle, Pause, Square, ChevronDown, ChevronUp,
  Wallet, Activity, ArrowUpRight, ArrowDownRight, RefreshCw,
  Info, Loader2, Copy, CheckCircle, AlertTriangle, ExternalLink,
  Eye, EyeOff, Flame, AlertCircle, BarChart3, Cpu, Droplets,
  TrendingUp, Zap,
} from "lucide-react"
import { HelpTooltip, FIELD_HELP } from "@/lib/dashboard-help"
import * as api from "@/lib/api-client"
import { selectActiveTradingSession } from "@/lib/trading-session-selection"
import { toast } from "@/lib/components"
import type { SessionSummary, SessionDetail, SessionEvent, SwapEvent, LapEvent, FundingEvent } from "@/lib/types"


// ── Helpers ───────────────────────────────────────────────────────────────────
function truncate(addr: string, chars = 4) {
  if (!addr || addr.length < chars * 2 + 4) return addr
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`
}

// ── Tooltip ───────────────────────────────────────────────────────────────────
function Tip({ text, label }: { text: string; label?: string }) {
  return <HelpTooltip text={text} label={label} />
}

function Label({ children, tip }: { children: React.ReactNode; tip?: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-sm font-medium text-muted-foreground uppercase tracking-wide">{children}</span>
      {tip && <Tip text={tip} label={typeof children === "string" ? children : undefined} />}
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

function formatSessionElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, "0")
  return h ? `${h}:${String(m).padStart(2,"0")}:${sec}` : `${m}:${sec}`
}
function fmtCollection(n: number, precision = 4): string {
  return n.toLocaleString(undefined,{maximumFractionDigits:precision})
}
// Wallet balance from session-manager is already net of unpaid trade fees.
// Match the production 0.016 SOL transaction/rent reserve and 50-bps buy
// reserve when highlighting wallets below the user's refill trigger.
function availableBuySolFromSpendable(spendableSol: number): number {
  const lamports = Math.round(spendableSol * 1e9)
  if (!Number.isSafeInteger(lamports) || lamports <= 16_000_000) return 0
  return Number(((BigInt(lamports) - 16_000_000n) * 10_000n) / 10_050n) / 1e9
}
const INPUT_CLS = "bg-input border border-border rounded-md px-3 py-2 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors w-full"

const POOL_COLORS: Record<string, string> = {
  AMM: "text-cyan-400 bg-cyan-400/10 border-cyan-400/20",
  CLMM: "text-purple-400 bg-purple-400/10 border-purple-400/20",
  CPMM: "text-blue-400 bg-blue-400/10 border-blue-400/20",
  PumpSwap: "text-orange-400 bg-orange-400/10 border-orange-400/20",
  JUPITER: "text-emerald-400 bg-emerald-400/10 border-emerald-400/20",
  "bonding-curve": "text-amber-400 bg-amber-400/10 border-amber-400/20",
  OTHER: "text-muted-foreground bg-muted/40 border-border",
}

function PoolBadge({ type }: { type: string }) {
  return (
    <span className={`text-xs px-1.5 py-0.5 rounded border font-medium ${POOL_COLORS[type] || POOL_COLORS.OTHER}`}>
      {type === "bonding-curve" ? "Bonding Curve" : type === "JUPITER" ? "Jupiter Route (Quote Only)" : type === "PumpSwap" ? "PumpSwap" : `Raydium ${type}`}
    </span>
  )
}

function SwapRow({ ev, fresh }: { ev: SwapEvent; fresh?: boolean }) {
  const isBuy = ev.type === "buy"
  const ts = ev.ts
    ? new Date(ev.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
    : ""
  return (
    <div className={`flex items-center gap-2 sm:gap-2.5 py-1.5 border-b border-border/30 text-xs min-w-0 transition-all ${fresh ? "bg-primary/5" : ""}`}>
      <span className={`flex items-center gap-0.5 font-bold min-w-[42px] ${isBuy ? "text-buy" : "text-sell"}`}>
        {isBuy ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
        {isBuy ? "BUY" : "SELL"}
      </span>
      <span className="font-mono font-semibold truncate min-w-0" title={String(ev.amount)}>
        {ev.amount} {isBuy ? "SOL" : "tokens"}
      </span>
      {ev.wallet !== undefined && <span className="text-muted-foreground/70">W{ev.wallet}</span>}
      <div className="ml-auto flex items-center gap-2 shrink-0">
        {ts && <span className="hidden sm:inline text-muted-foreground/40 font-mono">{ts}</span>}
        {ev.tx && ev.tx.length > 10 && (
          <a
            href={`https://solscan.io/tx/${ev.tx}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-foreground/30 hover:text-primary transition-colors"
          >
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        )}
      </div>
    </div>
  )
}

interface TokenCard {
  name: string
  symbol: string
  address: string
  logoUrl?: string | null
  poolType: string
  poolId: string
  jupiterQuoteOnly?: boolean
  jupiterRouter?: string | null
  jupiterVenues?: string[]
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
  const [recoveryTermsAccepted, setRecoveryTermsAccepted] = useState(false)
  const [bootstrapping, setBootstrapping] = useState(true)
  const [activeSession, setActiveSession] = useState<SessionSummary | null>(null)
  const [sessionDetail, setSessionDetail] = useState<any | null>(null)
  const [sessionEvents, setSessionEvents] = useState<SwapEvent[]>([])
  const [cpLap, setCpLap] = useState(0)
  const [buyCount, setBuyCount] = useState(0)
  const [sellCount, setSellCount] = useState(0)
  const [clockNow,setClockNow] = useState(Date.now())
  const [currentProgress,setCurrentProgress] = useState<{stage:'trading'|'collecting';lap:number}|null>(null)
  const [lastCompletedLap,setLastCompletedLap] = useState<{lap:number;totalSolCollected:number;totalTokensCollected:number;ts:number}|null>(null)
  const [sellAllRequested,setSellAllRequested] = useState(false)
  const [autoTopUp,setAutoTopUp] = useState<SessionDetail['autoTopUp']>(undefined)
  const [autoTopUpLimit,setAutoTopUpLimit] = useState('0.5')
  const [autoTopUpTrigger,setAutoTopUpTrigger] = useState('')
  const [autoTopUpTarget,setAutoTopUpTarget] = useState('')
  const [autoTopUpSaving,setAutoTopUpSaving] = useState(false)
  const topUpInitializedFor = useRef<string | null>(null)
  // All hooks must precede the setup/starting conditional returns. Creating
  // this state only when entering the cockpit crashes the dashboard with
  // "Rendered more hooks than during the previous render."
  const [chartTab, setChartTab] = useState<"chart" | "trades">("chart")
  const [startingStep, setStartingStep] = useState(0) // 0=idle, 1=creating, 2=distributing, 3=launching
  const sseRef = useRef<EventSource | null>(null)

  // Setup form state
  const [tokenAddress, setTokenAddress] = useState("")
  const [tokenCard, setTokenCard] = useState<TokenCard | null>(null)
  const [lookupLoading, setLookupLoading] = useState(false)
  const [lookupError, setLookupError] = useState("")
  const [strategy, setStrategy] = useState<"INCREASE_HOLDERS" | "INCREASE_MAKERS_VOLUME" | "INCREASE_VOLUME_ONLY">("INCREASE_HOLDERS")
  const [walletCount, setWalletCount] = useState(20)
  const [solAmount, setSolAmount] = useState("1")
  const [adminKeyMode, setAdminKeyMode] = useState<"generate" | "import">("generate")
  const [adminPrivKey, setAdminPrivKey] = useState("")
  const [showPrivKey, setShowPrivKey] = useState(false)
  const [preflightLoading, setPreflightLoading] = useState(false)
  const [fundingQuote, setFundingQuote] = useState<Awaited<ReturnType<typeof api.walletPreflight>>["data"] | null>(null)
  const [fundingChecking, setFundingChecking] = useState(false)
  const [fundingError, setFundingError] = useState("")
  const [fundingRefresh, setFundingRefresh] = useState(0)
  // Generate wallet state
  const [genPubkey, setGenPubkey] = useState("")
  const [genPrivkey, setGenPrivkey] = useState("")
  const [genWalletProof, setGenWalletProof] = useState("")
  const [genKeySaved, setGenKeySaved] = useState(false)
  const [genKeyCopied, setGenKeyCopied] = useState(false)
  const [genAddrCopied, setGenAddrCopied] = useState(false)
  const [showGenKey, setShowGenKey] = useState(false)
  const [stealthOpen, setStealthOpen] = useState(false)
  const [startError, setStartError] = useState("")
  // A created session can hold funded child wallets even if the browser
  // loses the distribution acknowledgement. Keep its original ID visible.
  const [unreconciledSessionId, setUnreconciledSessionId] = useState<string | null>(null)

  const generateVolWallet = async () => {
    try {
      if(!recoveryTermsAccepted){toast('Authorize temporary-wallet recovery before generating a wallet','error');return}
      const result=await api.generatePlatformWallets('admin',1,recoveryTermsAccepted)
      const wallet=result.data?.wallets[0]
      if(!wallet?.platformProof)throw Error('Platform wallet proof missing')
      setGenPubkey(wallet.address)
      setGenPrivkey(wallet.privateKey)
      setGenWalletProof(wallet.platformProof)
      setGenKeySaved(false)
      setGenKeyCopied(false)
      setGenAddrCopied(false)
      setShowGenKey(false)
      setFundingQuote(null)
    }catch(e:any){toast(e?.message||'Wallet generation failed','error')}
  }

  // Refresh the exact read-only server funding quote for either wallet type.
  const fundingKey = adminKeyMode === "generate" ? genPrivkey : adminPrivKey.trim()
  const fundingAmount = Number(solAmount)
  useEffect(() => {
    setFundingQuote(null)
    setFundingError("")
    setFundingChecking(false)
    if (view !== "setup" || !fundingKey || !Number.isFinite(fundingAmount) || fundingAmount <= 0) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      if (cancelled) return
      setFundingChecking(true)
      try {
        const result = await api.walletPreflight(fundingKey, {solToDistribute: fundingAmount, walletCount, distributeTokens: false})
        if (cancelled) return
        setFundingQuote(result.data)
        setFundingError("")
      } catch {
        if (cancelled) return
        setFundingQuote(null)
        setFundingError("Funding could not be verified. Check the wallet details and try again.")
      } finally {
        if (!cancelled) {
          setFundingChecking(false)
          timer = setTimeout(check, 8000)
        }
      }
    }
    timer = setTimeout(check, 450)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [view, fundingKey, fundingAmount, walletCount, fundingRefresh])

  const formatFundingSol = (n: number) => n.toFixed(9).replace(/0+$/, "").replace(/\.$/, "") + " SOL"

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
  // Increment on EVERY edit, including clearing the token. A prior lookup
  // must never activate an old mint after the user has selected a new one.
  const lookupGeneration = useRef(0)
  const searchParams = useSearchParams()
  const requestedToken = searchParams.get("token")?.trim() || ""

  // A launch handoff must select its own mint, even if this page previously
  // displayed a different token. Never retain a stale lookup for another mint.
  useEffect(() => {
    if (!requestedToken || requestedToken === tokenAddress.trim()) return
    if (lookupTimeout.current) clearTimeout(lookupTimeout.current)
    const generation = ++lookupGeneration.current
    setTokenAddress(requestedToken)
    setTokenCard(null)
    setLookupError("")
    doLookup(requestedToken, generation)
  }, [requestedToken]) // eslint-disable-line react-hooks/exhaustive-deps

  // Load active session on mount
  useEffect(() => {
    let alive = true
    api.listSessions().then((res) => {
      if (!alive) return
      const sessions: SessionSummary[] = res.data || []
      const active = selectActiveTradingSession(sessions, requestedToken)
      if (active) {
        setActiveSession(active)
        setView("cockpit")
      } else if (requestedToken) {
        // An explicit token handoff must never switch to another token's bot.
        setActiveSession(null)
        setView("setup")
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
  }, [requestedToken])

  // Token lookup (debounced)
  const doLookup = useCallback(async (addr: string, generation: number) => {
    if (addr.length < 32) {
      if (generation === lookupGeneration.current) {
        setTokenCard(null); setLookupError(""); setLookupLoading(false)
      }
      return
    }
    setLookupLoading(true)
    setLookupError("")
    try {
      const res = await api.lookupToken(addr)
      if (generation !== lookupGeneration.current) return
      const d = res.data as any
      // Jupiter discovery can predate any direct pool index. A quote is
      // discovery only: the worker checks an executable route before readiness.
      const directReady = d.pool?.poolEligible === true && !!d.pool.poolId
      const jupiterQuoted = d.pool?.jupiterRouteAvailable === true &&
        typeof d.pool?.jupiterRouter === "string"
      if(d.pool?.routeEligible !== true || (!directReady && !jupiterQuoted)) {
        throw Error("No direct pool or Jupiter-quoted SOL market is currently available. No session was started.")
      }
      if(d.token?.address !== addr) {
        throw Error("Token lookup returned a different mint address. Recheck the token before creating a session.")
      }
      const isPumpFun = directReady && d.pool?.poolType === "PumpSwap"
      const jupiterOnly = !directReady && jupiterQuoted
      setTokenCard({
        name: d.token?.name || "",
        symbol: d.token?.symbol || "",
        address: d.token?.address || addr,
        logoUrl: d.token?.logoUrl,
        poolType: jupiterOnly ? "JUPITER" : d.pool?.poolType,
        poolId: directReady ? d.pool.poolId : "",
        jupiterQuoteOnly: jupiterOnly,
        jupiterRouter: jupiterQuoted ? d.pool.jupiterRouter : null,
        jupiterVenues: jupiterQuoted && Array.isArray(d.pool?.jupiterVenues)
          ? d.pool.jupiterVenues : [],
        priceUsd: d.pool?.priceUsd || "0",
        volume24h: d.pool?.volume24h || 0,
        liquidity: d.pool?.liquidity || 0,
        pairUrl: d.pool?.pairUrl || "",
        isPumpFun,
        bondingCurvePct: isPumpFun ? d.pool?.bondingCurvePct : undefined,
      })
    } catch (e: any) {
      if (generation === lookupGeneration.current) {
        setLookupError(e.message || "Token not found")
        setTokenCard(null)
      }
    } finally {
      if (generation === lookupGeneration.current) setLookupLoading(false)
    }
  }, [])

  const handleTokenInput = (val: string) => {
    const generation = ++lookupGeneration.current
    setTokenAddress(val)
    setTokenCard(null) // prevent starting with a token card for an old mint
    setLookupError("")
    if (lookupTimeout.current) clearTimeout(lookupTimeout.current)
    const normalized=val.trim()
    if (normalized.length < 32) {
      setLookupLoading(false)
      return
    }
    setLookupLoading(true)
    lookupTimeout.current = setTimeout(() => doLookup(normalized, generation), 600)
  }

  useEffect(() => {
    if (view !== "cockpit") return
    const timer=setInterval(()=>setClockNow(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[view,activeSession?.id])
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
          setSessionEvents((prev) => [swap, ...prev].slice(0, 80))
          if (swap.type === "buy") {
            setBuyCount((c) => c + 1)
          } else {
            setSellCount((c) => c + 1)
          }
        } else if (event.kind === "lap") {
          const lap = event.data as LapEvent
          setCpLap(lap.lap)
          setCurrentProgress(null)
          if (Number.isFinite(lap.totalSolCollected) && Number.isFinite(lap.totalTokensCollected)) {
            setLastCompletedLap({lap:lap.lap,totalSolCollected:lap.totalSolCollected,
              totalTokensCollected:lap.totalTokensCollected,ts:event.ts})
          }
        } else if (event.kind === "funding") {
          const notice = event.data as FundingEvent
          setAutoTopUp(prev => prev ? {
            ...prev,
            ...(notice.kind === 'refilled'
              ? { lastSuccess: notice, lastIssue: null }
              : { lastIssue: notice }),
          } : prev)
        } else if (event.kind === "progress") {
          const progress = event.data as {stage:'trading'|'collecting';lap:number}
          setCurrentProgress({stage:progress.stage,lap:progress.lap})
        } else if (event.kind === "status") {
          const d = event.data as any
          setActiveSession((s) => s ? { ...s, status: d.status === 'selling' ? 'stopping' : d.status } : s)
          if (d.status === 'completed') setSellAllRequested(false)
          // The worker's authoritative state change completes the control
          // transition even when a browser fetch is still draining. A stale
          // loading flag must never trap Pause/Resume/Stop disabled.
          if (['paused','running','stopping','completed','error'].includes(d.status))
            setActionLoading(null)
          // 202 Starting is not verified route readiness. Release the
          // duplicate-funding guard ONLY when the child reports running.
          if (d.status === "running") setUnreconciledSessionId(null)
        } else if (event.kind === "error") {
          const d = event.data as { message?: string; feeSettlementStatus?: string }
          // Only expose the verified fee-recovery message through the existing
          // toast. Do not surface arbitrary backend exception text in the UI.
          if (d.feeSettlementStatus === "unresolved") {
            toast(d.message || "Trade fee settlement requires reconciliation", "error")
          }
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
          setSessionDetail({ ...res.data, clockReceivedAtMs: Date.now() })
          const d = res.data as any
          if (d?.currentProgress !== undefined) setCurrentProgress(d.currentProgress)
          if (d?.lastCompletedLap !== undefined) setLastCompletedLap(d.lastCompletedLap)
          if (d?.autoTopUp !== undefined) {
            setAutoTopUp(d.autoTopUp)
            if (topUpInitializedFor.current !== activeSession.id) {
              topUpInitializedFor.current = activeSession.id
              setAutoTopUpLimit(String(d.autoTopUp.maxSessionSol ?? 0.5))
              setAutoTopUpTrigger(String(d.autoTopUp.refillBelowSol ?? ''))
              setAutoTopUpTarget(String(d.autoTopUp.refillToSol ?? d.autoTopUp.targetWalletSol ?? ''))
            }
          }
          if (d?.status === 'completed') setSellAllRequested(false)
          setActiveSession((s) => s ? { ...s, ...d } : d)
          // Status polling is the fallback when the live SSE event is missed.
          if (['paused','running','stopping','completed','error'].includes(d?.status))
            setActionLoading(null)
          if (d?.status === "running") setUnreconciledSessionId(null)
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
    if (unreconciledSessionId) {
      setStartError("The earlier session may already contain funded wallets. Reconcile it in Sessions or Recovery before creating another session.")
      return
    }
    if (!recoveryTermsAccepted) { setStartError("Accept the 12-hour archived-wallet recovery terms to continue."); return }
    if (adminKeyMode === "import" && !adminPrivKey.trim()) {
      setStartError("Enter admin wallet private key or choose Generate")
      return
    }
    setStartError("")

    // Auto-generate wallet if in generate mode and none exists yet
    let effectiveKey = adminKeyMode === "import" ? adminPrivKey.trim() : genPrivkey
    let effectiveProof=adminKeyMode==='generate'?genWalletProof:undefined
    if (adminKeyMode === "generate" && !effectiveKey) {
      try{
        const issued=await api.generatePlatformWallets('admin',1,recoveryTermsAccepted)
        const wallet=issued.data?.wallets[0]
        if(!wallet?.platformProof)throw Error('Platform wallet proof missing')
        setGenPubkey(wallet.address)
        setGenPrivkey(wallet.privateKey)
        setGenWalletProof(wallet.platformProof)
        effectiveKey=wallet.privateKey
        effectiveProof=wallet.platformProof
      }catch(e:any){
        setStartError(e?.message||'Unable to generate temporary wallet')
        return
      }
    }
    if(adminKeyMode==='generate'&&!effectiveProof){
      setStartError('Generate a new platform wallet before starting this temporary session.')
      return
    }
    const requestedSol = parseFloat(solAmount) || 1
    setPreflightLoading(true)
    try {
      // The server applies the same allocation fee and wallet funding reserves
      // as the actual distribution endpoint; no fixed +0.01 SOL estimate.
      const preflight = await api.walletPreflight(effectiveKey, {
        solToDistribute: requestedSol,
        walletCount,
        distributeTokens: false,
      })
      setFundingQuote(preflight.data)
      if (!preflight.data.sufficient) {
        setStartError(`Insufficient admin SOL: ${preflight.data.balanceSol.toFixed(4)} SOL — needs ${preflight.data.requiredSol.toFixed(4)} SOL. Fund the wallet and try again.`)
        return
      }
    } catch (e: any) {
      setStartError(e.message || "Unable to validate admin wallet balance")
      return
    } finally {
      setPreflightLoading(false)
    }

    setView("starting")
    setStartingStep(1)
    try {
      const createRes = await api.createSession({
        tokenAddress: tokenCard.address,
        tokenName: tokenCard.name,
        tokenSymbol: tokenCard.symbol,
        strategy,
        walletCount,
        adminKeyMode: "import",
        adminPrivateKey: effectiveKey,
        residualCustodyAccepted: recoveryTermsAccepted,
        temporaryRecoveryAccepted: recoveryTermsAccepted,
        adminWalletGeneratedForSession: adminKeyMode === 'generate',
        adminWalletProof: adminKeyMode === 'generate' ? effectiveProof : undefined,
        solToDistribute: parseFloat(solAmount) || 1,
        // A Jupiter-only quote is NOT a Raydium pool. Persist null rather
        // than manufacturing a pool ID/type that could misroute a worker.
        poolInfo: tokenCard.jupiterQuoteOnly ? null : {
          poolId: tokenCard.poolId,
          poolType: tokenCard.poolType === "bonding-curve" ? "PumpSwap" : tokenCard.poolType,
          baseMint: tokenCard.address,
          quoteMint: "So11111111111111111111111111111111111111112",
        },
      })
      const created = createRes.data as any
      const sessionId = created?.id || created?.sessionId
      if (!sessionId) throw new Error("Session created but no session ID returned")
      // Do not discard a session ID on a partial funding or start failure.
      setUnreconciledSessionId(sessionId)

      // Distribute admin SOL to trading wallets before starting the bot.
      // sessionRunner.ts calls dynamicTrade() directly with no pre-distribution,
      // so wallets would have 0 SOL and the bot would trade nothing.
      setStartingStep(2)
      try {
        await api.distributeCollect(sessionId, 'distribute')
      } catch (distErr: any) {
        throw new Error(`Distribution failed — check admin wallet balance. ${distErr.message}`)
      }

      setStartingStep(3)
      await api.startSession(sessionId)

      setActiveSession({
        id: sessionId,
        fileName: `${sessionId}_session.json`,
        token: tokenCard.name,
        symbol: tokenCard.symbol,
        tokenAddress: tokenCard.address,
        strategy,
        status: "starting", // worker readiness arrives via SSE or session polling
        walletCount,
        lap: 0,
        buys: 0,
        sells: 0,
        totalVolumeSol: 0,
        adminWallet: created?.adminWallet || "",
        startedAt: new Date().toISOString(),
        timestamp: new Date().toISOString(),
      })
      setCpLap(0); setSessionEvents([]); setBuyCount(0); setSellCount(0)
      setCurrentProgress(null); setLastCompletedLap(null); setSellAllRequested(false)
      // The server returns 202 for an unverified child. Preserve the original
      // session ID and its recovery fence until authoritative readiness.
      setView("cockpit")
    } catch (e: any) {
      setStartError(e.message || "Failed to start session")
      setView("setup")
      setStartingStep(0)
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
    finally { setActionLoading(null) }
  }
  const handleResume = async () => {
    if (!activeSession) return
    setActionLoading("resume")
    try {
      await api.resumeSession(activeSession.id)
      // Resume is pending until the child emits its authoritative running
      // event. The API deliberately returns 'starting' after SIGUSR2.
      setActiveSession((s) => s ? { ...s, status: "starting" } : s)
      toast("Resume requested — awaiting verified worker readiness", "success")
    } catch (e: any) { toast(e.message || "Failed to resume session", "error") }
    finally { setActionLoading(null) }
  }
  const handleStop = async () => {
    if (!activeSession) return
    setActionLoading("stop")
    try {
      await api.stopSession(activeSession.id)
      setActiveSession((s) => s ? { ...s, status: "stopping" } : s)
      toast("Stop requested — waiting for the session to finish and settle wallets", "success")
    } catch (e: any) { toast(e.message || "Failed to stop session", "error") }
    finally { setActionLoading(null) }
  }
  const handleSellAll = async () => {
    if (!activeSession) return
    setSellAllLoading(true)
    try {
      await api.sellAllSession(activeSession.id)
      setSellAllRequested(true)
      setActiveSession((s) => s ? { ...s, status: "stopping" } : s)
      toast("Sell All requested — awaiting transaction receipts and final balances", "success")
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
  const saveAutoTopUp = async (enabled: boolean) => {
    if (!activeSession || autoTopUpSaving) return
    const limit = Number(autoTopUpLimit)
    // OFF remains accessible even if the user left a partially edited field.
    const below = enabled ? Number(autoTopUpTrigger) : (autoTopUp?.refillBelowSol ?? 0)
    const target = enabled ? Number(autoTopUpTarget) : (autoTopUp?.refillToSol ?? 0)
    if (!Number.isFinite(limit) || limit <= 0 || limit > 1000) {
      toast('Enter a valid total refill budget in SOL', 'error')
      return
    }
    if (enabled && (
      !Number.isFinite(below) || below < 0.00002 ||
      !Number.isFinite(target) || target < 0.03 || target > 1000 ||
      below >= target - 0.016
    )) {
      toast('Set the refill target to at least 0.03 SOL and the trigger below the target minus 0.016 SOL for trading reserves', 'error')
      return
    }
    setAutoTopUpSaving(true)
    try {
      const res = await api.updateAutoTopUp(activeSession.id, enabled, limit,
        below > 0 ? below : undefined, target > 0 ? target : undefined)
      setAutoTopUp(res.data)
      setAutoTopUpTrigger(String(res.data.refillBelowSol))
      setAutoTopUpTarget(String(res.data.refillToSol))
      setAutoTopUpLimit(String(res.data.maxSessionSol))
    } catch (e: any) {
      toast(e?.message || 'Could not change Auto Top-Up settings', 'error')
    } finally {
      setAutoTopUpSaving(false)
    }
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
      const result = await api.closeAndBurnSession(activeSession.id)
      if (result.data?.dryRun || result.data?.noTransactionSubmitted)
        throw new Error('Preview only — no accounts closed and no SOL transferred.')
      toast("Empty token accounts closed; SOL recovered and wallet keys archived", "success")
      setCloseConfirm(false)
      setActiveSession(null)
      setView("setup")
    } catch (e: any) { toast(e.message || "Close & recover failed", "error") }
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
                poolType: d.pool?.poolType || "UNAVAILABLE",
                poolId: d.pool?.poolId || "",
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

  // ── Starting (State A½): multi-step launch progress ─────────────────────────
  if (view === "starting") {
    const LAUNCH_STEPS = [
      { id: 1, label: "Creating session" },
      { id: 2, label: "Distributing SOL to wallets" },
      { id: 3, label: "Starting volume bot" },
    ]
    return (
      <div className="p-4 sm:p-6 flex flex-col items-center justify-center gap-8 min-h-[60vh] max-w-sm mx-auto">
        {tokenCard && (
          <div className="text-center">
            {tokenCard.logoUrl && (
              <img src={tokenCard.logoUrl} alt={tokenCard.symbol} className="w-14 h-14 rounded-full mx-auto mb-3 ring-2 ring-primary/20" />
            )}
            <p className="text-base font-semibold">{tokenCard.name}</p>
            <p className="text-sm text-muted-foreground font-mono">{tokenCard.symbol} · {walletCount} wallets · {solAmount} SOL</p>
          </div>
        )}

        {/* Spinner ring */}
        <div className="relative w-16 h-16">
          <div className="absolute inset-0 rounded-full border-2 border-primary/20" />
          <div className="absolute inset-0 rounded-full border-2 border-t-primary animate-spin" />
          <div className="absolute inset-0 flex items-center justify-center">
            <Zap className="w-5 h-5 text-primary" />
          </div>
        </div>

        {/* Step list */}
        <div className="w-full flex flex-col gap-2.5">
          {LAUNCH_STEPS.map((s) => {
            const isDone = startingStep > s.id
            const isActive = startingStep === s.id
            return (
              <div
                key={s.id}
                className={`flex items-center gap-3 px-4 py-3 rounded-lg border transition-all ${
                  isDone    ? "border-buy/20 bg-buy/5" :
                  isActive  ? "border-primary/30 bg-primary/5" :
                              "border-border bg-card/40 opacity-40"
                }`}
              >
                <div className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${
                  isDone   ? "bg-buy text-white" :
                  isActive ? "bg-primary text-primary-foreground" :
                             "bg-muted text-muted-foreground"
                }`}>
                  {isDone ? <CheckCircle className="w-3.5 h-3.5" /> : s.id}
                </div>
                <span className={`text-sm font-medium flex-1 ${isDone ? "text-muted-foreground" : isActive ? "text-foreground" : "text-muted-foreground"}`}>
                  {s.label}
                </span>
                {isActive && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />}
                {isDone   && <CheckCircle className="w-3.5 h-3.5 text-buy" />}
              </div>
            )
          })}
        </div>

        <p className="text-xs text-muted-foreground text-center max-w-xs">
          Please don't close this tab — your wallets are being funded on-chain
        </p>
      </div>
    )
  }

  // ── Setup (State A) ─────────────────────────────────────────────────────────
  if (view === "setup") {
    return (
      <div className="p-4 sm:p-6 flex flex-col gap-5 w-full max-w-[1440px] mx-auto">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Volume Bot Setup</h1>
          <p className="text-sm text-muted-foreground mt-1">Configure a session for an existing Solana token. Review the funding requirement before starting.</p>
        </div>

        <div data-testid="volume-setup-layout" className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] gap-5 items-start">
        <div data-testid="volume-setup-fields" className="min-w-0 flex flex-col gap-4">
        {/* Token input */}
        <section aria-label="Select token" className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2"><span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-primary/10 text-primary text-xs font-semibold">1</span><h2 className="font-semibold text-sm">Select a Token</h2></div>
        <div className="flex flex-col gap-2">
          <Label>Token mint address</Label>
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
            {tokenCard.jupiterQuoteOnly && (
              <div role="status" className="border-t border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-xs text-muted-foreground">
                Jupiter market quote detected{tokenCard.jupiterRouter ? " via " + tokenCard.jupiterRouter : ""}.
                {tokenCard.jupiterVenues?.length ? " Venues: " + tokenCard.jupiterVenues.join(", ") + "." : ""}
                {" "}This is read-only market discovery, not a guaranteed executable trade;
                the worker must independently verify an approved route before it reports ready.
              </div>
            )}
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

        </section>
        {/* Strategy */}
        <section aria-label="Session configuration" className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2"><span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-primary/10 text-primary text-xs font-semibold">2</span><h2 className="font-semibold text-sm">Session Configuration</h2></div>
        <Field label="Strategy" tip="Choose how the wallet fleet operates each lap. Holders+Makers+Volume is the recommended default — it builds all three metrics simultaneously.">
          <div className="grid grid-cols-1 gap-2">
            {([
              {
                id: "INCREASE_HOLDERS" as const,
                title: "Holders + Makers + Volume",
                tag: "Recommended",
                tagColor: "bg-primary/15 text-primary",
                desc: "Every wallet buys, sells most of its position, and leaves a tiny dust balance on-chain. Each lap retires N permanent holders. Holder count compounds every lap. Most effective for social proof.",
              },
              {
                id: "INCREASE_MAKERS_VOLUME" as const,
                title: "Makers + Volume",
                tag: null,
                tagColor: "",
                desc: "Wallet fleet recycled each lap — every wallet registers as a unique maker permanently. Best for rapidly growing maker count and chart volume without the holder overhead.",
              },
              {
                id: "INCREASE_VOLUME_ONLY" as const,
                title: "Volume Only",
                tag: null,
                tagColor: "",
                desc: "Wallets loop continuously without recycling. Maximum raw SOL volume per unit of time. Fewer unique makers, no holder accumulation.",
              },
            ]).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStrategy(s.id)}
                className={`p-3 rounded-lg border text-left transition-colors ${
                  strategy === s.id ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/20"
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <p className="text-xs font-semibold">{s.title}</p>
                  {s.tag && (
                    <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${s.tagColor}`}>{s.tag}</span>
                  )}
                  {strategy === s.id && <div className="w-1.5 h-1.5 rounded-full bg-primary ml-auto shrink-0" />}
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{s.desc}</p>
              </button>
            ))}
          </div>
        </Field>

        </section>
        {/* Wallet count */}
        <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-5">
          <div className="flex items-center gap-2"><span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-primary/10 text-primary text-xs font-semibold">3</span><h2 className="text-sm font-semibold">Trading Wallets & Funding</h2></div>
          <p className="text-sm text-muted-foreground -mt-2">Select the number of wallets and the total SOL to allocate. Trading wallets are created and funded automatically when the session starts.</p>
        <Field label="Wallet Count" tip="Number of trading wallets per lap. More wallets = more unique makers on DexScreener. Each wallet is a separate on-chain address.">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {[10, 20, 30, 50, 75, 100].map((n) => (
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
        <Field label="Total SOL to Allocate" tip="SOL allocated across trading wallets, before the separately calculated distribution fee and funding reserves.">
          <div className="flex items-center gap-3">
            <input
              type="number" min={0.1} step={0.1} value={solAmount}
              onChange={(e) => setSolAmount(e.target.value)}
              className="w-32 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors"
            />
            <span className="text-sm text-muted-foreground">SOL</span>
          </div>
        </Field>

        </div>
        <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-4">
          <div className="flex items-center gap-2"><span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-primary/10 text-primary text-xs font-semibold">4</span><h2 className="text-sm font-semibold">Admin Wallet</h2><HelpTooltip label="Admin Wallet" text="The wallet used to fund the session and collect remaining assets. Generate a temporary wallet or import one you control." /></div>
          <p className="text-sm text-muted-foreground -mt-2">Use a new temporary wallet or a wallet you already own.</p>
        <label className="flex items-start gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={recoveryTermsAccepted}
            onChange={e => setRecoveryTermsAccepted(e.target.checked)}
            className="mt-0.5 accent-primary" />
          <span>I authorize recovery of remaining assets from platform-generated temporary wallets, including generated admin, trading, and unassigned wallets, to the designated recovery custody wallet after their 12-hour expiry. Imported wallets are excluded. Recovered funds remain mine to claim.</span>
        </label>
        {/* Admin wallet */}
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            {(["generate", "import"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setAdminKeyMode(m)}
                aria-pressed={adminKeyMode === m}
                className={`px-3 py-2.5 rounded-md text-sm font-medium border transition-colors ${adminKeyMode === m ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
              >
                {m === "generate" ? "Generate New Wallet" : "Import Existing Wallet"}
              </button>
            ))}
          </div>
          {adminKeyMode === "generate" ? (
            <div className="flex flex-col gap-3">
              {!genPubkey ? (
                <>
                  <div className="p-3 rounded-md bg-background border border-border flex flex-col gap-2">
                    <p className="text-xs font-semibold">New temporary admin wallet</p>
                    <p className="text-xs text-muted-foreground leading-relaxed">Generate a temporary wallet, save its private key, then copy the public address to send SOL from your own wallet.</p>
                  </div>
                  <button type="button" onClick={generateVolWallet}
                    className="flex items-center justify-center gap-2 w-full sm:w-fit px-4 py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
                    <RefreshCw className="w-3.5 h-3.5" /> Generate Wallet
                  </button>
                </>
              ) : (
                <div className="flex flex-col gap-2">
                  {/* Address */}
                  <div className="rounded-md border border-border bg-background p-3 flex flex-col gap-2">
                    <p className="text-sm font-semibold">Wallet address — send SOL here</p>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-mono break-all flex-1 min-w-0 text-foreground">{genPubkey}</span>
                      <button type="button" onClick={() => { navigator.clipboard.writeText(genPubkey); setGenAddrCopied(true); setTimeout(() => setGenAddrCopied(false), 2000) }}
                        className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                        {genAddrCopied ? <CheckCircle className="w-3.5 h-3.5 text-buy" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                      <a href={`https://solscan.io/account/${genPubkey}`} target="_blank" rel="noopener noreferrer"
                        className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                  {/* Private key */}
                  <div className="rounded-md border border-amber/20 bg-amber/5 p-3 flex flex-col gap-2">
                    <p className="text-sm font-semibold text-amber">Private key — save this now</p>
                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-mono break-all flex-1 ${showGenKey ? "text-foreground" : "blur-sm select-none"}`}>{genPrivkey}</span>
                      <button type="button" onClick={() => setShowGenKey(!showGenKey)} className="shrink-0 text-muted-foreground hover:text-foreground">
                        {showGenKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      <button type="button" onClick={() => { navigator.clipboard.writeText(genPrivkey); setGenKeyCopied(true); setTimeout(() => setGenKeyCopied(false), 2000) }}
                        className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                        {genKeyCopied ? <CheckCircle className="w-3.5 h-3.5 text-buy" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={genKeySaved} onChange={(e) => setGenKeySaved(e.target.checked)} className="accent-primary w-3.5 h-3.5" />
                      <span className="text-sm font-medium">I have saved my private key</span>
                    </label>
                  </div>
                  <button type="button" onClick={generateVolWallet}
                    className="flex items-center gap-1.5 w-fit text-xs text-muted-foreground hover:text-foreground transition-colors">
                    <RefreshCw className="w-3 h-3" /> Generate a different wallet
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <div className="relative">
                <input
                  type={showPrivKey ? "text" : "password"}
                  value={adminPrivKey}
                  onChange={(e) => setAdminPrivKey(e.target.value)}
                  className={`${INPUT_CLS} pr-10`}
                  aria-label="Admin wallet private key"
                  placeholder="Enter your existing wallet private key"
                />
                <button
                  type="button"
                  onClick={() => setShowPrivKey(!showPrivKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPrivKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          )}
        </div>
        </div>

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

        </div>
        <aside data-testid="volume-funding-panel" className="min-w-0 flex flex-col gap-3 xl:sticky xl:top-4">
        <section aria-label="Funding Summary" className="rounded-lg border border-border bg-card p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2"><span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-primary/10 text-primary text-xs font-semibold">5</span><h2 className="text-base font-semibold">Funding Summary</h2><HelpTooltip label="Funding Summary" text="The server calculates the initial distribution budget. Later transaction fees are separate." /></div>
            <button type="button" onClick={() => setFundingRefresh(n => n + 1)} disabled={!fundingKey || fundingChecking} className="flex items-center gap-1 text-xs text-primary disabled:opacity-50"><RefreshCw className={`w-3.5 h-3.5 ${fundingChecking ? "animate-spin" : ""}`} /> Refresh</button>
          </div>
          <dl className="grid grid-cols-2 gap-y-2 gap-x-3 text-sm">
            <dt className="text-muted-foreground">Admin wallet</dt><dd className="text-right font-medium">{adminKeyMode === "generate" ? (genPubkey ? "Generated wallet" : "Not generated") : (fundingKey ? "Imported wallet" : "Not imported")}</dd>
            <dt className="text-muted-foreground">Trading wallets</dt><dd className="text-right font-mono">{walletCount}</dd>
            <dt className="text-muted-foreground">SOL to allocate</dt><dd className="text-right font-mono">{Number.isFinite(fundingAmount) && fundingAmount > 0 ? formatFundingSol(fundingAmount) : "—"}</dd>
            <dt className="text-muted-foreground">Distribution fee</dt><dd className="text-right font-mono">{fundingQuote?.distributionBudget ? formatFundingSol(fundingQuote.distributionBudget.feeLamports / 1e9) : "—"}</dd>
            <dt className="text-muted-foreground">Funding reserves</dt><dd className="text-right font-mono">{fundingQuote?.distributionBudget ? formatFundingSol((fundingQuote.distributionBudget.txFeeBufferLamports + fundingQuote.distributionBudget.tokenAtaReserveLamports) / 1e9) : "—"}</dd>
          </dl>
          <div className="rounded-lg border border-border bg-background p-3 flex flex-col gap-3">
            <div className="flex flex-col gap-1"><span className="text-xs text-muted-foreground">Total SOL required</span><span data-testid="funding-required" className="text-xl font-semibold font-mono break-all">{fundingQuote ? formatFundingSol(fundingQuote.requiredSol) : "—"}</span></div>
            <div className="flex items-start justify-between gap-2 border-t border-border pt-3"><span className="text-sm text-muted-foreground">Current wallet balance</span><span data-testid="funding-balance" className="text-right font-mono text-sm break-all">{fundingQuote ? formatFundingSol(fundingQuote.balanceSol) : "—"}</span></div>
            <div className="flex items-start justify-between gap-2"><span className="text-sm font-semibold">Additional SOL needed</span><span data-testid="funding-shortfall" className={`text-right font-mono font-semibold text-sm break-all ${fundingQuote && !fundingQuote.sufficient ? "text-amber-400" : ""}`}>{fundingQuote ? formatFundingSol(Math.max(0, Math.round(fundingQuote.requiredSol * 1e9) - Math.round(fundingQuote.balanceSol * 1e9)) / 1e9) : "—"}</span></div>
          </div>
          <div role="status" className={`rounded-md border p-3 text-sm ${fundingQuote?.sufficient && !fundingChecking ? "border-buy/30 bg-buy/5 text-buy" : "border-border bg-background text-muted-foreground"}`}>
            {!fundingKey ? "Generate or import an admin wallet to check funding." : fundingChecking ? "Checking wallet balance and funding requirement…" : fundingError ? fundingError : fundingQuote?.sufficient ? "Funding verified. Your wallet has enough SOL for the initial distribution." : fundingQuote ? "Send the additional SOL to your admin wallet. The balance updates automatically." : "Waiting for a valid funding amount."}
          </div>
          <p className="text-xs text-muted-foreground">Funding is checked again when you start. No SOL is transferred by this summary.</p>
        </section>

        {/* Errors */}
        {startError && (
          <div className="flex items-center gap-2 p-3 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />{startError}
          </div>
        )}

        {unreconciledSessionId && (
          <div role="alert" className="p-3 rounded-md border border-destructive/40 bg-destructive/10 text-sm flex flex-col gap-2">
            <p className="font-semibold text-destructive">Existing session requires reconciliation</p>
            <p className="text-muted-foreground">
              Session <span className="font-mono break-all">{unreconciledSessionId}</span> was created, but funding or worker readiness was not confirmed.
              Some child wallets may already hold funds. Do not create or fund replacement wallets until the original receipts and balances are checked.
            </p>
            <div className="flex flex-wrap gap-3">
              <a href="/dashboard/sessions" className="underline text-primary">Open original session</a>
              <a href="/dashboard/recover" className="underline text-primary">Open fund recovery</a>
            </div>
          </div>
        )}

        {/* Launch summary */}
        {tokenCard && (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2.5 rounded-md bg-secondary/40 border border-border text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">{tokenCard.symbol}</span>
            <span className="text-border">·</span>
            <span>{strategy === "INCREASE_HOLDERS" ? "Holders + Makers + Volume" : strategy === "INCREASE_MAKERS_VOLUME" ? "Makers + Volume" : "Volume Only"}</span>
            <span className="text-border">·</span>
            <span>{walletCount} wallets</span>
            <span className="text-border">·</span>
            <span>{solAmount} SOL</span>
            {adminKeyMode === "generate" && genPubkey && (
              <>
                <span className="text-border">·</span>
                <span className="font-mono">{genPubkey.slice(0, 6)}…{genPubkey.slice(-4)}</span>
              </>
            )}
          </div>
        )}


        {/* Start button */}
        <button
          type="button"
          onClick={handleStart}
          disabled={
            !tokenCard ||
            preflightLoading ||
            !!unreconciledSessionId
          }
          className="flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:pointer-events-none"
        >
          <PlayCircle className="w-4 h-4" /> Start Volume Bot
        </button>
        </aside>
        </div>
      </div>
    )
  }

  // ── Cockpit (State B) ────────────────────────────────────────────────────────
  const isStarting = activeSession?.status === "starting"
  const isRunning = activeSession?.status === "running"
  const isPaused = activeSession?.status === "paused"
  const needsCustodyReview = isStarting ||
    activeSession?.status === "stopping" ||
    activeSession?.status === "error"
  const tokenSymbol = activeSession?.symbol || "—"
  const tokenName = activeSession?.token || "—"
  const pairId = (sessionDetail as any)?.poolInfo?.poolId || activeSession?.tokenAddress || ""
  // Chart tab: clean price chart. Trades tab: live trades panel.
  const dexUrlChart  = pairId ? `https://dexscreener.com/solana/${pairId}?embed=1&theme=dark` : ""
  const dexUrlTrades = pairId ? `https://dexscreener.com/solana/${pairId}?embed=1&theme=dark&trades=1` : ""
  // Keep the old name so nothing else breaks
  const dexUrl = dexUrlChart
  const dexExternal = pairId ? `https://dexscreener.com/solana/${pairId}` : "https://dexscreener.com"
  const adminAddr = activeSession?.adminWallet || (sessionDetail as any)?.adminWallet || ""
  const lapTotal = (sessionDetail as any)?.lap || cpLap
  const graduated = (sessionDetail as any)?.poolInfo?.pumpStage === "graduated" || (sessionDetail as any)?.poolInfo?.poolType === "PumpSwap"
  const adminSol = walletBalances.find((w: any) => w.role === "admin")?.sol ?? null
  const clockData=sessionDetail as any
  const elapsedBase=clockData?.elapsedTradingMs ?? 0
  const elapsedSincePoll=clockData?.clockRunning &&
    !['paused','completed','error'].includes(activeSession?.status || '')
    ? Math.max(0,clockNow-(clockData?.clockReceivedAtMs||clockNow)) : 0
  const sessionClock=formatSessionElapsed(elapsedBase+elapsedSincePoll)
  const displayedLap=currentProgress?.lap||lapTotal||1
  const activityLabel=sellAllRequested&&activeSession?.status==='stopping'?'Selling remaining tokens…'
    :activeSession?.status==='stopping'?'Finishing and collecting funds…'
    :currentProgress?.stage==='collecting'?`Lap ${displayedLap}: Collecting funds…`
    :isPaused?'Trading paused':isStarting?'Starting trading worker…'
    :isRunning?`Lap ${displayedLap}: Trading in progress`
    :activeSession?.status==='completed'?'Session completed':'Session activity'
  const tradingWalletSol = walletBalances
    .filter((w: any) => w.role === 'trading')
    .reduce((sum: number, w: any) => sum + (Number.isFinite(w.sol) ? w.sol : 0), 0)
  const nextFundingNeed = (autoTopUp?.targetWalletSol ?? 0) + 0.02
  const lowBalance = adminSol !== null && nextFundingNeed > 0.02 && adminSol < nextFundingNeed
  const activeTopUpIssue = autoTopUp?.enabled && autoTopUp.lastIssue &&
    (autoTopUp.lastIssue.kind === 'verifying' || Date.now() - autoTopUp.lastIssue.ts < 90_000)
    ? autoTopUp.lastIssue : null

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      {/* Header */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${isRunning ? "bg-buy animate-pulse" : isStarting ? "bg-yellow-400 animate-pulse" : isPaused ? "bg-yellow-400" : "bg-muted-foreground"}`} />
          <span className="text-base font-semibold">{tokenName}</span>
          <span className="text-sm text-muted-foreground font-mono">{tokenSymbol}</span>
          <span className={`text-sm px-1.5 py-0.5 rounded border font-medium ${
            activeSession?.strategy === "INCREASE_HOLDERS" ? "text-primary bg-primary/10 border-primary/20"
            : activeSession?.strategy === "INCREASE_MAKERS_VOLUME" ? "text-primary bg-primary/10 border-primary/20"
            : "text-muted-foreground bg-muted/40 border-border"
          }`}>
            {activeSession?.strategy === "INCREASE_HOLDERS" ? "Holders+Makers+Vol" : activeSession?.strategy === "INCREASE_MAKERS_VOLUME" ? "Makers+Vol" : "Vol Only"}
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
            disabled={needsCustodyReview}
            title={needsCustodyReview ? "Reconcile the original session before creating another" : "Create a new session"}
            className="text-sm text-muted-foreground hover:text-foreground border border-border px-3 py-2 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {needsCustodyReview ? "Resolve session first" : "← New session"}
          </button>
        </div>
      </div>

      {isStarting && (
        <div role="status" className="rounded-lg border border-yellow-400/30 bg-yellow-400/10 px-3 py-2 text-sm text-yellow-400">
          Worker starting — verifying wallet inventory, transaction journals, and a fresh approved market route. Trading is not yet confirmed ready.
        </div>
      )}

      {(activeSession?.status === "error" || activeSession?.status === "stopping") && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-3 text-sm">
          <p className="font-semibold">Existing session needs custody reconciliation</p>
          <p className="mt-1 text-muted-foreground">
            Session <span className="font-mono break-all">{activeSession?.id}</span> has not been confirmed fully settled.
            Review its original transaction receipts and wallet balances before creating another session.
          </p>
          <div className="flex gap-4 mt-2">
            <a className="text-primary underline" href="/dashboard/sessions">Original session</a>
            <a className="text-primary underline" href="/dashboard/recover">Fund recovery</a>
          </div>
        </div>
      )}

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
          {autoTopUp?.enabled
            ? 'Admin SOL is low — automatic wallet refills may be unavailable.'
            : 'Admin SOL is low — next lap funding may require more SOL.'}
          {adminAddr && (
            <button onClick={() => copy(adminAddr)} className="ml-auto flex items-center gap-1 hover:text-yellow-300 transition-colors">
              <Copy className="w-3 h-3" /> {truncate(adminAddr)}
            </button>
          )}
        </div>
      )}

      {/* Chart + side panel */}
      <div className="flex flex-col lg:flex-row gap-4">
        {/* DexScreener tabbed panel (60%) */}
        <div className="lg:w-[60%] min-w-0 shrink-0 flex flex-col">
          {/* Tab bar */}
          <div className="flex items-center gap-0 border border-border rounded-t-lg overflow-hidden bg-card/60 shrink-0">
            <button
              type="button"
              onClick={() => setChartTab("chart")}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-r border-border transition-colors ${
                chartTab === "chart"
                  ? "bg-background text-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Chart
              {chartTab === "chart" && (
                <span className="w-1 h-1 rounded-full bg-primary ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setChartTab("trades")}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-r border-border transition-colors ${
                chartTab === "trades"
                  ? "bg-background text-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              Live Trades
              {isRunning && chartTab !== "trades" && (
                <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse ml-0.5" />
              )}
              {chartTab === "trades" && (
                <span className="w-1 h-1 rounded-full bg-primary ml-0.5" />
              )}
            </button>
            <div className="flex-1" />
            {/* Token badge */}
            {tokenSymbol && tokenSymbol !== "—" && (
              <span className="hidden sm:flex items-center gap-1.5 px-3 text-[10px] font-mono text-muted-foreground/60 border-l border-border py-2.5">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isRunning ? "bg-buy animate-pulse" : isPaused ? "bg-yellow-400" : "bg-muted-foreground/40"}`} />
                {tokenSymbol}/SOL
              </span>
            )}
            {/* Open on DexScreener */}
            <a
              href={dexExternal}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-2.5 text-xs text-muted-foreground hover:text-primary transition-colors border-l border-border font-medium shrink-0"
              title="Open on DexScreener"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">DexScreener</span>
            </a>
          </div>

          {/* Iframe container — both iframes stay mounted, tab switches via CSS */}
          <div className="relative rounded-b-lg border-x border-b border-border overflow-hidden h-[290px] sm:h-[380px] lg:h-[480px] bg-card">
            {/* Chart tab iframe */}
            <div className={`absolute inset-0 transition-opacity duration-150 ${chartTab === "chart" ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`}>
              {dexUrlChart ? (
                <iframe
                  src={dexUrlChart}
                  className="w-full h-full border-0"
                  title="DexScreener Price Chart"
                  loading="lazy"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-card">
                  <BarChart3 className="w-8 h-8 text-muted-foreground/40" />
                  <div className="text-center">
                    <p className="text-sm font-medium text-muted-foreground">Chart loading</p>
                    <p className="text-xs text-muted-foreground/60 mt-1">Waiting for pool data…</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin text-muted-foreground/40" />
                    <span className="text-[10px] text-muted-foreground/40 font-mono">syncing…</span>
                  </div>
                </div>
              )}
            </div>

            {/* Trades tab iframe */}
            <div className={`absolute inset-0 transition-opacity duration-150 ${chartTab === "trades" ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`}>
              {dexUrlTrades ? (
                <iframe
                  src={dexUrlTrades}
                  className="w-full h-full border-0"
                  title="DexScreener Live Trades"
                  loading="lazy"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-card">
                  <Activity className="w-8 h-8 text-muted-foreground/40" />
                  <div className="text-center">
                    <p className="text-sm font-medium text-muted-foreground">Live trades</p>
                    <p className="text-xs text-muted-foreground/60 mt-1">Waiting for pool data…</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin text-muted-foreground/40" />
                    <span className="text-[10px] text-muted-foreground/40 font-mono">syncing…</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Side panel */}
        <div className="flex-1 min-w-0 flex flex-col gap-3">
          {/* Verified session state, not inferred from most recent trade. */}
          <div className="rounded-lg border border-border bg-card/80 p-3 flex items-center gap-3 min-w-0">
            <span className={`w-2.5 h-2.5 shrink-0 rounded-full ${isRunning?"bg-buy animate-pulse":isPaused?"bg-amber-400":"bg-muted-foreground"}`}/>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-xs tracking-wide uppercase">
                {isRunning?'TRADING · RUNNING':isPaused?'PAUSED':isStarting?'STARTING':
                  activeSession?.status==='stopping'?'FINISHING':
                  activeSession?.status==='completed'?'COMPLETED':'SESSION'}
              </p>
              <p className="text-xs text-muted-foreground mt-1">Lap {displayedLap} · {Math.max(activeSession?.buys ?? 0,buyCount)} buys · {Math.max(activeSession?.sells ?? 0,sellCount)} sells</p>
            </div>
          </div>
          {/* Stats share the same label/value baselines on desktop and mobile. */}
          <div className="grid grid-cols-2 gap-2">
            <div data-testid="session-stat-card" className="p-3 min-h-[80px] rounded-lg border border-border bg-card/80 flex flex-col gap-1 min-w-0">
              <p data-testid="session-stat-label" className="h-4 flex items-center gap-1 text-[11px] leading-4 text-muted-foreground uppercase tracking-wide">Session Time <HelpTooltip compact label="Session Time" text={FIELD_HELP["Session Time"]} /></p>
              <p data-testid="session-stat-value" aria-label="Session elapsed time" className="mt-1 text-lg leading-6 font-mono font-bold tabular-nums whitespace-nowrap">{sessionClock}</p>
            </div>
            <div data-testid="session-stat-card" className="p-3 min-h-[80px] rounded-lg border border-border bg-card/80 flex flex-col gap-1 min-w-0">
              <p data-testid="session-stat-label" className="h-4 flex items-center gap-1 text-[11px] leading-4 text-muted-foreground uppercase tracking-wide">
                <Wallet className="w-3 h-3 shrink-0" /> Wallets <HelpTooltip compact label="Wallets" text={FIELD_HELP.Wallets} />
              </p>
              <p data-testid="session-stat-value" className="mt-1 text-lg leading-6 font-mono font-bold tabular-nums">
                {activeSession?.walletCount || 0}
                <span className="text-xs text-muted-foreground ml-1 font-normal">active</span>
              </p>
            </div>
            <div data-testid="session-stat-card" className="p-3 min-h-[80px] rounded-lg border border-buy/20 bg-buy/5 flex flex-col gap-1 min-w-0">
              <p data-testid="session-stat-label" className="h-4 flex items-center gap-1 text-[11px] leading-4 text-muted-foreground uppercase tracking-wide">
                <ArrowUpRight className="w-3 h-3 shrink-0 text-buy" /> Buys <HelpTooltip compact label="Buys" text={FIELD_HELP.Buys} />
              </p>
              <p data-testid="session-stat-value" className="mt-1 text-lg leading-6 font-mono font-bold tabular-nums text-buy">{Math.max(activeSession?.buys ?? 0,buyCount)}</p>
            </div>
            <div data-testid="session-stat-card" className="p-3 min-h-[80px] rounded-lg border border-sell/20 bg-sell/5 flex flex-col gap-1 min-w-0">
              <p data-testid="session-stat-label" className="h-4 flex items-center gap-1 text-[11px] leading-4 text-muted-foreground uppercase tracking-wide">
                <ArrowDownRight className="w-3 h-3 shrink-0 text-sell" /> Sells <HelpTooltip compact label="Sells" text={FIELD_HELP.Sells} />
              </p>
              <p data-testid="session-stat-value" className="mt-1 text-lg leading-6 font-mono font-bold tabular-nums text-sell">{Math.max(activeSession?.sells ?? 0,sellCount)}</p>
            </div>
          </div>

          {/* Milestones are shown here; individual trades remain in the feed. */}
          <div className="rounded-lg border border-border bg-card/80 p-3 min-w-0" aria-live="polite">
            <p className="text-[11px] text-muted-foreground font-semibold uppercase tracking-wide">Session Activity</p>
            <p className="mt-1.5 text-sm font-medium">{activityLabel}</p>
            {lastCompletedLap && (
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                <span className={lastCompletedLap.totalSolCollected === 0 && lastCompletedLap.totalTokensCollected === 0
                  ? 'text-amber-400 font-medium' : 'text-buy font-medium'}>
                  {lastCompletedLap.totalSolCollected === 0 && lastCompletedLap.totalTokensCollected === 0
                    ? `Lap ${lastCompletedLap.lap}: No funds collected`
                    : `✓ Lap ${lastCompletedLap.lap} completed`}
                </span>
                {(lastCompletedLap.totalSolCollected !== 0 || lastCompletedLap.totalTokensCollected !== 0) && (
                  <span className="block sm:inline sm:ml-1">· Collected {fmtCollection(lastCompletedLap.totalSolCollected,6)} SOL
                    {lastCompletedLap.totalTokensCollected !== 0
                      ? ` and ${fmtCollection(lastCompletedLap.totalTokensCollected)} tokens` : ''}</span>
                )}
              </p>
            )}
            {autoTopUp?.lastSuccess && (
              <p className="mt-1.5 text-xs leading-relaxed text-buy">
                ✓ {autoTopUp.lastSuccess.message}
              </p>
            )}
            {activeTopUpIssue && (
              <p role="status" className="mt-2 text-xs leading-relaxed text-amber-400">
                {activeTopUpIssue.message}
              </p>
            )}
          </div>
          {/* Admin SOL */}
          {adminSol !== null && (
            <div className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs ${lowBalance ? "border-yellow-400/30 bg-yellow-400/5" : "border-border bg-card/80"}`}>
              <span className="flex flex-col gap-1 min-w-0">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Zap className="w-3 h-3" /> Admin SOL <HelpTooltip compact label="Admin SOL" text={FIELD_HELP["Admin SOL"]} />
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Trading wallets: {tradingWalletSol.toFixed(4)} SOL
                </span>
              </span>
              <span className={`font-mono font-bold text-lg sm:text-2xl tabular-nums whitespace-nowrap shrink-0 ml-2 ${lowBalance ? "text-yellow-400" : "text-foreground"}`}>
                {adminSol.toFixed(4)} SOL
              </span>
            </div>
          )}

          {/* One compact, session-scoped Auto Top-Up control. Worker owns transfers. */}
          <div className="rounded-lg border border-border bg-card/80 p-3 space-y-2 min-w-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold flex items-center gap-1">Auto Top-Up <HelpTooltip label="Auto Top-Up" text={FIELD_HELP["Auto Top-Up"]} compact /></p>
                <p className="text-[11px] text-muted-foreground">
                  Refill low trading wallets from Admin SOL during a lap
                </p>
              </div>
              <button type="button" role="switch"
                aria-checked={Boolean(autoTopUp?.enabled)}
                onClick={() => saveAutoTopUp(!autoTopUp?.enabled)}
                disabled={!autoTopUp || autoTopUpSaving ||
                  !['idle','starting','running','paused'].includes(activeSession?.status ?? '')}
                className={`shrink-0 px-3 py-1.5 text-xs font-bold rounded-md border transition-colors disabled:opacity-50 ${
                  autoTopUp?.enabled
                    ? 'bg-buy/10 text-buy border-buy/30'
                    : 'bg-secondary/30 text-muted-foreground border-border'
                }`}>
                {autoTopUpSaving ? 'Saving…' : autoTopUp?.enabled ? 'ON' : 'OFF'}
              </button>
            </div>
            {autoTopUp?.enabled && (
              <div className="border-t border-border/50 pt-3 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-1">
                      <label htmlFor="auto-top-up-trigger" className="text-xs text-muted-foreground">Refill below (SOL)</label>
                      <HelpTooltip compact label="Refill below (SOL)" text={FIELD_HELP["Refill below (SOL)"]} />
                    </div>
                    <input id="auto-top-up-trigger" type="number" min="0.00002" max="1000" step="0.001"
                      value={autoTopUpTrigger} onChange={e=>setAutoTopUpTrigger(e.target.value)}
                      className="w-full rounded-md border border-border bg-input px-2 py-1.5 text-sm font-mono"
                      aria-label="Refill trigger available buy SOL" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-1">
                      <label htmlFor="auto-top-up-target" className="text-xs text-muted-foreground">Refill to (SOL)</label>
                      <HelpTooltip compact label="Refill to (SOL)" text={FIELD_HELP["Refill to (SOL)"]} />
                    </div>
                    <input id="auto-top-up-target" type="number" min="0.03" max="1000" step="0.005"
                      value={autoTopUpTarget} onChange={e=>setAutoTopUpTarget(e.target.value)}
                      className="w-full rounded-md border border-border bg-input px-2 py-1.5 text-sm font-mono"
                      aria-label="Target spendable wallet SOL after refill" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-1">
                      <label htmlFor="auto-top-up-cap" className="text-xs text-muted-foreground">Total refill budget (SOL)</label>
                      <HelpTooltip compact label="Total refill budget (SOL)" text={FIELD_HELP["Total refill budget (SOL)"]} />
                    </div>
                    <input id="auto-top-up-cap" type="number" min="0.001" max="1000" step="0.05"
                      value={autoTopUpLimit} onChange={e => setAutoTopUpLimit(e.target.value)}
                      className="w-full rounded-md border border-border bg-input px-2 py-1.5 text-sm font-mono"
                      aria-label="Combined Auto-refill budget for all wallets in this session"
                      aria-describedby="auto-top-up-budget-help" />
                  </div>
                  <div className="flex flex-col justify-end gap-1">
                    <span className="text-[11px] text-muted-foreground">
                      {autoTopUp.reservedSol.toFixed(4)} / {autoTopUp.maxSessionSol} SOL allocated
                    </span>
                    <button type="button" onClick={() => saveAutoTopUp(true)}
                      disabled={autoTopUpSaving}
                      className="w-full sm:w-auto self-start rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:text-primary disabled:opacity-50">
                      Save settings
                    </button>
                  </div>
                </div>
                <p id="auto-top-up-budget-help" className="text-[11px] leading-4 text-muted-foreground">
                  Trigger uses SOL available for buying after reserves. Refills restore spendable SOL.
                  The total budget covers all wallets and includes the 1.5% funding fee.
                </p>
              </div>
            )}
          </div>

          {/* Controls */}
          <div className="flex flex-col gap-2 p-3 rounded-lg border border-border bg-card">
            <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1">Controls <HelpTooltip compact label="Session controls" text="Pause temporarily stops new trading, Stop ends the session after settlement, and Sell All requests liquidation of eligible positions." /></p>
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
              <button onClick={handleStop} disabled={actionLoading !== null || (!isStarting && !isRunning && !isPaused)} className="flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-border bg-secondary text-muted-foreground hover:text-foreground transition-colors font-medium disabled:opacity-50">
                {actionLoading === "stop" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Square className="w-3.5 h-3.5" />} Stop
              </button>
              {!sellAllConfirm ? (
                <button onClick={() => setSellAllConfirm(true)} disabled={!isRunning && !isPaused} className="flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-sell/30 bg-sell/10 text-sell hover:bg-sell/20 transition-colors font-medium">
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
            <button onClick={handleDistribute} disabled={distributeLoading || isStarting || isRunning || isPaused} className="flex-1 flex items-center justify-center gap-1.5 text-sm py-2.5 rounded-md border border-border bg-card hover:bg-secondary transition-colors disabled:opacity-50">
              {distributeLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Droplets className="w-3.5 h-3.5 text-primary" />}
              Distribute SOL
            </button>
            <button onClick={handleCollect} disabled={collectLoading || isStarting || isRunning || isPaused} className="flex-1 flex items-center justify-center gap-1.5 text-sm py-2.5 rounded-md border border-border bg-card hover:bg-secondary transition-colors disabled:opacity-50">
              {collectLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wallet className="w-3.5 h-3.5 text-primary" />}
              Collect SOL
            </button>
          </div>
        </div>
      </div>

      {/* Live feed */}
      <div className="rounded-lg border border-border bg-card overflow-hidden">
        <div className="px-4 py-2.5 border-b border-border bg-secondary/20 flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-primary" />
          <span className="text-sm font-semibold">Live Trade Feed</span>
          {sessionEvents.length > 0 && (
            <span className="text-xs text-muted-foreground font-mono ml-1">{sessionEvents.length} events</span>
          )}
          {isRunning && (
            <span className="flex items-center gap-1.5 text-xs text-buy ml-auto font-mono font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" /> LIVE
            </span>
          )}
          {isPaused && (
            <span className="text-xs text-yellow-400 ml-auto font-mono">PAUSED</span>
          )}
        </div>
        <div className="px-4 py-1.5 max-h-56 overflow-y-auto scrollbar-thin">
          {sessionEvents.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-5 text-xs text-muted-foreground">
              {isRunning ? (
                <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Waiting for first swap…</>
              ) : (
                <><Activity className="w-3.5 h-3.5" /> No swap events yet</>
              )}
            </div>
          ) : (
            sessionEvents.map((ev, i) => <SwapRow key={`${ev.tx ?? i}-${i}`} ev={ev} fresh={i === 0 && isRunning} />)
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
                      <th className="hidden sm:table-cell px-3 py-2 text-left font-medium text-muted-foreground">Address</th>
                      <th className="px-3 py-2 text-right font-medium text-muted-foreground">SOL</th>
                      <th className="px-3 py-2 text-right font-medium text-muted-foreground">Tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {walletBalances.map((w: any) => (
                      <tr key={w.address} className="hover:bg-secondary/20 transition-colors">
                        <td className="px-3 py-1.5 font-mono"><button type="button" onClick={() => copy(w.address)} title="Copy wallet address" className="hover:text-primary">{w.number}</button></td>
                        <td className="hidden sm:table-cell px-3 py-1.5 font-mono text-muted-foreground">
                          <button onClick={() => copy(w.address)} className="hover:text-foreground transition-colors flex items-center gap-1">
                            {truncate(w.address, 6)} <Copy className="w-2.5 h-2.5" />
                          </button>
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {w.sol?.toFixed(4) ?? "—"}
                          {w.role === 'trading' && autoTopUp &&
                            autoTopUp.refillBelowSol > 0 &&
                            typeof w.sol === 'number' && Number.isFinite(w.sol) &&
                            availableBuySolFromSpendable(w.sol) < autoTopUp.refillBelowSol && (
                            <span className="block text-[10px] text-amber-400">
                              {autoTopUp.enabled ? 'Below refill trigger' : 'Low buying balance'}
                            </span>
                          )}
                        </td>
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
                  Close Session &amp; Recover Funds
                </button>
              ) : (
                <div className="flex items-center gap-2 p-2.5 rounded-md bg-destructive/10 border border-destructive/20">
                  <AlertCircle className="w-3.5 h-3.5 text-destructive shrink-0" />
                  <p className="text-xs text-destructive flex-1">Only empty token accounts can close. Recover all remaining tokens first; SOL returns to admin and wallet recovery keys are archived.</p>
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
