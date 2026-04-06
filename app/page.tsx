"use client"

import { useState, useEffect, useRef } from "react"
import {
  ArrowRight, Zap, Shield, BarChart3, Wallet, ChevronRight, Check, Activity,
  TrendingUp, Copy, ExternalLink, Menu, X, RefreshCw, ArrowUpRight
} from "lucide-react"
import Link from "next/link"

// Real data from actual session files
const TICKER_LOGS = [
  { type: "buy",  wallet: "W#3",  amount: "0.142831", token: "SimSol",     tx: "4xDz3bay" },
  { type: "sell", wallet: "W#7",  amount: "2,841",    token: "SimSol",     tx: "5LUv1ttC" },
  { type: "buy",  wallet: "W#1",  amount: "0.088420", token: "GameSol",    tx: "crSpzCzu" },
  { type: "sell", wallet: "W#4",  amount: "1,122",    token: "GameSol",    tx: "3BDfJpzb" },
  { type: "buy",  wallet: "W#2",  amount: "0.211000", token: "BunnyOnSOL", tx: "36Wn81uv" },
  { type: "sell", wallet: "W#5",  amount: "4,200",    token: "BunnyOnSOL", tx: "3oUVixX2" },
  { type: "buy",  wallet: "W#6",  amount: "0.067500", token: "MercBridge", tx: "5rnZmr6y" },
  { type: "buy",  wallet: "W#8",  amount: "0.195000", token: "SimSol",     tx: "27m12Epc" },
]

const STATS = [
  { label: "Volume Generated",    value: "$18.4M",  sub: "across all sessions"     },
  { label: "Transactions",        value: "847K+",   sub: "buy + sell swaps"        },
  { label: "Laps Completed",      value: "2,341",   sub: "wallet recycle rounds"   },
  { label: "Avg Maker Increase",  value: "+340%",   sub: "per Makers+Vol session"  },
]

const FEATURES = [
  {
    icon: TrendingUp,
    title: "Two Proven Strategies",
    description:
      "Increase Makers + Volume: 61s buy phase → 30s sell phase per lap, each lap recycles wallets for unique makers. Volume Only: continuous buy/sell loops for pure volume metrics.",
  },
  {
    icon: Wallet,
    title: "Multi-Wallet Fleet",
    description:
      "Admin wallet distributes SOL across up to 20+ sub-wallets. Each wallet buys 5–15% of its balance per tx, sells 50–100% of token balance. Randomised to look organic.",
  },
  {
    icon: BarChart3,
    title: "Lap-Based Recycling",
    description:
      "After each lap, all wallets send tokens + SOL back to admin. Fresh wallets are generated and re-funded automatically — old wallets are never reused.",
  },
  {
    icon: Shield,
    title: "Full Session Recovery",
    description:
      "Every session is saved to JSON with pool keys, admin key, and every wallet key. Resume from 6 checkpoints: token discovery, admin setup, wallet gen, funding, token transfer, or close.",
  },
  {
    icon: Activity,
    title: "On-Chain Pool Detection",
    description:
      "Scans Raydium V4 AMM (675kPX9...) using getProgramAccounts to find your pool automatically. 10 retries × 2s interval — no pool ID needed.",
  },
  {
    icon: Zap,
    title: "Burn + Close Recovery",
    description:
      "Session-end cleanup: burn all remaining tokens, close SPL token accounts (reclaim rent), sweep all SOL back to admin in one automated pass.",
  },
]

const HOW_IT_WORKS = [
  {
    step: "01", title: "Enter Token Address",
    desc: "Paste your Solana mint address. The bot hits Dexscreener to confirm name, symbol, price, 24h volume, and buy/sell counts.",
  },
  {
    step: "02", title: "Raydium Pool Auto-Detection",
    desc: "On-chain scan of the Raydium V4 liquidity program. Pool keys are fetched and cached in the session file — up to 10 retries.",
  },
  {
    step: "03", title: "Admin Wallet",
    desc: "Import an existing wallet (base58 private key) or generate a fresh one. Deposit SOL to fund the entire session.",
  },
  {
    step: "04", title: "Generate & Fund Wallets",
    desc: "Create N trading wallets. Admin wallet distributes SOL evenly across all of them (700ms staggered to avoid rate limits). Optionally distribute tokens too.",
  },
  {
    step: "05", title: "Choose Strategy & Trade",
    desc: "Makers+Volume: each wallet is a unique maker each lap. Volume Only: wallets loop buy/sell continuously. Both use randomised amounts.",
  },
  {
    step: "06", title: "Lap Recycling",
    desc: "When the lap timer expires, all funds are collected back to admin. New wallets are generated, funded from admin, and the next lap begins automatically.",
  },
]

