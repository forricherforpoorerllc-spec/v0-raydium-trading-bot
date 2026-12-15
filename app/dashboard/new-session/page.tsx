"use client"

import { useState, useEffect, useRef } from "react"
import {
  Search, AlertCircle, CheckCircle, ChevronRight, Loader2, Info, Eye, EyeOff,
  ArrowRight, Zap, TrendingUp, Copy, ExternalLink, Wallet, Users, Coins,
  ShieldCheck, Terminal
} from "lucide-react"
import { useRouter } from "next/navigation"
import * as api from "@/lib/api-client"
import { toast } from "@/lib/components"

// ─── Types ────────────────────────────────────────────────────────────────────
type Step = "token" | "strategy" | "wallets" | "fund" | "confirm"

const STEPS: { id: Step; label: string }[] = [
  { id: "token",    label: "Token"    },
  { id: "strategy", label: "Strategy" },
  { id: "wallets",  label: "Wallets"  },
  { id: "fund",     label: "Funding"  },
  { id: "confirm",  label: "Create"   },
]

interface TokenData {
  name: string; symbol: string; price: string
  volume24h: string; priceChange24h: string; buys24h: number; sells24h: number
}

interface PoolData {
  poolId: string; poolType: string; baseMint: string; quoteMint: string
  pumpStage?: 'bonding-curve' | 'graduated'; dex?: string; priceUsd?: string; volume24h?: number; liquidity?: number; fdv?: number
}



// ─── Sub-components ───────────────────────────────────────────────────────────
function Field({ label, tooltip, children }: { label: string; tooltip?: string; children: React.ReactNode }) {
  const [show, setShow] = useState(false)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</label>
        {tooltip && (
          <div className="relative group">
            <button onClick={() => setShow(!show)}>
              <Info className="w-3.5 h-3.5 text-muted-foreground cursor-help" />
            </button>
            <div className={`absolute left-0 bottom-full mb-1 w-64 p-2.5 rounded-md bg-card border border-border text-xs text-muted-foreground z-20 shadow-xl ${show ? "block" : "hidden group-hover:block"}`}>
              {tooltip}
            </div>
          </div>
        )}
      </div>
      {children}
    </div>
  )
}

function ConfigRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between px-4 py-2.5 border-b border-border last:border-0">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xs font-mono font-medium">{value}</span>
    </div>
  )
}

