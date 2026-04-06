"use client"

import { useState } from "react"
import { Search, AlertCircle, CheckCircle, ChevronRight, Loader, Info, Eye, EyeOff, ArrowRight, Zap, TrendingUp } from "lucide-react"
import Link from "next/link"

type Step = "token" | "strategy" | "wallets" | "payment" | "confirm"

const STEPS: { id: Step; label: string }[] = [
  { id: "token", label: "Token" },
  { id: "strategy", label: "Strategy" },
  { id: "wallets", label: "Wallets" },
  { id: "payment", label: "Payment" },
  { id: "confirm", label: "Confirm" },
]

const STRATEGIES = [
  {
    id: "INCREASE_MAKERS_VOLUME",
    label: "Increase Makers + Volume",
    description:
      "Generates unique wallet interactions AND volume. Best for boosting maker count and organic-looking activity. Buy duration: 61s, Sell duration: 30s.",
    icon: TrendingUp,
    recommended: true,
  },
  {
    id: "INCREASE_VOLUME_ONLY",
    label: "Volume Only",
    description:
      "Maximizes raw trading volume without focusing on maker count. Wallets buy/sell in a tight loop. Ideal for pure volume metrics.",
    icon: Zap,
    recommended: false,
  },
]

const WALLET_PRESETS = [2, 5, 10, 15, 20]

const PLAN_COSTS: Record<string, string> = {
  starter: "0.5",
  pro: "1.5",
  unlimited: "4.0",
}

const FEE_WALLET = "3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ"

interface TokenData {
  name: string
  symbol: string
  price: string
  volume24h: string
  priceChange24h: string
  buys24h: number
  sells24h: number
}