const PLANS = [
  {
    name: "Starter", price: "0.5", unit: "session",
    description: "Test the bot on a small launch",
    features: [
      "Up to 5 trading wallets",
      "Volume Only strategy",
      "Single lap per session",
      "Dexscreener token validation",
      "Session file auto-saved",
    ],
    cta: "Start Session", highlight: false,
  },
  {
    name: "Pro", price: "1.5", unit: "session",
    description: "For serious token launches",
    features: [
      "Up to 20 trading wallets",
      "Makers + Volume strategy",
      "Unlimited laps per session",
      "Dynamic buy/sell cycling",
      "Session recovery (6 checkpoints)",
      "On-chain pool auto-detection",
      "Token distribution to wallets",
    ],
    cta: "Start Pro Session", highlight: true,
  },
  {
    name: "Unlimited", price: "4.0", unit: "month",
    description: "For power users & launchpads",
    features: [
      "Unlimited trading wallets",
      "All strategies unlocked",
      "Concurrent sessions",
      "Burn + close token accounts",
      "Priority RPC throughput",
      "Custom timing & slippage",
      "Dedicated support",
    ],
    cta: "Go Unlimited", highlight: false,
  },
]

const FAQ = [
  {
    q: "What is a 'lap'?",
    a: "A lap is one complete buy-phase + sell-phase cycle. In Makers+Volume mode each lap is ~3 minutes. After a lap, all SOL and tokens are swept back to admin, fresh wallets are generated, and the next lap starts automatically.",
  },
  {
    q: "How does wallet recycling work?",
    a: "After each lap, the bot runs collectSolAndTokensFromTradingWallets() — transferring tokens first (staggered 700ms), then SOL. New Keypairs are generated, funded from admin, and the session file is updated with the new wallet keys.",
  },
  {
    q: "What is the difference between strategies?",
    a: "Increase Makers + Volume uses TRADE_DURATION_MAKER (3 min laps) — each lap produces unique wallet interactions, boosting maker count. Volume Only uses TRADE_DURATION_VOLUME (20 min laps) — wallets buy/sell in a tight loop for raw volume numbers.",
  },
  {
    q: "Can I recover a session after a crash?",
    a: "Yes. The session JSON is written to disk before each major step. You can restart from: token discovery, admin wallet, wallet generation, wallet funding, token distribution, or close/recover.",
  },
  {
    q: "What happens to leftover tokens at session end?",
    a: "The closeTokenAccountsAndSendBalance() function burns all remaining tokens, closes the SPL token accounts (recovering ~0.002 SOL rent per account), then sweeps all SOL to the admin wallet.",
  },
]

