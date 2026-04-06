"use client"

import { useState, useEffect } from "react"
import {
  Search, AlertCircle, CheckCircle, ChevronRight, Loader2, Info, Eye, EyeOff,
  ArrowRight, Zap, TrendingUp, Copy, ExternalLink, Wallet, Users, Coins,
  ShieldCheck, RefreshCw, Terminal
} from "lucide-react"

// ─── Types ────────────────────────────────────────────────────────────────────
type Step = "token" | "strategy" | "wallets" | "fund" | "payment" | "confirm"

const STEPS: { id: Step; label: string }[] = [
  { id: "token",    label: "Token"    },
  { id: "strategy", label: "Strategy" },
  { id: "wallets",  label: "Wallets"  },
  { id: "fund",     label: "Funding"  },
  { id: "payment",  label: "Fee"      },
  { id: "confirm",  label: "Launch"   },
]

interface TokenData {
  name: string; symbol: string; price: string
  volume24h: string; priceChange24h: string; buys24h: number; sells24h: number
}

const FEE_WALLET = "3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ"

const PLAN_COSTS: Record<string, { sol: string; walletLimit: number; laps: string }> = {
  starter:   { sol: "0.5",  walletLimit: 5,  laps: "1 lap"       },
  pro:       { sol: "1.5",  walletLimit: 20, laps: "Unlimited"   },
  unlimited: { sol: "4.0",  walletLimit: 999, laps: "Unlimited"  },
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
          {done ? "Pool keys confirmed" : `Scanning Raydium V4... (${attempt}/${MAX})`}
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
  const [walletCount, setWalletCount] = useState(5)
  const [adminKeyMode, setAdminKeyMode] = useState<"generate" | "import">("generate")
  const [adminKey, setAdminKey] = useState("")
  const [showKey, setShowKey] = useState(false)
  const [generatedAdminKey, setGeneratedAdminKey] = useState("")
  const [showGenKey, setShowGenKey] = useState(false)

  // Step 4 — Funding
  const [solToDistribute, setSolToDistribute] = useState("2.0")
  const [distributeTokens, setDistributeTokens] = useState(false)
  const [copied, setCopied] = useState(false)

  // Step 5 — Payment
  const [plan, setPlan] = useState("pro")
  const [feeHash, setFeeHash] = useState("")
  const [feeCopied, setFeeCopied] = useState(false)

  const currentIdx = STEPS.findIndex((s) => s.id === step)
  const goNext = () => { if (currentIdx < STEPS.length - 1) setStep(STEPS[currentIdx + 1].id) }
  const goBack = () => { if (currentIdx > 0) setStep(STEPS[currentIdx - 1].id) }

  // Simulate Dexscreener lookup + pool detection (mirrors index.ts behaviour)
  const handleValidate = async () => {
    if (tokenAddress.length < 32) {
      setTokenError("Enter a valid Solana mint address (32–44 characters).")
      return
    }
    setTokenError("")
    setTokenData(null)
    setPoolFound(false)
    setTokenLoading(true)
    await new Promise((r) => setTimeout(r, 1100))
    setTokenLoading(false)
    setTokenData({
      name: "SimSol", symbol: "SIMSOL", price: "0.000142",
      volume24h: "84,210", priceChange24h: "+12.4", buys24h: 1823, sells24h: 1412,
    })
    // Simulate pool detection retry loop
    setPoolLoading(true)
    await new Promise((r) => setTimeout(r, 3200))
    setPoolLoading(false)
    setPoolFound(true)
  }

  // Generate a mock admin wallet key
  const handleGenerateAdmin = () => {
    const chars = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
    const key = Array.from({ length: 88 }, () => chars[Math.floor(Math.random() * chars.length)]).join("")
    setGeneratedAdminKey(key)
  }

  const handleCopyAdmin = () => {
    navigator.clipboard.writeText(generatedAdminKey || adminKey)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  const handleCopyFeeWallet = () => {
    navigator.clipboard.writeText(FEE_WALLET)
    setFeeCopied(true)
    setTimeout(() => setFeeCopied(false), 1500)
  }

  const perWalletSol = ((parseFloat(solToDistribute) || 0) / walletCount).toFixed(4)
  const feePaid = feeHash.length > 40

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
  const planData = PLAN_COSTS[plan]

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
              Paste your Solana mint address. We query Dexscreener to confirm token metadata, then scan Raydium V4 on-chain to find the liquidity pool.
            </p>
          </div>

          <Field label="Token Contract Address" tooltip="The SPL token mint address (32–44 base58 chars). This is NOT the LP address.">
            <div className="flex gap-2">
              <input
                className="flex-1 bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
                placeholder="8NA9qCzenHTb1mp85yCazu5iMzZgUpXZUeufxFBWRu9t"
                value={tokenAddress}
                onChange={(e) => { setTokenAddress(e.target.value); setTokenError(""); setTokenData(null); setPoolFound(false) }}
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
                <span className="text-sm font-semibold text-buy">Token Confirmed via Dexscreener</span>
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
                    Pool keys cached in session file. The bot will scan <span className="font-mono text-foreground">675kPX9...</span> (Raydium V4 AMM) using getProgramAccounts.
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
            <div className="flex flex-wrap gap-2">
              {[2, 5, 10, 15, 20].map((n) => (
                <button key={n} onClick={() => setWalletCount(n)}
                  className={`px-4 py-2 rounded-md text-sm font-mono font-semibold border transition-colors ${walletCount === n ? "bg-primary/10 border-primary text-primary" : "bg-card border-border text-muted-foreground hover:text-foreground"}`}>
                  {n}
                </button>
              ))}
              <input type="number" min={1} max={50} value={walletCount}
                onChange={(e) => setWalletCount(Math.max(1, parseInt(e.target.value) || 1))}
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
                <button key={m} onClick={() => { setAdminKeyMode(m); setGeneratedAdminKey("") }}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors ${adminKeyMode === m ? "bg-primary/10 border-primary text-primary" : "bg-card border-border text-muted-foreground hover:text-foreground"}`}>
                  {m === "generate" ? "Generate new wallet" : "Import existing wallet"}
                </button>
              ))}
            </div>

            {adminKeyMode === "import" && (
              <div className="flex gap-2">
                <input type={showKey ? "text" : "password"} placeholder="Base58 private key (88 chars)..."
                  value={adminKey} onChange={(e) => setAdminKey(e.target.value)}
                  className="flex-1 bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors" />
                <button onClick={() => setShowKey(!showKey)} className="px-3 border border-border rounded-md bg-card text-muted-foreground hover:text-foreground transition-colors">
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            )}

            {adminKeyMode === "generate" && (
              <div className="flex flex-col gap-2">
                {!generatedAdminKey ? (
                  <button onClick={handleGenerateAdmin}
                    className="flex items-center gap-2 px-3 py-2 rounded-md text-xs font-semibold bg-secondary border border-border hover:bg-secondary/80 transition-colors w-fit">
                    <RefreshCw className="w-3.5 h-3.5" /> Generate Wallet Now
                  </button>
                ) : (
                  <div className="flex flex-col gap-2">
                    <div className="p-3 rounded-md bg-background border border-border">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs text-muted-foreground uppercase tracking-wide">Private Key</span>
                        <div className="flex items-center gap-2">
                          <button onClick={() => setShowGenKey(!showGenKey)} className="text-muted-foreground hover:text-foreground transition-colors">
                            {showGenKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button onClick={handleCopyAdmin} className="text-muted-foreground hover:text-primary transition-colors">
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          {copied && <span className="text-xs text-buy">Copied!</span>}
                        </div>
                      </div>
                      <p className="text-xs font-mono text-foreground break-all">
                        {showGenKey ? generatedAdminKey : generatedAdminKey.slice(0, 16) + "••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••" + generatedAdminKey.slice(-8)}
                      </p>
                    </div>
                    <div className="flex items-start gap-2 p-3 rounded-md bg-yellow-400/5 border border-yellow-400/20 text-xs text-yellow-400">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      Save this private key — it controls all session funds. You will need it to recover the session.
                    </div>
                  </div>
                )}
              </div>
            )}
          </Field>

          <div className="flex justify-between">
            <button onClick={goBack} className="text-sm text-muted-foreground hover:text-foreground transition-colors">Back</button>
            <button onClick={goNext}
              disabled={adminKeyMode === "import" && adminKey.length < 32}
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
              Deposit SOL into your admin wallet, then set how much to distribute across trading wallets. This is your trading capital — separate from the session fee.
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
                {adminKeyMode === "generate" ? (generatedAdminKey.slice(0, 8) || "Will be shown after generation") + "..." : adminKey.slice(0, 8) + "..."}
              </span>
              <a href="https://solscan.io" target="_blank" rel="noopener noreferrer"
                className="text-muted-foreground hover:text-primary transition-colors shrink-0">
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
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
              className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors">
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── STEP 5: PAYMENT ───────────────────────────────────────────────── */}
      {step === "payment" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Pay Session Fee</h2>
            <p className="text-sm text-muted-foreground">
              Send the session fee to the RayVolume fee wallet. This is separate from your trading capital.
            </p>
          </div>

          {/* Plan selection */}
          <Field label="Select Plan">
            <div className="grid grid-cols-3 gap-2">
              {Object.entries(PLAN_COSTS).map(([key, data]) => (
                <button key={key} onClick={() => setPlan(key)}
                  className={`p-3 rounded-lg border text-left transition-colors ${plan === key ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/20"}`}>
                  <p className="text-xs text-muted-foreground capitalize mb-1">{key}</p>
                  <p className="text-xl font-bold font-mono">{data.sol}</p>
                  <p className="text-xs text-muted-foreground">SOL / session</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {data.walletLimit < 999 ? `≤${data.walletLimit} wallets` : "Unlimited wallets"}
                  </p>
                  <p className="text-xs text-primary mt-0.5">{data.laps}</p>
                </button>
              ))}
            </div>
          </Field>

          {/* Fee wallet */}
          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground uppercase tracking-wide">Fee Wallet Address</span>
              <span className="text-sm font-mono font-bold text-primary">{planData.sol} SOL</span>
            </div>
            <div className="flex items-center gap-2 p-3 rounded-md bg-background border border-border">
              <span className="text-xs font-mono text-foreground flex-1 break-all">{FEE_WALLET}</span>
              <button onClick={handleCopyFeeWallet} className="text-muted-foreground hover:text-primary transition-colors shrink-0">
                <Copy className="w-3.5 h-3.5" />
              </button>
              {feeCopied && <span className="text-xs text-buy">Copied!</span>}
              <a href={`https://solscan.io/account/${FEE_WALLET}`} target="_blank" rel="noopener noreferrer"
                className="text-muted-foreground hover:text-primary transition-colors shrink-0">
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
            <p className="text-xs text-muted-foreground">
              Send exactly <strong className="text-foreground font-mono">{planData.sol} SOL</strong> to the address above. Paste the transaction signature below to unlock the session.
            </p>
          </div>

          {/* Tx hash input */}
          <Field label="Payment Transaction Signature"
            tooltip="The Solana transaction hash (signature) from your fee payment. 88 base58 characters.">
            <input
              className="bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors w-full"
              placeholder="Paste transaction signature (88 chars)..."
              value={feeHash}
              onChange={(e) => setFeeHash(e.target.value)}
            />
            {feePaid && (
              <div className="flex items-center gap-2 text-xs text-buy mt-1">
                <CheckCircle className="w-3.5 h-3.5" /> Payment hash recorded.
              </div>
            )}
          </Field>

          <div className="flex justify-between">
            <button onClick={goBack} className="text-sm text-muted-foreground hover:text-foreground transition-colors">Back</button>
            <button onClick={goNext} disabled={!feePaid}
              className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-40">
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── STEP 6: CONFIRM ───────────────────────────────────────────────── */}
      {step === "confirm" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Confirm &amp; Launch</h2>
            <p className="text-sm text-muted-foreground">Review all parameters before the bot starts trading.</p>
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
            <ConfigRow label="Plan" value={plan.charAt(0).toUpperCase() + plan.slice(1) + " — " + planData.sol + " SOL"} />
          </div>

          {/* Bot execution flow preview */}
          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-primary" />
              <span className="text-xs font-semibold">Execution Flow</span>
            </div>
            <div className="flex flex-col gap-1.5">
              {[
                { ok: true,  text: "Token validated via Dexscreener" },
                { ok: true,  text: `Raydium V4 pool keys confirmed` },
                { ok: true,  text: `Admin wallet ${adminKeyMode === "generate" ? "generated" : "imported"}` },
                { ok: false, text: `Deposit SOL → admin wallet (confirm on dashboard)` },
                { ok: false, text: `distributeSol() → ${walletCount} wallets × ${perWalletSol} SOL` },
                { ok: false, text: distributeTokens ? "distributeTokens() → split token balance" : "Skip token distribution" },
                { ok: false, text: `dynamicTrade() with ${selectedStrategy.label}` },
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

          <div className="flex justify-between">
            <button onClick={goBack} className="text-sm text-muted-foreground hover:text-foreground transition-colors">Back</button>
            <button
              className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-md text-sm font-bold hover:bg-primary/90 transition-colors glow-cyan-sm"
              onClick={() => alert("Session queued. In production this would start the bot process.")}
            >
              <Zap className="w-4 h-4" /> Launch Session
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