// Pool detection animation — mirrors the retry loop in startTrading.ts
function PoolDetectionStatus({ done }: { done: boolean }) {
  const [attempt, setAttempt] = useState(0)
  const MAX = 10
  useEffect(() => {
    if (done) { setAttempt(MAX); return }
    const t = setInterval(() => {
      setAttempt((p) => { if (p >= MAX - 1) { clearInterval(t); return MAX - 1 } return p + 1 })
    }, 300)
    return () => clearInterval(t)
  }, [done])
  return (
    <div className="p-3 rounded-md bg-background border border-border">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-mono text-muted-foreground">
          {done ? "Market route identified" : `Scanning Solana trading venues... (${attempt}/${MAX})`}
        </span>
        {done
          ? <CheckCircle className="w-3.5 h-3.5 text-buy" />
          : <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />}
      </div>
      <div className="h-1 rounded-full bg-secondary overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${done ? "bg-buy" : "bg-primary"}`}
          style={{ width: `${(attempt / MAX) * 100}%` }}
        />
      </div>
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function NewSessionPage() {
  const router = useRouter()
  const [step, setStep] = useState<Step>("token")

  // Step 1 — Token
  const [tokenAddress, setTokenAddress] = useState("")
  const [tokenLoading, setTokenLoading] = useState(false)
  const [poolLoading, setPoolLoading] = useState(false)
  const [poolFound, setPoolFound] = useState(false)
  const [tokenError, setTokenError] = useState("")
  const [tokenData, setTokenData] = useState<TokenData | null>(null)

  // Step 2 — Strategy
  const [strategy, setStrategy] = useState<"INCREASE_MAKERS_VOLUME" | "INCREASE_VOLUME_ONLY">("INCREASE_MAKERS_VOLUME")

  // Step 3 — Wallets
  const [walletCount, setWalletCount] = useState(20)
  const [recoveryTermsAccepted, setRecoveryTermsAccepted] = useState(false)
  const [adminKeyMode, setAdminKeyMode] = useState<"generate" | "import">("generate")
  const [adminKey, setAdminKey] = useState("")
  const [adminPubkey, setAdminPubkey] = useState("")
  const [showKey, setShowKey] = useState(false)
  const [showGenKey, setShowGenKey] = useState(false)
  const [nsGenPubkey, setNsGenPubkey] = useState("")
  const [nsGenPrivkey, setNsGenPrivkey] = useState("")
  const [nsGenPlatformProof, setNsGenPlatformProof] = useState("")
  const [nsKeySaved, setNsKeySaved] = useState(false)
  const [nsKeyCopied, setNsKeyCopied] = useState(false)
  const [nsAddrCopied, setNsAddrCopied] = useState(false)
  const [nsGenWalletBalance, setNsGenWalletBalance] = useState<number | null>(null)
  const [nsGenWalletBalanceLoading, setNsGenWalletBalanceLoading] = useState(false)
  const [previewTradingWallets, setPreviewTradingWallets] = useState<Array<{ number: number; address: string; privateKey: string; generationTimestamp: string; platformProof:string }>>( [])

  // Step 4 — Funding
  const [solToDistribute, setSolToDistribute] = useState("2.0")
  const [distributeTokens, setDistributeTokens] = useState(false)
  const [copied, setCopied] = useState(false)

  // Pool data from lookup
  const [poolData, setPoolData] = useState<PoolData | null>(null)
  const [jupiterDiscovery, setJupiterDiscovery] = useState<{router:string;venues:string[]} | null>(null)

  // Launch state
  const [launching, setLaunching] = useState(false)

  const currentIdx = STEPS.findIndex((s) => s.id === step)
  const goNext = () => { if (currentIdx < STEPS.length - 1) setStep(STEPS[currentIdx + 1].id) }
  const goBack = () => { if (currentIdx > 0) setStep(STEPS[currentIdx - 1].id) }

  const generateAdminWallet = async () => {
    try {
      if(!recoveryTermsAccepted){toast('Authorize temporary-wallet recovery before generating a wallet','error');return}
      const issued=await api.generatePlatformWallets('admin',1,recoveryTermsAccepted)
      const wallet=issued.data?.wallets[0]
      if(!wallet?.platformProof)throw Error('Platform wallet generation was not verified')
      setNsGenPubkey(wallet.address)
      setNsGenPrivkey(wallet.privateKey)
      setNsGenPlatformProof(wallet.platformProof)
      setAdminKey(wallet.privateKey)
      setAdminPubkey(wallet.address)
      setNsKeySaved(false)
      setNsKeyCopied(false)
      setNsAddrCopied(false)
    }catch(e:any){toast(e?.message||'Unable to generate platform wallet','error')}
  }

  useEffect(() => {
    let cancelled = false
    const derive = async () => {
      if (adminKeyMode !== "import" || adminKey.trim().length < 32) {
        if (adminKeyMode !== "generate" || !nsGenPubkey) setAdminPubkey("")
        return
      }
      try {
        const res = await api.walletPreflight(adminKey.trim(), 0)
        if (!cancelled) setAdminPubkey(res.data?.address || "")
      } catch {
        if (!cancelled) setAdminPubkey("")
      }
    }
    void derive()
    return () => { cancelled = true }
  }, [adminKeyMode, adminKey])

  // Fetch live balance on mainnet the moment any admin wallet is known (generate or import)
  useEffect(() => {
    const keyToCheck = adminKeyMode === "import" ? adminKey : nsGenPrivkey
    const pubToCheck = adminKeyMode === "import" ? adminPubkey : nsGenPubkey
    if (!pubToCheck || !keyToCheck || keyToCheck.length < 32) { setNsGenWalletBalance(null); return }
    setNsGenWalletBalanceLoading(true)
    api.walletPreflight(keyToCheck, 0)
      .then((res) => setNsGenWalletBalance(res.data?.balanceSol ?? 0))
      .catch(() => setNsGenWalletBalance(0))
      .finally(() => setNsGenWalletBalanceLoading(false))
  }, [nsGenPubkey, adminPubkey, adminKeyMode])

  // Show real platform-issued wallet addresses, with signed provenance.
  useEffect(() => {
    let cancelled=false
    setPreviewTradingWallets([])
    if(!recoveryTermsAccepted)return ()=>{cancelled=true}
    api.generatePlatformWallets('trading',walletCount,recoveryTermsAccepted)
      .then(response=>{
        if(cancelled)return
        const issued=response.data?.wallets||[]
        if(issued.length!==walletCount||issued.some(w=>!w.platformProof))
          throw Error('Incomplete platform wallet generation')
        setPreviewTradingWallets(issued)
      })
      .catch((error:any)=>{
        if(!cancelled)toast(error?.message||'Unable to prepare trading wallets','error')
      })
    return ()=>{cancelled=true}
  },[walletCount,recoveryTermsAccepted])

  // Real DexScreener + pool lookup via API
  const handleValidate = async () => {
    if (tokenAddress.length < 32) {
      setTokenError("Enter a valid Solana mint address (32–44 characters).")
      return
    }
    setTokenError("")
    setTokenData(null)
    setPoolFound(false)
    setPoolData(null)
    setJupiterDiscovery(null)
    setTokenLoading(true)

    try {
      const res = await api.lookupToken(tokenAddress)
      setTokenLoading(false)

      if (res.data?.token) {
        const t = res.data.token
        const p = res.data.pool
        setTokenData({
          name: t.name,
          symbol: t.symbol,
          price: p?.priceUsd || "0",
          volume24h: p?.volume24h ? p.volume24h.toLocaleString() : "0",
          priceChange24h: p?.priceChange24h ? String(p.priceChange24h) : "—",
          buys24h: p?.txns?.buys ?? 0,
          sells24h: p?.txns?.sells ?? 0,
        })

        // Direct DEX or Jupiter-aggregated market discovery
        setPoolLoading(true)
        await new Promise((r) => setTimeout(r, 800))
        setPoolLoading(false)
        if (p?.routeEligible === true && (p.poolId || p.jupiterRouteAvailable)) {
          // Aggregator-only routes have no direct pool ID. Never fabricate one
          // or claim the quote proves a signed swap will succeed.
          setPoolFound(true)
          setPoolData({
            poolId: p.poolId || "",
            poolType: p.poolId ? (p.poolType === "bonding-curve" ? "PumpSwap" : p.poolType) : "JUPITER",
            pumpStage: p.pumpStage,
            baseMint: p.baseMint || tokenAddress,
            quoteMint: p.quoteMint || "So11111111111111111111111111111111111111112",
            dex: p.dex,
            priceUsd: p.priceUsd,
            volume24h: p.volume24h,
            liquidity: p.liquidity,
            fdv: p.fdv,
          })
          if (p.jupiterRouteAvailable && typeof p.jupiterRouter === "string") {
            setJupiterDiscovery({
              router: p.jupiterRouter,
              venues: Array.isArray(p.jupiterVenues) ? p.jupiterVenues : [],
            })
          }
        } else {
          setTokenError("No verified SOL-quoted direct pool or Jupiter market quote is available yet.")
        }
      }
    } catch (err: any) {
      setTokenLoading(false)
      setTokenError(err.message || "Token lookup failed.")
    }
  }

  // Fund step — the same integer-lamport budget as the distribution API.
  const [preflightBal, setPreflightBal] = useState<{sol:number;required:number;sufficient:boolean}|null>(null)
  const [preflightLoading, setPreflightLoading] = useState(false)
  const preflightGeneration = useRef(0)
  const checkAdminBalance = () => {
    const generation=++preflightGeneration.current
    const requested=Number(solToDistribute)
    setPreflightBal(null)
    if(!adminKey||!Number.isFinite(requested)||requested<=0){
      setPreflightLoading(false);return
    }
    setPreflightLoading(true)
    api.walletPreflight(adminKey,{
      solToDistribute:requested,walletCount,distributeTokens,
    }).then(res=>{
      if(generation===preflightGeneration.current&&res.data)
        setPreflightBal({sol:res.data.balanceSol,
          required:res.data.requiredSol,sufficient:res.data.sufficient})
    }).catch(()=>{
      if(generation===preflightGeneration.current)setPreflightBal(null)
    }).finally(()=>{
      if(generation===preflightGeneration.current)setPreflightLoading(false)
    })
  }
  useEffect(()=>{
    setPreflightBal(null)
    if(step!=="fund"){++preflightGeneration.current;return}
    const timer=setTimeout(checkAdminBalance,300)
    return ()=>{clearTimeout(timer);++preflightGeneration.current}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[step,adminKey,solToDistribute,walletCount,distributeTokens])

  // Confirm step — pre-submit error
  const [submitError, setSubmitError] = useState("")
  const [createPhase, setCreatePhase] = useState("")
  const [createdDistributionIssue, setCreatedDistributionIssue] = useState<string | null>(null)

  // Session creation result — holds the real admin key returned by the API
  const [createdAdminKey, setCreatedAdminKey] = useState<string | null>(null)
  const [createdSessionId, setCreatedSessionId] = useState<string | null>(null)
  const [createdAdminWallet, setCreatedAdminWallet] = useState<string | null>(null)
  const [createdWallets, setCreatedWallets] = useState<Array<{ number: number; address: string; role: "trading" | "admin" }> | null>(null)
  const [createdWalletBalances, setCreatedWalletBalances] = useState<Array<{ address: string; number: number; role: string; sol: number; tokens: number; tokenSymbol: string }> | null>(null)
  const [createdWalletBalancesLoading, setCreatedWalletBalancesLoading] = useState(false)

  const handleCopyAdmin = () => {
    navigator.clipboard.writeText(adminKey)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const refreshCreatedWalletBalances = () => {
    if (!createdSessionId) return
    setCreatedWalletBalancesLoading(true)
    api.getWalletBalances(createdSessionId)
      .then((res) => setCreatedWalletBalances(res.data || []))
      .catch(() => setCreatedWalletBalances([]))
      .finally(() => setCreatedWalletBalancesLoading(false))
  }

  useEffect(() => {
    if (createdSessionId) refreshCreatedWalletBalances()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createdSessionId])

  const perWalletSol = ((parseFloat(solToDistribute) || 0) / walletCount).toFixed(4)

  // Strategy details — maps to dynamicTrade.ts config
  const STRATEGIES = [
    {
      id: "INCREASE_MAKERS_VOLUME" as const,
      icon: TrendingUp,
      label: "Increase Makers + Volume",
      badge: "Recommended",
      bullets: [
        "Lap duration: ~3 min (TRADE_DURATION_MAKER = 181,000ms)",
        "Buy phase: 61s → Sell phase: 30s per lap",
        "Each wallet = unique maker entry on Dexscreener",
        "Wallets recycled every lap → fresh maker addresses",
        "Best for boosting both maker count and volume",
      ],
    },
    {
      id: "INCREASE_VOLUME_ONLY" as const,
      icon: Zap,
      label: "Volume Only",
      badge: null,
      bullets: [
        "Lap duration: ~20 min (TRADE_DURATION_VOLUME = 1,200,000ms)",
        "Wallets buy/sell in a continuous tight loop",
        "5–15% of SOL balance per buy tx",
        "50–100% of token balance per sell tx",
        "Best for maximising raw 24h volume number",
      ],
    },
  ]

  const selectedStrategy = STRATEGIES.find((s) => s.id === strategy)!

  return (
    <div className="p-4 sm:p-6 max-w-2xl">
      {/* Step bar */}
      <div className="flex items-center gap-0 mb-8 overflow-x-auto pb-1">
        {STEPS.map((s, i) => (
          <div key={s.id} className="flex items-center shrink-0">
            <button
              onClick={() => { if (i <= currentIdx) setStep(s.id) }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                s.id === step
                  ? "bg-primary/10 text-primary border border-primary/20"
                  : i < currentIdx ? "text-foreground" : "text-muted-foreground"
              }`}
            >
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold ${
                i < currentIdx ? "bg-buy text-background" : s.id === step ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
              }`}>
                {i < currentIdx ? "✓" : i + 1}
              </span>
              {s.label}
            </button>
            {i < STEPS.length - 1 && <ChevronRight className="w-3.5 h-3.5 text-muted-foreground mx-0.5 shrink-0" />}
          </div>
        ))}
      </div>

      {/* ── STEP 1: TOKEN ──────────────────────────────────────────────────── */}
      {step === "token" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Enter Token Address</h2>
            <p className="text-sm text-muted-foreground">
              Paste your Solana token mint. Discovery checks on-chain mint identity, Raydium/Pump markets and Jupiter-aggregated routes, even before DexScreener indexes a token.
            </p>
          </div>

          <Field label="Token Contract Address" tooltip="The SPL token mint address (32–44 base58 chars). This is NOT the LP address.">
            <div className="flex gap-2">
              <input
                className="flex-1 bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
                placeholder="8NA9qCzenHTb1mp85yCazu5iMzZgUpXZUeufxFBWRu9t"
                value={tokenAddress}
                onChange={(e) => { setTokenAddress(e.target.value); setTokenError(""); setTokenData(null); setPoolFound(false); setPoolData(null); setJupiterDiscovery(null) }}
              />
              <button
                onClick={handleValidate}
                disabled={tokenLoading}
                className="flex items-center gap-1.5 bg-primary text-primary-foreground px-4 py-2.5 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50 shrink-0"
              >
                {tokenLoading
                  ? <><Loader2 className="w-4 h-4 animate-spin" /> Searching...</>
                  : <><Search className="w-4 h-4" /> Validate</>}
              </button>
            </div>
            {tokenError && (
              <div className="flex items-center gap-2 text-xs text-destructive mt-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />{tokenError}
              </div>
            )}
          </Field>

          {tokenData && (
            <div className="rounded-lg border border-border bg-card overflow-hidden">
              {/* Token confirmed header */}
              <div className="flex items-center gap-2 px-4 py-3 bg-buy/5 border-b border-buy/20">
                <CheckCircle className="w-4 h-4 text-buy" />
                <span className="text-sm font-semibold text-buy">Token Identified</span>
              </div>
              <div className="p-4 flex flex-col gap-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[
                    { label: "Name",         value: tokenData.name },
                    { label: "Symbol",       value: tokenData.symbol },
                    { label: "Price (USD)",  value: "$" + tokenData.price },
                    { label: "24h Volume",   value: "$" + tokenData.volume24h },
                    { label: "24h Change",   value: tokenData.priceChange24h + "%" },
                    { label: "Buys / Sells", value: tokenData.buys24h + " / " + tokenData.sells24h },
                  ].map((item) => (
                    <div key={item.label} className="flex flex-col gap-0.5">
                      <span className="text-xs text-muted-foreground">{item.label}</span>
                      <span className="text-sm font-mono font-semibold">{item.value}</span>
                    </div>
                  ))}
                </div>

                {/* Pool detection */}
                {(poolLoading || poolFound) && (
                  <PoolDetectionStatus done={poolFound} />
                )}

                {poolFound && (
                  <div className="flex items-start gap-2 p-3 rounded-md bg-background border border-border text-xs text-muted-foreground">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-primary" />
                    {poolData?.poolId
                      ? <>Direct <span className="font-mono text-foreground">{poolData.poolType}</span> pool discovered. Execution will independently re-quote and validate the market.</>
                      : <>Jupiter route discovered without a direct pool ID. The saved session will not invent a Raydium pool; executable routing is rechecked before each transaction.</>}
                    {jupiterDiscovery && (
                      <span className="block mt-1">Jupiter quote: {jupiterDiscovery.router}
                        {jupiterDiscovery.venues.length ? " / " + jupiterDiscovery.venues.join(", ") : ""}.
                        Quote only; not proof of executable liquidity.
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button onClick={goNext} disabled={!poolFound}
              className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-40">
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── STEP 2: STRATEGY ──────────────────────────────────────────────── */}
      {step === "strategy" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Choose Trading Strategy</h2>
            <p className="text-sm text-muted-foreground">
              This maps to <span className="font-mono text-foreground">tradeStrategy</span> passed to <span className="font-mono text-foreground">dynamicTrade()</span>. Each strategy controls lap duration and buy/sell cycle behaviour.
            </p>
          </div>

          <div className="flex flex-col gap-3">
            {STRATEGIES.map((s) => (
              <button key={s.id} onClick={() => setStrategy(s.id)}
                className={`w-full text-left p-4 rounded-lg border transition-colors ${strategy === s.id ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/20"}`}>
                <div className="flex items-start gap-3">
                  <div className={`w-8 h-8 rounded flex items-center justify-center shrink-0 ${strategy === s.id ? "bg-primary/20" : "bg-secondary"}`}>
                    <s.icon className={`w-4 h-4 ${strategy === s.id ? "text-primary" : "text-muted-foreground"}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-sm font-semibold">{s.label}</span>
                      {s.badge && <span className="text-xs bg-primary/10 text-primary border border-primary/20 rounded px-1.5 py-0.5">{s.badge}</span>}
                    </div>
                    <ul className="flex flex-col gap-1">
                      {s.bullets.map((b) => (
                        <li key={b} className="text-xs text-muted-foreground flex items-start gap-1.5">
                          <span className="text-primary mt-0.5 shrink-0">›</span>{b}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className={`w-4 h-4 rounded-full border-2 shrink-0 mt-1 ${strategy === s.id ? "border-primary bg-primary" : "border-border"}`} />
                </div>
              </button>
            ))}
          </div>

        <label className="flex items-start gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={recoveryTermsAccepted}
            onChange={e => setRecoveryTermsAccepted(e.target.checked)}
            className="mt-0.5 accent-primary" />
          <span>I authorize recovery of remaining assets from platform-generated temporary wallets, including generated admin, trading, and unassigned wallets, to the designated recovery custody wallet after their 12-hour expiry. Imported wallets are excluded. Recovered funds remain mine to claim.</span>
        </label>

          <div className="flex justify-between">
            <button onClick={goBack} className="text-sm text-muted-foreground hover:text-foreground transition-colors">Back</button>
            <button onClick={goNext} className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors">
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── STEP 3: WALLETS ───────────────────────────────────────────────── */}
      {step === "wallets" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Wallet Configuration</h2>
            <p className="text-sm text-muted-foreground">
              Set the number of trading wallets and your admin wallet. Trading wallets are generated fresh and funded from the admin wallet.
            </p>
          </div>

          {/* Wallet count */}
          <Field label="Number of Trading Wallets"
            tooltip="Bot will call new WalletWithNumber() × N to generate fresh Keypairs. All wallets are saved to the session JSON file.">
            {/* Quick-select presets */}
            <div className="flex flex-wrap gap-2 mb-3">
              {[10, 20, 30, 50, 75, 100].map((n) => (
                <button key={n} onClick={() => setWalletCount(n)}
                  className={`px-3 py-1.5 rounded-md text-xs font-mono font-semibold border transition-colors ${walletCount === n ? "bg-primary/10 border-primary text-primary" : "bg-card border-border text-muted-foreground hover:text-foreground hover:border-muted-foreground"}`}>
                  {n}
                </button>
              ))}
            </div>
            {/* Slider + manual input */}
            <div className="flex items-center gap-3">
              <input type="range" min={1} max={100} step={1} value={walletCount}
                onChange={(e) => setWalletCount(parseInt(e.target.value))}
                className="flex-1 accent-primary cursor-pointer" />
              <input type="number" min={1} max={100} value={walletCount}
                onChange={(e) => setWalletCount(Math.min(100, Math.max(1, parseInt(e.target.value) || 1)))}
                className="w-20 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono text-center focus:outline-none focus:border-primary transition-colors" />
            </div>
            <p className="text-xs text-muted-foreground">
              <span className="text-foreground font-mono">{walletCount}</span> wallets ×{" "}
              <span className="text-foreground font-mono">{perWalletSol} SOL</span> each (based on funding in next step). Wallets are recycled after each lap.
            </p>
          </Field>

          {/* Admin wallet mode */}
          <Field label="Admin Wallet" tooltip="The admin wallet funds all trading wallets via distributeSol(). After each lap it collects back all SOL + tokens.">
            <div className="flex gap-2 mb-3">
              {(["generate", "import"] as const).map((m) => (
                <button key={m} onClick={() => {
                  setAdminKeyMode(m)
                  // Clear the import key field when switching to generate so it doesn't show the generated private key
                  if (m === "import") { setAdminKey(""); setAdminPubkey("") }
                  // Restore generated key when switching back to generate (if one was made this session)
                  if (m === "generate" && nsGenPrivkey) { setAdminKey(nsGenPrivkey); setAdminPubkey(nsGenPubkey) }
                }}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors ${adminKeyMode === m ? "bg-primary/10 border-primary text-primary" : "bg-card border-border text-muted-foreground hover:text-foreground"}`}>
                  {m === "generate" ? "Generate new wallet" : "Import existing wallet"}
                </button>
              ))}
            </div>

            {adminKeyMode === "import" && (
              <div className="flex flex-col gap-3">
                <div className="flex gap-2">
                  <input type={showKey ? "text" : "password"} placeholder="Base58 private key (88 chars)..."
                    value={adminKey} onChange={(e) => setAdminKey(e.target.value)}
                    className="flex-1 bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors" />
                  <button onClick={() => setShowKey(!showKey)} className="px-3 border border-border rounded-md bg-card text-muted-foreground hover:text-foreground transition-colors">
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {/* Once key decodes → show resolved address + live balance */}
                {adminPubkey && (
                  <div className="rounded-lg border border-border bg-background p-3 flex flex-col gap-2">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Resolved Wallet Address</p>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono break-all flex-1 text-foreground">{adminPubkey}</span>
                      <button type="button" onClick={() => { navigator.clipboard.writeText(adminPubkey); setNsAddrCopied(true); setTimeout(() => setNsAddrCopied(false), 2000) }}
                        className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                        {nsAddrCopied ? <CheckCircle className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
                      </button>
                      <a href={`https://solscan.io/account/${adminPubkey}`} target="_blank" rel="noopener noreferrer"
                        className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                    <div className="flex items-center gap-2 pt-1 border-t border-border mt-1">
                      {nsGenWalletBalanceLoading ? (
                        <><Loader2 className="w-3 h-3 animate-spin text-muted-foreground" /><span className="text-xs text-muted-foreground">Checking mainnet balance...</span></>
                      ) : nsGenWalletBalance !== null ? (
                        <>
                          <span className={`text-xs font-mono font-bold ${nsGenWalletBalance > 0 ? "text-buy" : "text-foreground"}`}>
                            {nsGenWalletBalance.toFixed(4)} SOL
                          </span>
                          <span className="text-xs text-muted-foreground">on mainnet</span>
                          {nsGenWalletBalance === 0 && (
                            <span className="text-xs text-yellow-400/80 ml-1">— unfunded · send SOL here before launching</span>
                          )}
                        </>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            )}

            {adminKeyMode === "generate" && (
              <div className="flex flex-col gap-3">
                {!nsGenPubkey ? (
                  <>
                    <div className="p-4 rounded-lg border border-border bg-background flex flex-col gap-2">
                      <p className="text-sm font-semibold">What is an admin wallet?</p>
                      <p className="text-sm text-muted-foreground leading-relaxed">
                        A fresh Solana wallet used only for this session. It receives SOL from your main wallet, funds the trading sub-wallets, and collects profits after each lap.
                      </p>
                      <div className="mt-1 flex flex-col gap-1.5 text-sm text-muted-foreground">
                        <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">1.</span> Click Generate — creates a temporary platform wallet</div>
                        <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">2.</span> Copy the address and send SOL to it from Phantom</div>
                        <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">3.</span> Save the private key — it controls those funds</div>
                        <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">4.</span> Click Continue — private key is stored locally in the session file</div>
                      </div>
                    </div>
                    <button type="button" onClick={generateAdminWallet}
                      className="flex items-center gap-2 w-fit px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
                      Generate New Wallet
                    </button>
                  </>
                ) : (
                  <div className="flex flex-col gap-3">
                    {/* Address */}
                    <div className="rounded-lg border border-border bg-background p-3 flex flex-col gap-2">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Wallet Address — send SOL here before launching</p>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono break-all flex-1 text-foreground">{nsGenPubkey}</span>
                        <button type="button" onClick={() => { navigator.clipboard.writeText(nsGenPubkey); setNsAddrCopied(true); setTimeout(() => setNsAddrCopied(false), 2000) }}
                          className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                          {nsAddrCopied ? <CheckCircle className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
                        </button>
                        <a href={`https://solscan.io/account/${nsGenPubkey}`} target="_blank" rel="noopener noreferrer"
                          className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                      {/* Live mainnet balance — fetched the moment the wallet is generated */}
                      <div className="flex items-center gap-2 pt-1 border-t border-border mt-1">
                        {nsGenWalletBalanceLoading ? (
                          <><Loader2 className="w-3 h-3 animate-spin text-muted-foreground" /><span className="text-xs text-muted-foreground">Checking mainnet balance...</span></>
                        ) : nsGenWalletBalance !== null ? (
                          <>
                            <span className={`text-xs font-mono font-bold ${nsGenWalletBalance > 0 ? "text-buy" : "text-foreground"}`}>
                              {nsGenWalletBalance.toFixed(4)} SOL
                            </span>
                            <span className="text-xs text-muted-foreground">on mainnet</span>
                            {nsGenWalletBalance === 0 && (
                              <span className="text-xs text-yellow-400/80 ml-1">— unfunded · send SOL here before launching</span>
                            )}
                          </>
                        ) : null}
                      </div>
                    </div>
                    {/* Private key */}
                    <div className="rounded-lg border border-border bg-background p-3 flex flex-col gap-2">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Private Key — save before continuing</p>
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-mono break-all flex-1 ${showGenKey ? "text-foreground" : "blur-sm select-none"}`}>{nsGenPrivkey}</span>
                        <button type="button" onClick={() => setShowGenKey(!showGenKey)}
                          className="shrink-0 text-muted-foreground hover:text-foreground">
                          {showGenKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                        <button type="button" onClick={() => { navigator.clipboard.writeText(nsGenPrivkey); setNsKeyCopied(true); setTimeout(() => setNsKeyCopied(false), 2000) }}
                          className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                          {nsKeyCopied ? <CheckCircle className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
                        </button>
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer mt-1">
                        <input type="checkbox" checked={nsKeySaved} onChange={(e) => setNsKeySaved(e.target.checked)} className="accent-primary w-4 h-4" />
                        <span className="text-xs font-medium">I have saved my private key somewhere safe</span>
                      </label>
                    </div>
                    <button type="button" onClick={generateAdminWallet}
                      className="flex items-center gap-1.5 w-fit text-xs text-muted-foreground hover:text-foreground transition-colors">
                      Generate a different wallet
                    </button>
                  </div>
                )}
              </div>
            )}
          </Field>

          {/* Trading wallet preview — generated client-side so addresses are visible NOW */}
          {previewTradingWallets.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {walletCount} Trading Wallet{walletCount !== 1 ? "s" : ""} — Addresses Ready
                </span>
                <div className="flex items-center gap-1.5 text-xs text-buy">
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span className="font-medium">Generated</span>
                </div>
              </div>
              <div className="rounded-lg border border-border bg-card overflow-hidden max-h-60 overflow-y-auto">
                {previewTradingWallets.map((w) => (
                  <div key={w.number} className="flex items-center gap-3 px-3 py-2.5 border-b border-border last:border-0 text-xs">
                    <span className="w-8 shrink-0 font-mono font-bold text-primary">W{w.number}</span>
                    <span className="font-mono text-foreground break-all flex-1">{w.address}</span>
                    <a
                      href={`https://solscan.io/account/${w.address}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-muted-foreground hover:text-primary transition-colors shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                These keypairs were generated in your browser. Private keys are written only to the session file on launch.
              </p>
            </div>
          )}

          <div className="flex justify-between">
            <button onClick={goBack} className="text-sm text-muted-foreground hover:text-foreground transition-colors">Back</button>
            <button onClick={goNext}
              disabled={adminKey.length < 32 || (adminKeyMode === "generate" && !nsKeySaved)}
              className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-40">
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── STEP 4: FUNDING ───────────────────────────────────────────────── */}
      {step === "fund" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Fund the Session</h2>
            <p className="text-sm text-muted-foreground">
              Set how much SOL to distribute across your trading wallets.
            </p>
          </div>

          {/* Admin wallet deposit instruction */}
          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-primary" />
              <span className="text-sm font-semibold">Deposit SOL to Admin Wallet</span>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Send SOL to your admin wallet now. The bot will call <span className="font-mono text-foreground">getSolBalance()</span> to confirm receipt before distributing to sub-wallets.
            </p>
            <div className="flex items-center gap-2 p-2.5 rounded-md bg-background border border-border">
              <span className="text-xs font-mono break-all flex-1 text-foreground">
                {adminPubkey || (adminKeyMode === "generate" ? "—" : "Invalid private key")}
              </span>
              <button
                type="button"
                onClick={() => { if (adminPubkey) { navigator.clipboard.writeText(adminPubkey); setCopied(true); setTimeout(() => setCopied(false), 1500) } }}
                className="shrink-0 text-muted-foreground hover:text-primary transition-colors"
                title="Copy address"
              >
                {copied ? <CheckCircle className="w-3.5 h-3.5 text-buy" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <a href={adminPubkey ? `https://solscan.io/account/${adminPubkey}` : "https://solscan.io"} target="_blank" rel="noopener noreferrer"
                className="text-muted-foreground hover:text-primary transition-colors shrink-0">
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            {/* Live balance indicator */}
            <div className="flex items-center gap-2 text-xs mt-1">
              {preflightLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                  <span className="text-muted-foreground">Checking balance...</span>
                </>
              ) : preflightBal ? (
                <>
                  <span className={`font-mono font-semibold ${preflightBal.sufficient ? "text-buy" : "text-destructive"}`}>
                    {preflightBal.sol.toFixed(4)} SOL
                  </span>
                  <span className="text-muted-foreground">in wallet / {preflightBal.required.toFixed(4)} SOL required (including reserves)</span>
                  {preflightBal.sufficient
                    ? <CheckCircle className="w-3.5 h-3.5 text-buy" />
                    : <AlertCircle className="w-3.5 h-3.5 text-destructive" />
                  }
                  <button onClick={checkAdminBalance}
                    className="ml-auto text-muted-foreground hover:text-primary transition-colors underline-offset-2 underline">
                    Refresh
                  </button>
                </>
              ) : (
                <button onClick={checkAdminBalance}
                  className="text-muted-foreground hover:text-primary transition-colors underline-offset-2 underline">
                  Check balance
                </button>
              )}
            </div>
          </div>

          <Field label="Total SOL to distribute across wallets"
            tooltip={`distributeSol() sends ${perWalletSol} SOL each to ${walletCount} wallets with 700ms stagger. Keep enough SOL in admin for tx fees (~0.01 SOL per wallet).`}>
            <div className="flex items-center gap-3">
              <input type="number" min={0.1} step={0.1} value={solToDistribute}
                onChange={(e) => setSolToDistribute(e.target.value)}
                className="w-36 bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
              <span className="text-sm text-muted-foreground">SOL total</span>
            </div>
            <div className="flex items-center gap-1 p-3 rounded-md bg-background border border-border text-xs">
              <Users className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="text-muted-foreground ml-1">
                {walletCount} wallets × <span className="font-mono text-foreground">{perWalletSol} SOL</span> each (+ fees)
              </span>
            </div>
          </Field>

          <Field label="Token Distribution (optional)"
            tooltip="If admin wallet holds tokens, distributeTokens() will split them evenly across trading wallets before trading begins.">
            <label className="flex items-center gap-3 cursor-pointer">
              <div
                onClick={() => setDistributeTokens(!distributeTokens)}
                className={`w-10 h-5 rounded-full transition-colors relative cursor-pointer ${distributeTokens ? "bg-primary" : "bg-secondary border border-border"}`}
              >
                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${distributeTokens ? "translate-x-5" : "translate-x-0.5"}`} />
              </div>
              <div>
                <p className="text-sm font-medium">Distribute tokens to wallets</p>
                <p className="text-xs text-muted-foreground">Admin token balance ÷ {walletCount} wallets via distributeTokens()</p>
              </div>
            </label>
            {distributeTokens && (
              <div className="flex items-start gap-2 p-3 rounded-md border border-border bg-card text-xs text-muted-foreground">
                <Coins className="w-3.5 h-3.5 shrink-0 mt-0.5 text-primary" />
                Admin wallet must hold the token. The bot will check token balance and split it evenly. If balance is 0, this step is skipped.
              </div>
            )}
          </Field>

          <div className="flex justify-between">
            <button onClick={goBack} className="text-sm text-muted-foreground hover:text-foreground transition-colors">Back</button>
            <button onClick={goNext}
              disabled={!preflightBal?.sufficient}
              className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-40">
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── STEP 5: CONFIRM ───────────────────────────────────────────────── */}
      {step === "confirm" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Confirm &amp; Create Session</h2>
            <p className="text-sm text-muted-foreground">This step creates and funds the session. Starting the saved session is a separate action on the Sessions page.</p>
          </div>

          {/* Session summary */}
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-secondary/30">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Session Parameters</span>
            </div>
            <ConfigRow label="Token" value={tokenData?.name ?? "—"} />
            <ConfigRow label="Token Address" value={tokenAddress.slice(0, 14) + "..." + tokenAddress.slice(-8)} />
            <ConfigRow label="Strategy" value={selectedStrategy.label} />
            <ConfigRow label="Lap Duration" value={strategy === "INCREASE_MAKERS_VOLUME" ? "~3 min (181s)" : "~20 min (1200s)"} />
            <ConfigRow label="Trading Wallets" value={walletCount + " wallets"} />
            <ConfigRow label="SOL per Wallet" value={perWalletSol + " SOL"} />
            <ConfigRow label="Total Trading Capital" value={solToDistribute + " SOL"} />
            <ConfigRow label="Admin Wallet" value={adminKeyMode === "generate" ? "Auto-generated" : "Imported"} />
            <ConfigRow label="Token Distribution" value={distributeTokens ? "Yes — split evenly" : "No"} />
            <ConfigRow label="Buy Range" value="5% – 15% of SOL balance" />
            <ConfigRow label="Sell Range" value="50% – 100% of token balance" />
          </div>

          {/* Bot execution flow preview */}
          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-primary" />
              <span className="text-xs font-semibold">Execution Flow</span>
            </div>
            <div className="flex flex-col gap-1.5">
              {[
                { ok: true,  text: "Token identity and read-only market routes checked" },
                { ok: true,  text: `${poolData?.poolType || "Supported Solana"} market located` },
                { ok: true,  text: `Admin wallet ${adminKeyMode === "generate" ? "generated" : "imported"}` },
                { ok: false, text: `Deposit SOL → admin wallet (confirm on dashboard)` },
                { ok: false, text: `distributeSol() → ${walletCount} wallets × ${perWalletSol} SOL` },
                { ok: false, text: distributeTokens ? "distributeTokens() → split token balance" : "Skip token distribution" },
                { ok: false, text: "Start the saved session separately after verifying funding" },
              ].map((item, i) => (
                <div key={i} className="flex items-start gap-2 text-xs">
                  <span className={item.ok ? "text-buy" : "text-muted-foreground"}>
                    {item.ok ? "✓" : "○"}
                  </span>
                  <span className={item.ok ? "text-foreground" : "text-muted-foreground"}>{item.text}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Warning */}
          <div className="flex items-start gap-3 p-3 rounded-lg border border-yellow-400/20 bg-yellow-400/5 text-xs text-yellow-400">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold mb-1">Session file will be saved immediately</p>
              <p className="text-yellow-400/80">
                All wallet private keys, pool keys, and session state are written to <span className="font-mono">/sessions/{tokenData?.name}_{"{timestamp}"}_session.json</span>. Keep this file secure.
              </p>
            </div>
          </div>

          {/* Submit error */}
          {submitError && (
            <div className="flex items-center gap-2 p-3 rounded-lg border border-destructive/30 bg-destructive/5 text-xs text-destructive">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />{submitError}
            </div>
          )}

          {launching && createPhase && (
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 flex items-center gap-2 text-xs text-primary">
              <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />{createPhase}
            </div>
          )}

          <div className="flex justify-between">
            <button onClick={goBack} className="text-sm text-muted-foreground hover:text-foreground transition-colors">Back</button>
            <button
              className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-md text-sm font-bold hover:bg-primary/90 transition-colors glow-cyan-sm disabled:opacity-50"
              disabled={launching || !recoveryTermsAccepted}
              onClick={async () => {
                setLaunching(true)
                setSubmitError("")
                setCreatePhase("Checking admin wallet balance")
                setCreatedSessionId(null)
                setCreatedDistributionIssue(null)
                setCreatedAdminWallet(null)
                setCreatedWallets(null)
                setCreatedWalletBalances(null)
                try {
                  // Preflight — ensure admin wallet has enough SOL before creating session
                  const pre = await api.walletPreflight(adminKey, { solToDistribute: Number(solToDistribute), walletCount, distributeTokens })
                  if (!pre.data?.sufficient) {
                    setSubmitError(
                      `Admin wallet only has ${pre.data?.balanceSol?.toFixed(4) ?? "0"} SOL — needs ${pre.data?.requiredSol?.toFixed(4) ?? "unknown"} SOL including reserves. Fund the wallet then try again.`
                    )
                    setLaunching(false)
                    setCreatePhase("")
                    return
                  }
                  setCreatePhase(`Writing session file and ${walletCount} trading wallet${walletCount === 1 ? "" : "s"}`)
                  if(previewTradingWallets.length!==walletCount){
                    setSubmitError('Trading wallets are still generating. Try again when their addresses appear.')
                    setLaunching(false)
                    setCreatePhase('')
                    return
                  }
                  const res = await api.createSession({
                    tokenAddress,
                    tokenName: tokenData?.name || "",
                    tokenSymbol: tokenData?.symbol || "",
                    strategy,
                    walletCount,
                    adminKeyMode: adminKey.length >= 32 ? "import" : adminKeyMode,
                    adminPrivateKey: adminKey.length >= 32 ? adminKey : undefined,
                    tradingWallets: previewTradingWallets.length > 0 ? previewTradingWallets : undefined,
                    solToDistribute: parseFloat(solToDistribute) || 0.5,
                    distributeTokens,
                    residualCustodyAccepted: recoveryTermsAccepted,
                    temporaryRecoveryAccepted: recoveryTermsAccepted,
                    adminWalletGeneratedForSession: adminKeyMode === 'generate',
                    adminWalletProof: adminKeyMode === 'generate' ? nsGenPlatformProof : undefined,
                    // The quote-only Jupiter path has no direct pool identity.
                    poolInfo: poolData?.poolId ? poolData : null,
                  })
                  if (res.data?.sessionId) {
                    const sessionId=res.data.sessionId
                    // Session creation succeeded; never lose its wallet IDs
                    // if subsequent SOL/token distribution is interrupted.
                    setCreatedSessionId(sessionId)
                    setCreatedAdminKey(adminKey)
                    setCreatedAdminWallet(res.data.adminWallet || adminPubkey || null)
                    setCreatedWallets(res.data.wallets || [])
                    setCreatePhase("Distributing SOL"+(distributeTokens?" and tokens":"")+" to trading wallets")
                    try {
                      const dist=await api.distributeCollect(sessionId,'distribute',{distributeTokens})
                      if(!dist.data || dist.data.failedWallets>0)
                        throw new Error('Distribution returned incomplete wallet receipts')
                    }catch(distErr:any){
                      const issue='Session '+sessionId+' was created but wallet distribution is not fully confirmed: '+
                        (distErr?.message || String(distErr))+
                        '. View the original session and custody receipts before starting trades or repeating funding.'
                      setCreatedDistributionIssue(issue)
                    }
                    setCreatePhase("")
                    setLaunching(false)
                    // Always display the original-wallet modal, including
                    // when distribution needs reconciliation.
                  }
                } catch (err: any) {
                  toast(err.message || "Session creation failed", "error")
                  setLaunching(false)
                  setCreatePhase("")
                }
              }}
            >
              <Zap className="w-4 h-4" /> {launching ? (createPhase || "Creating...") : "Create & Fund Session"}
            </button>
          </div>
        </div>
      )}

      {/* Admin key reveal modal — shown once after session creation */}
      {createdAdminKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl rounded-lg border border-primary/30 bg-card p-6 flex flex-col gap-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center gap-2">
              <CheckCircle className="w-5 h-5 text-buy" />
              <h3 className="text-sm font-bold">Session Created</h3>
            </div>

            {createdDistributionIssue && (
              <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                <p className="font-semibold mb-1">Session created; distribution needs reconciliation</p>
                <p>{createdDistributionIssue}</p>
              </div>
            )}

            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-md bg-background border border-border">
                <p className="text-muted-foreground mb-1 uppercase tracking-wide">Session ID</p>
                <p className="font-mono text-foreground break-all">{createdSessionId}</p>
              </div>
              <div className="p-3 rounded-md bg-background border border-border">
                <p className="text-muted-foreground mb-1 uppercase tracking-wide">Admin Wallet</p>
                <p className="font-mono text-foreground break-all">{createdAdminWallet || adminPubkey || "—"}</p>
              </div>
              <div className="p-3 rounded-md bg-background border border-border">
                <p className="text-muted-foreground mb-1 uppercase tracking-wide">Trading Wallets</p>
                <p className="font-mono text-foreground">{createdWallets?.length ?? walletCount} created</p>
              </div>
            </div>

            <div className="flex items-start gap-2 p-3 rounded-md bg-yellow-400/5 border border-yellow-400/20 text-xs text-yellow-400">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold mb-1">Save your admin private key now</p>
                <p className="text-yellow-400/80">This key controls all session funds. It will NOT be shown again.</p>
              </div>
            </div>

            <div className="p-3 rounded-md bg-background border border-border">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs text-muted-foreground uppercase tracking-wide">Admin Private Key</span>
                <div className="flex items-center gap-2">
                  <button onClick={() => setShowGenKey(!showGenKey)} className="text-muted-foreground hover:text-foreground transition-colors">
                    {showGenKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button onClick={() => { navigator.clipboard.writeText(createdAdminKey); setCopied(true); setTimeout(() => setCopied(false), 1500) }}
                    className="text-muted-foreground hover:text-primary transition-colors">
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  {copied && <span className="text-xs text-buy">Copied!</span>}
                </div>
              </div>
              <p className="text-xs font-mono text-foreground break-all">
                {showGenKey ? createdAdminKey : createdAdminKey.slice(0, 16) + "••••••••••••••••••••••" + createdAdminKey.slice(-8)}
              </p>
            </div>

            <div className="p-3 rounded-md bg-background border border-border flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground uppercase tracking-wide">Created Trading Wallets</span>
                <span className="text-xs text-muted-foreground">Visible now so the user knows exactly what was generated</span>
              </div>
              <div className="rounded-md border border-border overflow-hidden max-h-72 overflow-y-auto">
                {(createdWallets && createdWallets.length > 0 ? createdWallets : Array.from({ length: walletCount }, (_, i) => ({ number: i + 1, address: "Pending in session file", role: "trading" as const }))).map((wallet) => (
                  <div key={wallet.number} className="flex items-center gap-3 px-3 py-2 border-b border-border last:border-0 text-xs">
                    <span className="w-8 shrink-0 font-mono text-primary">W{wallet.number}</span>
                    <span className="font-mono text-foreground break-all flex-1">{wallet.address}</span>
                    {wallet.address !== "Pending in session file" && (
                      <a
                        href={`https://solscan.io/account/${wallet.address}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-muted-foreground hover:text-primary transition-colors shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Full wallet list shown here. The same wallets are already written to the session JSON before this modal appears.
              </p>
            </div>

            <div className="p-3 rounded-md bg-background border border-border flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground uppercase tracking-wide">Live Wallet Balances</span>
                <button onClick={refreshCreatedWalletBalances} className="text-xs text-muted-foreground hover:text-primary transition-colors">
                  {createdWalletBalancesLoading ? "Refreshing..." : "Refresh balances"}
                </button>
              </div>
              {createdWalletBalancesLoading && !createdWalletBalances ? (
                <div className="text-xs text-muted-foreground flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />Loading balances...
                </div>
              ) : createdWalletBalances && createdWalletBalances.length > 0 ? (
                <div className="rounded-md border border-border overflow-hidden max-h-72 overflow-y-auto">
                  {createdWalletBalances.map((wallet) => (
                    <div key={`${wallet.role}-${wallet.number}-${wallet.address}`} className="grid grid-cols-[56px_1fr_90px_110px] gap-3 px-3 py-2 border-b border-border last:border-0 text-xs items-center">
                      <span className={`font-mono ${wallet.role === "admin" ? "text-primary" : "text-muted-foreground"}`}>
                        {wallet.role === "admin" ? "ADMIN" : `W${wallet.number}`}
                      </span>
                      <span className="font-mono text-foreground truncate">{wallet.address}</span>
                      <span className="font-mono text-foreground text-right">{wallet.sol.toFixed(4)} SOL</span>
                      <span className="font-mono text-foreground text-right">{wallet.tokens.toFixed(2)} {wallet.tokenSymbol}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Balances are not available yet.</p>
              )}
              <p className="text-xs text-muted-foreground">New trading wallets normally start at 0 SOL until distribution runs. The admin wallet balance should reflect your deposit.</p>
            </div>

            <button
              onClick={() => router.push("/dashboard/sessions")}
              className="w-full flex items-center justify-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors"
            >
              I&apos;ve saved my key — Continue <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