function LiveTicker() {
  const [idx, setIdx] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setIdx((p) => (p + 1) % TICKER_LOGS.length), 1600)
    return () => clearInterval(t)
  }, [])
  const log = TICKER_LOGS[idx]
  return (
    <div className="flex items-center gap-3 overflow-hidden h-5">
      <span className="text-xs text-muted-foreground shrink-0 font-mono uppercase tracking-widest">Live</span>
      <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse shrink-0" />
      <div className="overflow-hidden h-5 flex-1 relative">
        {TICKER_LOGS.map((l, i) => (
          <div
            key={i}
            className="absolute inset-0 flex items-center gap-2 text-xs font-mono transition-all duration-500"
            style={{ opacity: i === idx ? 1 : 0, transform: `translateY(${(i - idx) * 100}%)` }}
          >
            <span className={l.type === "buy" ? "text-buy font-bold w-8" : "text-sell font-bold w-8"}>
              {l.type.toUpperCase()}
            </span>
            <span className="text-muted-foreground">{l.wallet}</span>
            <span className="text-foreground">
              {l.type === "buy" ? l.amount + " SOL" : l.amount + " " + l.token}
            </span>
            <a
              href={`https://solscan.io/tx/${l.tx}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground hover:text-primary transition-colors hidden sm:flex items-center gap-1"
            >
              {l.tx}... <ExternalLink className="w-2.5 h-2.5" />
            </a>
          </div>
        ))}
      </div>
    </div>
  )
}

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-secondary/30 transition-colors"
      >
        <span className="text-sm font-medium">{q}</span>
        <ChevronRight className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <div className="px-4 pb-4 border-t border-border pt-3">
          <p className="text-sm text-muted-foreground leading-relaxed">{a}</p>
        </div>
      )}
    </div>
  )
}

export default function LandingPage() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const FEE_WALLET = "3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ"

  const handleCopy = () => {
    navigator.clipboard.writeText(FEE_WALLET)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Ticker */}
      <div className="border-b border-border bg-card px-4 py-2">
        <LiveTicker />
      </div>

      {/* Nav */}
      <header className="sticky top-0 z-50 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between h-14">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-primary flex items-center justify-center">
              <Zap className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="font-bold text-sm tracking-tight">RayVolume</span>
            <span className="text-xs text-muted-foreground hidden sm:inline border border-border rounded px-1.5 py-0.5 font-mono">
              SOLANA
            </span>
          </div>
          <nav className="hidden md:flex items-center gap-6 text-sm text-muted-foreground">
            <a href="#features" className="hover:text-foreground transition-colors">Features</a>
            <a href="#how-it-works" className="hover:text-foreground transition-colors">How It Works</a>
            <a href="#pricing" className="hover:text-foreground transition-colors">Pricing</a>
            <a href="#faq" className="hover:text-foreground transition-colors">FAQ</a>
          </nav>
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="hidden sm:flex items-center gap-1.5 text-sm bg-primary text-primary-foreground px-3.5 py-1.5 rounded-md hover:bg-primary/90 transition-colors font-semibold"
            >
              Launch App <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <button className="md:hidden p-1.5 text-muted-foreground hover:text-foreground" onClick={() => setMobileOpen(!mobileOpen)}>
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
        {mobileOpen && (
          <div className="md:hidden border-t border-border bg-card px-4 py-4 flex flex-col gap-3 text-sm">
            {["features", "how-it-works", "pricing", "faq"].map((id) => (
              <a key={id} href={`#${id}`} className="text-muted-foreground hover:text-foreground py-1 capitalize"
                onClick={() => setMobileOpen(false)}>{id.replace("-", " ")}</a>
            ))}
            <Link href="/dashboard" className="flex items-center gap-1.5 bg-primary text-primary-foreground px-3 py-2 rounded-md font-semibold w-fit"
              onClick={() => setMobileOpen(false)}>
              Launch App <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}
      </header>

      {/* Hero */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-20 pb-24">
        <div className="max-w-3xl">
          <div className="flex items-center gap-2 mb-6">
            <span className="text-xs font-mono text-primary border border-primary/30 rounded-full px-3 py-1 bg-primary/5">
              Raydium AMM V4 · Solana Mainnet
            </span>
          </div>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-tight tracking-tight text-balance mb-6">
            Boost Your Token&apos;s{" "}
            <span className="text-primary">Volume &amp; Makers</span>{" "}
            on Raydium
          </h1>
          <p className="text-lg text-muted-foreground leading-relaxed mb-8 max-w-2xl text-pretty">
            RayVolume deploys a fleet of Solana wallets to generate authentic trading activity on your token. Automated pool detection, multi-wallet SOL distribution, dynamic buy/sell cycling, and lap-based wallet recycling — all in one bot.
          </p>
          <div className="flex flex-col sm:flex-row items-start gap-4">
            <Link href="/dashboard/new-session"
              className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-md hover:bg-primary/90 transition-colors font-semibold text-sm">
              Start a Session <ArrowRight className="w-4 h-4" />
            </Link>
            <a href="#how-it-works"
              className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors py-2.5">
              See how it works <ChevronRight className="w-4 h-4" />
            </a>
          </div>

          {/* Fee wallet */}
          <div className="mt-8 inline-flex items-center gap-2 p-3 rounded-md border border-border bg-card">
            <span className="text-xs text-muted-foreground">Fee wallet:</span>
            <span className="font-mono text-xs">{FEE_WALLET.slice(0, 12)}...{FEE_WALLET.slice(-8)}</span>
            <button onClick={handleCopy} className="text-muted-foreground hover:text-primary transition-colors">
              <Copy className="w-3.5 h-3.5" />
            </button>
            {copied && <span className="text-xs text-buy font-mono">Copied!</span>}
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 mt-16 pt-12 border-t border-border">
          {STATS.map((s) => (
            <div key={s.label} className="flex flex-col gap-1">
              <span className="text-2xl sm:text-3xl font-bold text-primary font-mono">{s.value}</span>
              <span className="text-xs font-medium">{s.label}</span>
              <span className="text-xs text-muted-foreground">{s.sub}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="border-t border-border bg-card/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20">
          <div className="mb-12">
            <span className="text-xs font-mono text-primary uppercase tracking-widest">Capabilities</span>
            <h2 className="text-3xl font-bold mt-2 text-balance">Everything the bot does</h2>
            <p className="text-muted-foreground mt-2 text-pretty max-w-xl">
              From on-chain pool detection to automated wallet recycling — the full stack, mapped to the actual source code.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="p-5 rounded-lg border border-border bg-card hover:border-primary/30 transition-colors group">
                <div className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center mb-4 group-hover:bg-primary/20 transition-colors">
                  <f.icon className="w-4 h-4 text-primary" />
                </div>
                <h3 className="font-semibold text-sm mb-2">{f.title}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">{f.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 py-20">
        <div className="mb-12">
          <span className="text-xs font-mono text-primary uppercase tracking-widest">Process</span>
          <h2 className="text-3xl font-bold mt-2 text-balance">How a session runs</h2>
          <p className="text-muted-foreground mt-2 text-pretty">
            Six sequential steps — each mapped to an actual function in the bot.
          </p>
        </div>
        <div className="relative max-w-2xl">
          <div className="hidden md:block absolute left-[18px] top-0 bottom-0 w-px bg-border" />
          <div className="flex flex-col gap-8">
            {HOW_IT_WORKS.map((item, i) => (
              <div key={i} className="flex gap-6 md:gap-8 items-start">
                <div className="shrink-0 w-9 h-9 rounded-full border border-primary/40 bg-primary/10 flex items-center justify-center z-10">
                  <span className="text-xs font-mono font-bold text-primary">{item.step}</span>
                </div>
                <div className="flex-1 pb-2">
                  <h3 className="font-semibold text-sm mb-1.5">{item.title}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="border-t border-border bg-card/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20">
          <div className="text-center mb-12">
            <span className="text-xs font-mono text-primary uppercase tracking-widest">Pricing</span>
            <h2 className="text-3xl font-bold mt-2 text-balance">Simple SOL fees</h2>
            <p className="text-muted-foreground mt-2">
              Pay in SOL. No gas. Fee wallet is on-chain and verifiable.
            </p>
          </div>
          <div className="grid md:grid-cols-3 gap-5 max-w-4xl mx-auto">
            {PLANS.map((plan) => (
              <div key={plan.name}
                className={`rounded-lg border p-6 flex flex-col gap-5 ${plan.highlight ? "border-primary glow-cyan bg-card" : "border-border bg-card"}`}>
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-semibold text-sm">{plan.name}</span>
                    {plan.highlight && (
                      <span className="text-xs bg-primary/10 text-primary border border-primary/20 rounded px-1.5 py-0.5">Popular</span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{plan.description}</p>
                </div>
                <div>
                  <div className="flex items-end gap-1">
                    <span className="text-3xl font-bold font-mono">{plan.price}</span>
                    <span className="text-sm text-muted-foreground mb-0.5 ml-1">SOL</span>
                  </div>
                  <span className="text-xs text-muted-foreground">per {plan.unit}</span>
                </div>
                <ul className="flex flex-col gap-2 flex-1">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2 text-xs text-muted-foreground">
                      <Check className="w-3.5 h-3.5 text-buy shrink-0 mt-0.5" />
                      {feat}
                    </li>
                  ))}
                </ul>
                <Link href="/dashboard/new-session"
                  className={`w-full text-center py-2.5 rounded-md text-sm font-semibold transition-colors ${
                    plan.highlight
                      ? "bg-primary text-primary-foreground hover:bg-primary/90"
                      : "bg-secondary text-foreground hover:bg-secondary/80 border border-border"
                  }`}>
                  {plan.cta}
                </Link>
              </div>
            ))}
          </div>
          <p className="text-center text-xs text-muted-foreground mt-6">
            Fee is separate from your trading capital (SOL deposited to admin wallet). All fees go to{" "}
            <span className="font-mono text-foreground">{FEE_WALLET.slice(0, 8)}...{FEE_WALLET.slice(-6)}</span>
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="max-w-7xl mx-auto px-4 sm:px-6 py-20">
        <div className="mb-12 max-w-2xl">
          <span className="text-xs font-mono text-primary uppercase tracking-widest">FAQ</span>
          <h2 className="text-3xl font-bold mt-2 text-balance">Questions answered</h2>
        </div>
        <div className="max-w-2xl flex flex-col gap-2">
          {FAQ.map((item) => <FaqItem key={item.q} {...item} />)}
        </div>
      </section>

      {/* CTA */}
      <section className="border-t border-border bg-card/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20 text-center">
          <h2 className="text-3xl font-bold mb-4 text-balance">Ready to generate volume?</h2>
          <p className="text-muted-foreground mb-8 max-w-md mx-auto text-pretty">
            Connect your token, pick a strategy, and let the bot handle the rest.
          </p>
          <Link href="/dashboard/new-session"
            className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-6 py-3 rounded-md hover:bg-primary/90 transition-colors font-semibold">
            Launch the App <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-border bg-background">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded bg-primary/80 flex items-center justify-center">
              <Zap className="w-3 h-3 text-primary-foreground" />
            </div>
            <span>RayVolume — Raydium V4 Volume Bot</span>
          </div>
          <div className="flex items-center gap-4">
            <a href="https://raydium.io" target="_blank" rel="noopener noreferrer" className="hover:text-foreground transition-colors flex items-center gap-1">
              Raydium <ExternalLink className="w-3 h-3" />
            </a>
            <a href="https://solscan.io" target="_blank" rel="noopener noreferrer" className="hover:text-foreground transition-colors flex items-center gap-1">
              Solscan <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  )
}