export default function NewSessionPage() {
  const [step, setStep] = useState<Step>("token")
  const [tokenAddress, setTokenAddress] = useState("")
  const [tokenData, setTokenData] = useState<TokenData | null>(null)
  const [tokenLoading, setTokenLoading] = useState(false)
  const [tokenError, setTokenError] = useState("")

  const [strategy, setStrategy] = useState("INCREASE_MAKERS_VOLUME")
  const [walletCount, setWalletCount] = useState(5)
  const [solAmount, setSolAmount] = useState("1.0")
  const [adminKeyMode, setAdminKeyMode] = useState<"import" | "generate">("generate")
  const [adminPrivateKey, setAdminPrivateKey] = useState("")
  const [showKey, setShowKey] = useState(false)

  const [plan, setPlan] = useState("pro")
  const [feePaid, setFeePaid] = useState(false)
  const [feeHash, setFeeHash] = useState("")

  const currentStepIndex = STEPS.findIndex((s) => s.id === step)

  const simulateFetchToken = async () => {
    if (!tokenAddress || tokenAddress.length < 32) {
      setTokenError("Please enter a valid Solana token address (32-44 chars).")
      return
    }
    setTokenLoading(true)
    setTokenError("")
    setTokenData(null)
    await new Promise((r) => setTimeout(r, 1200))
    setTokenData({
      name: "SimSol",
      symbol: "SIMSOL",
      price: "0.000142",
      volume24h: "84,210",
      priceChange24h: "+12.4",
      buys24h: 1823,
      sells24h: 1412,
    })
    setTokenLoading(false)
  }

  const goNext = () => {
    const idx = STEPS.findIndex((s) => s.id === step)
    if (idx < STEPS.length - 1) setStep(STEPS[idx + 1].id)
  }
  const goBack = () => {
    const idx = STEPS.findIndex((s) => s.id === step)
    if (idx > 0) setStep(STEPS[idx - 1].id)
  }

  return (
    <div className="p-4 sm:p-6 max-w-3xl">
      {/* Step progress */}
      <div className="flex items-center gap-0 mb-8 overflow-x-auto pb-1">
        {STEPS.map((s, i) => (
          <div key={s.id} className="flex items-center shrink-0">
            <button
              onClick={() => { if (i <= currentStepIndex) setStep(s.id) }}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                s.id === step
                  ? "bg-primary/10 text-primary border border-primary/20"
                  : i < currentStepIndex
                  ? "text-foreground"
                  : "text-muted-foreground"
              }`}
            >
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold ${
                i < currentStepIndex ? "bg-buy text-primary-foreground" : s.id === step ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
              }`}>
                {i < currentStepIndex ? "+" : i + 1}
              </span>
              {s.label}
            </button>
            {i < STEPS.length - 1 && <ChevronRight className="w-3.5 h-3.5 text-muted-foreground mx-1 shrink-0" />}
          </div>
        ))}
      </div>

      {/* Step: Token */}
      {step === "token" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Enter Token Address</h2>
            <p className="text-sm text-muted-foreground">
              Paste the Solana mint address of the token you want to boost. We will validate it via Dexscreener and detect the Raydium pool.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Token Contract Address</label>
            <div className="flex gap-2">
              <input
                className="flex-1 bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
                placeholder="8NA9qCzenHTb1mp85yCazu5iMzZgUpXZUeufxFBWRu9t"
                value={tokenAddress}
                onChange={(e) => { setTokenAddress(e.target.value); setTokenError(""); setTokenData(null) }}
              />
              <button
                onClick={simulateFetchToken}
                disabled={tokenLoading}
                className="flex items-center gap-1.5 bg-primary text-primary-foreground px-4 py-2.5 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 shrink-0"
              >
                {tokenLoading ? <Loader className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                {tokenLoading ? "Searching..." : "Validate"}
              </button>
            </div>
            {tokenError && (
              <div className="flex items-center gap-2 text-xs text-destructive">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />{tokenError}
              </div>
            )}
          </div>

          {tokenData && (
            <div className="rounded-lg border border-buy/30 bg-buy/5 p-4 flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-buy shrink-0" />
                <span className="text-sm font-semibold text-buy">Token Confirmed</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  { label: "Name", value: tokenData.name },
                  { label: "Symbol", value: tokenData.symbol },
                  { label: "Price (USD)", value: "$" + tokenData.price },
                  { label: "24h Volume", value: "$" + tokenData.volume24h },
                  { label: "24h Change", value: tokenData.priceChange24h + "%" },
                  { label: "Buys / Sells", value: tokenData.buys24h + " / " + tokenData.sells24h },
                ].map((item) => (
                  <div key={item.label} className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted-foreground">{item.label}</span>
                    <span className="text-sm font-mono font-medium">{item.value}</span>
                  </div>
                ))}
              </div>
              <div className="flex items-start gap-2 p-3 rounded-md bg-card border border-border text-xs text-muted-foreground">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-primary" />
                Pool keys will be auto-detected from Raydium V4 on-chain. Up to 10 retries with 2s intervals.
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button onClick={goNext} disabled={!tokenData} className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-40">
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step: Strategy */}
      {step === "strategy" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Choose Trading Strategy</h2>
            <p className="text-sm text-muted-foreground">Select how the bot cycles through buys and sells across your wallet fleet.</p>
          </div>
          <div className="flex flex-col gap-3">
            {STRATEGIES.map((s) => (
              <button key={s.id} onClick={() => setStrategy(s.id)} className={`w-full text-left p-4 rounded-lg border transition-colors ${strategy === s.id ? "border-primary bg-primary/5" : "border-border bg-card hover:border-border/80"}`}>
                <div className="flex items-start gap-3">
                  <div className={`w-8 h-8 rounded flex items-center justify-center shrink-0 ${strategy === s.id ? "bg-primary/20" : "bg-secondary"}`}>
                    <s.icon className={`w-4 h-4 ${strategy === s.id ? "text-primary" : "text-muted-foreground"}`} />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{s.label}</span>
                      {s.recommended && <span className="text-xs bg-primary/10 text-primary border border-primary/20 rounded px-1.5 py-0.5">Recommended</span>}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{s.description}</p>
                  </div>
                  <div className={`w-4 h-4 rounded-full border-2 shrink-0 mt-0.5 ${strategy === s.id ? "border-primary bg-primary" : "border-border"}`} />
                </div>
              </button>
            ))}
          </div>
          <div className="flex justify-between">
            <button onClick={goBack} className="text-sm text-muted-foreground hover:text-foreground transition-colors">Back</button>
            <button onClick={goNext} className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors">
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step: Wallets */}
      {step === "wallets" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Wallet Configuration</h2>
            <p className="text-sm text-muted-foreground">Set the number of trading wallets and the total SOL to distribute across them.</p>
          </div>
          <div className="flex flex-col gap-3">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Number of Trading Wallets</label>
            <div className="flex gap-2 flex-wrap">
              {WALLET_PRESETS.map((n) => (
                <button key={n} onClick={() => setWalletCount(n)} className={`px-4 py-2 rounded-md text-sm font-mono font-medium border transition-colors ${walletCount === n ? "bg-primary/10 border-primary text-primary" : "bg-card border-border text-muted-foreground hover:text-foreground"}`}>
                  {n}
                </button>
              ))}
              <input type="number" min={1} max={50} value={walletCount} onChange={(e) => setWalletCount(parseInt(e.target.value) || 1)} className="w-20 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono text-center focus:outline-none focus:border-primary transition-colors" />
            </div>
            <p className="text-xs text-muted-foreground">
              Each wallet receives <strong className="text-foreground font-mono">{((parseFloat(solAmount) || 0) / walletCount).toFixed(4)} SOL</strong>. Wallets are recycled after each lap.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Total SOL to Distribute</label>
            <div className="flex items-center gap-2">
              <input type="number" min={0.01} step={0.1} value={solAmount} onChange={(e) => setSolAmount(e.target.value)} className="w-40 bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
              <span className="text-sm text-muted-foreground">SOL</span>
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Admin Wallet</label>
            <div className="flex gap-2">
              {(["generate", "import"] as const).map((mode) => (
                <button key={mode} onClick={() => setAdminKeyMode(mode)} className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${adminKeyMode === mode ? "bg-primary/10 border-primary text-primary" : "bg-card border-border text-muted-foreground hover:text-foreground"}`}>
                  {mode === "generate" ? "Generate new" : "Import existing"}
                </button>
              ))}
            </div>
            {adminKeyMode === "import" && (
              <div className="flex gap-2">
                <input type={showKey ? "text" : "password"} placeholder="Base58 private key..." value={adminPrivateKey} onChange={(e) => setAdminPrivateKey(e.target.value)} className="flex-1 bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder-muted-foreground focus:outline-none focus:border-primary transition-colors" />
                <button onClick={() => setShowKey(!showKey)} className="px-3 border border-border rounded-md bg-card text-muted-foreground hover:text-foreground transition-colors">
                  {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            )}
            {adminKeyMode === "generate" && (
              <p className="text-xs text-muted-foreground p-3 rounded-md border border-border bg-card">
                A fresh admin wallet will be generated. Deposit SOL to it before the session starts. Keys will be displayed on the confirm screen.
              </p>
            )}
          </div>
          <div className="flex justify-between">
            <button onClick={goBack} className="text-sm text-muted-foreground hover:text-foreground transition-colors">Back</button>
            <button onClick={goNext} className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors">
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step: Payment */}
      {step === "payment" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Pay Session Fee</h2>
            <p className="text-sm text-muted-foreground">Send the session fee to the RayVolume treasury wallet before your session is activated.</p>
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Session Plan</label>
            <div className="grid grid-cols-3 gap-2">
              {Object.entries(PLAN_COSTS).map(([key, cost]) => (
                <button key={key} onClick={() => setPlan(key)} className={`p-3 rounded-md border text-left transition-colors ${plan === key ? "border-primary bg-primary/5" : "border-border bg-card hover:border-border/80"}`}>
                  <p className="text-xs text-muted-foreground capitalize">{key}</p>
                  <p className="text-lg font-bold font-mono">{cost}</p>
                  <p className="text-xs text-muted-foreground">SOL</p>
                </button>
              ))}
            </div>
          </div>
          <div className="p-4 rounded-lg border border-border bg-card flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground uppercase tracking-wide">Send to Fee Wallet</span>
              <span className="text-xs font-mono text-primary">{PLAN_COSTS[plan]} SOL</span>
            </div>
            <div className="flex items-center gap-2 p-2.5 rounded-md bg-input border border-border">
              <span className="text-xs font-mono text-foreground break-all flex-1">{FEE_WALLET}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Send exactly <strong className="text-foreground">{PLAN_COSTS[plan]} SOL</strong> to the address above. This fee is separate from your trading capital.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Payment Transaction Hash</label>
            <input className="bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder-muted-foreground focus:outline-none focus:border-primary transition-colors" placeholder="Paste Solana transaction signature..." value={feeHash} onChange={(e) => { setFeeHash(e.target.value); setFeePaid(e.target.value.length > 20) }} />
            {feePaid && (
              <div className="flex items-center gap-2 text-xs text-buy">
                <CheckCircle className="w-3.5 h-3.5" />Payment hash recorded. You can proceed.
              </div>
            )}
          </div>
          <div className="flex justify-between">
            <button onClick={goBack} className="text-sm text-muted-foreground hover:text-foreground transition-colors">Back</button>
            <button onClick={goNext} disabled={!feePaid} className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-40">
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step: Confirm */}
      {step === "confirm" && (
        <div className="flex flex-col gap-6">
          <div>
            <h2 className="text-lg font-semibold mb-1">Confirm Session</h2>
            <p className="text-sm text-muted-foreground">Review all parameters before launching.</p>
          </div>
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            {[
              { label: "Token", value: tokenData?.name ?? tokenAddress },
              { label: "Token Address", value: tokenAddress.slice(0, 16) + "..." + tokenAddress.slice(-8) },
              { label: "Strategy", value: strategy === "INCREASE_MAKERS_VOLUME" ? "Makers + Volume" : "Volume Only" },
              { label: "Trading Wallets", value: walletCount + " wallets" },
              { label: "SOL to Distribute", value: solAmount + " SOL" },
              { label: "SOL per Wallet", value: ((parseFloat(solAmount) || 0) / walletCount).toFixed(4) + " SOL" },
              { label: "Admin Wallet", value: adminKeyMode === "generate" ? "Auto-generated" : "Imported" },
              { label: "Session Plan", value: plan.charAt(0).toUpperCase() + plan.slice(1) },
              { label: "Fee Paid", value: PLAN_COSTS[plan] + " SOL" },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between px-4 py-3 border-b border-border last:border-0">
                <span className="text-xs text-muted-foreground">{row.label}</span>
                <span className="text-xs font-mono font-medium">{row.value}</span>
              </div>
            ))}
          </div>
          <div className="flex items-start gap-2 p-3 rounded-md border border-primary/20 bg-primary/5 text-xs text-muted-foreground">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-primary" />
            After launching, deposit SOL to the admin wallet when prompted. The bot will not start until the wallet is funded and pool keys are detected.
          </div>
          <div className="flex justify-between">
            <button onClick={goBack} className="text-sm text-muted-foreground hover:text-foreground transition-colors">Back</button>
            <Link href="/dashboard/sessions" className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors">
              Launch Session <Zap className="w-4 h-4" />
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}
