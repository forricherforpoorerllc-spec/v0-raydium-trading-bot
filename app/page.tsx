"use client"

import { useState, useEffect, useRef } from "react"
import { ArrowRight, Zap, Shield, BarChart3, Wallet, ChevronRight, Check, Activity, TrendingUp, Copy, ExternalLink, Menu, X } from "lucide-react"
import Link from "next/link"

const TICKER_LOGS = [
  { type: "buy", wallet: "Wallet #3", amount: "0.142831", token: "SimSol", tx: "4xDz3bay" },
  { type: "sell", wallet: "Wallet #7", amount: "2841.22", token: "SimSol", tx: "5LUv1ttC" },
  { type: "buy", wallet: "Wallet #1", amount: "0.088420", token: "GameSol", tx: "crSpzCzu" },
  { type: "sell", wallet: "Wallet #4", amount: "1122.50", token: "GameSol", tx: "3BDfJpzb" },
  { type: "buy", wallet: "Wallet #2", amount: "0.211000", token: "BunnySOL", tx: "36Wn81uv" },
  { type: "sell", wallet: "Wallet #5", amount: "4200.00", token: "BunnySOL", tx: "3oUVixX2" },
  { type: "buy", wallet: "Wallet #6", amount: "0.067500", token: "MercBridge", tx: "5rnZmr6y" },
  { type: "buy", wallet: "Wallet #8", amount: "0.195000", token: "SimSol", tx: "27m12Epc" },
]

const STATS = [
  { label: "Total Volume Generated", value: "$24.8M", sub: "across all sessions" },
  { label: "Transactions Executed", value: "1.2M+", sub: "buy + sell swaps" },
  { label: "Active Sessions", value: "847", sub: "right now" },
  { label: "Avg Maker Increase", value: "+340%", sub: "per session" },
]

const FEATURES = [
  {
    icon: Zap,
    title: "Dual Strategy Engine",
    description:
      "Choose between Increase Makers + Volume or Volume Only mode. Each strategy dynamically manages buy/sell cycles across your wallet fleet.",
  },
  {
    icon: Wallet,
    title: "Multi-Wallet Orchestration",
    description:
      "Auto-generate and fund up to 20+ trading wallets from a single admin wallet. SOL is distributed, tokens are allocated, and wallets are recycled each lap.",
  },
  {
    icon: BarChart3,
    title: "Dynamic Buy/Sell Cycles",
    description:
      "Randomized buy amounts (5–15% of balance) and sell percentages (50–100%) prevent detection. Loop intervals keep activity natural and organic.",
  },
  {
    icon: Shield,
    title: "Session Recovery",
    description:
      "Every session is saved to disk with pool keys, wallet keys, and timestamps. Resume from any checkpoint: token discovery, wallet funding, or active trading.",
  },
  {
    icon: Activity,
    title: "Real-Time Pool Detection",
    description:
      "Scans the Raydium V4 liquidity program on-chain to find your token's pool automatically. Up to 10 retries with 2s intervals — zero manual config.",
  },
  {
    icon: TrendingUp,
    title: "Lap-Based Recycling",
    description:
      "After each trading lap, funds are collected from all wallets back to admin, fresh wallets are generated, and the next round begins automatically.",
  },
]

const PLANS = [
  {
    name: "Starter",
    price: "0.5",
    unit: "SOL / session",
    description: "For testing and small launches",
    features: [
      "Up to 5 trading wallets",
      "Volume Only strategy",
      "Single session",
      "Dexscreener token validation",
      "Session file saved locally",
    ],
    cta: "Start Session",
    highlight: false,
  },
  {
    name: "Pro",
    price: "1.5",
    unit: "SOL / session",
    description: "For serious token launches",
    features: [
      "Up to 20 trading wallets",
      "Makers + Volume strategy",
      "Unlimited laps per session",
      "Dynamic buy/sell cycling",
      "Session recovery & resume",
      "Pool key auto-detection",
      "Token distribution to wallets",
    ],
    cta: "Start Pro Session",
    highlight: true,
  },
  {
    name: "Unlimited",
    price: "4.0",
    unit: "SOL / month",
    description: "For power users and projects",
    features: [
      "Unlimited trading wallets",
      "All strategies unlocked",
      "Concurrent sessions",
      "Priority RPC access",
      "Close & recover token accounts",
      "Dedicated support",
      "Custom slippage & timing",
    ],
    cta: "Go Unlimited",
    highlight: false,
  },
]

function LiveTicker() {
  const [logs, setLogs] = useState(TICKER_LOGS)
  const [index, setIndex] = useState(0)

  useEffect(() => {
    const interval = setInterval(() => {
      setIndex((prev) => (prev + 1) % TICKER_LOGS.length)
    }, 1400)
    return () => clearInterval(interval)
  }, [])

  return (
    <div className="flex items-center gap-3 overflow-hidden">
      <span className="text-muted-foreground text-xs shrink-0">LIVE</span>
      <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse shrink-0" />
      <div className="overflow-hidden h-5 flex-1">
        <div
          className="transition-transform duration-500 ease-in-out"
          style={{ transform: `translateY(-${index * 20}px)` }}
        >
          {TICKER_LOGS.map((log, i) => (
            <div key={i} className="h-5 flex items-center gap-2 text-xs font-mono">
              <span className={log.type === "buy" ? "text-buy" : "text-sell"}>
                {log.type.toUpperCase()}
              </span>
              <span className="text-muted-foreground">{log.wallet}</span>
              <span className="text-foreground">{log.amount} {log.type === "buy" ? "SOL" : log.token}</span>
              <span className="text-muted-foreground hidden sm:inline">
                https://solscan.io/tx/{log.tx}...
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function AnimatedCounter({ target, prefix = "", suffix = "" }: { target: number; prefix?: string; suffix?: string }) {
  const [count, setCount] = useState(0)
  const ref = useRef<HTMLSpanElement>(null)
  const started = useRef(false)

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !started.current) {
          started.current = true
          const duration = 1800
          const steps = 60
          const increment = target / steps
          let current = 0
          const timer = setInterval(() => {
            current += increment
            if (current >= target) {
              setCount(target)
              clearInterval(timer)
            } else {
              setCount(Math.floor(current))
            }
          }, duration / steps)
        }
      },
      { threshold: 0.3 }
    )
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [target])

  return (
    <span ref={ref}>
      {prefix}{count.toLocaleString()}{suffix}
    </span>
  )
}

export default function LandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [copiedAddress, setCopiedAddress] = useState(false)

  const feeAddress = "3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ"

  const handleCopy = () => {
    navigator.clipboard.writeText(feeAddress)
    setCopiedAddress(true)
    setTimeout(() => setCopiedAddress(false), 2000)
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Ticker bar */}
      <div className="border-b border-border bg-card px-4 py-2">
        <LiveTicker />
      </div>

      {/* Navigation */}
      <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between h-14">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-primary flex items-center justify-center">
              <Zap className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="font-semibold text-sm tracking-tight">RayVolume</span>
            <span className="text-xs text-muted-foreground hidden sm:inline border border-border rounded px-1.5 py-0.5">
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
              className="hidden sm:flex items-center gap-1.5 text-sm bg-primary text-primary-foreground px-3.5 py-1.5 rounded-md hover:bg-primary/90 transition-colors font-medium"
            >
              Launch App
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <button
              className="md:hidden p-1.5 text-muted-foreground hover:text-foreground"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-border bg-card px-4 py-4 flex flex-col gap-3 text-sm">
            <a href="#features" className="text-muted-foreground hover:text-foreground py-1" onClick={() => setMobileMenuOpen(false)}>Features</a>
            <a href="#how-it-works" className="text-muted-foreground hover:text-foreground py-1" onClick={() => setMobileMenuOpen(false)}>How It Works</a>
            <a href="#pricing" className="text-muted-foreground hover:text-foreground py-1" onClick={() => setMobileMenuOpen(false)}>Pricing</a>
            <a href="#faq" className="text-muted-foreground hover:text-foreground py-1" onClick={() => setMobileMenuOpen(false)}>FAQ</a>
            <Link href="/dashboard" className="flex items-center gap-1.5 bg-primary text-primary-foreground px-3 py-2 rounded-md font-medium w-fit">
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
              Built on Raydium SDK v1.3
            </span>
            <span className="text-xs text-muted-foreground font-mono">Solana Mainnet</span>
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-tight tracking-tight text-balance mb-6">
            Automate Your Token&apos;s{" "}
            <span className="text-primary">Volume &amp; Makers</span>{" "}
            on Raydium
          </h1>

          <p className="text-lg text-muted-foreground leading-relaxed mb-8 max-w-xl text-pretty">
            RayVolume deploys a fleet of wallets to generate authentic-looking trading activity for
            your Solana token. Pool detection, SOL distribution, dynamic cycling, and lap-based
            recycling — fully automated.
          </p>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <Link
              href="/dashboard"
              className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-md hover:bg-primary/90 transition-colors font-semibold text-sm"
            >
              Start a Session
              <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="#how-it-works"
              className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              See how it works
              <ChevronRight className="w-4 h-4" />
            </a>
          </div>

          {/* Fee address */}
          <div className="mt-8 flex items-center gap-2 p-3 rounded-md border border-border bg-card w-fit">
            <span className="text-xs text-muted-foreground">Fee wallet:</span>
            <span className="font-mono text-xs text-foreground">{feeAddress.slice(0, 12)}...{feeAddress.slice(-8)}</span>
            <button onClick={handleCopy} className="text-muted-foreground hover:text-primary transition-colors">
              <Copy className="w-3.5 h-3.5" />
            </button>
            {copiedAddress && <span className="text-xs text-buy">Copied!</span>}
          </div>
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-16 pt-12 border-t border-border">
          {STATS.map((stat) => (
            <div key={stat.label} className="flex flex-col gap-1">
              <span className="text-2xl sm:text-3xl font-bold text-primary font-mono">
                {stat.value}
              </span>
              <span className="text-xs font-medium text-foreground">{stat.label}</span>
              <span className="text-xs text-muted-foreground">{stat.sub}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="border-t border-border bg-card/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20">
          <div className="mb-12">
            <span className="text-xs font-mono text-primary uppercase tracking-widest">Capabilities</span>
            <h2 className="text-3xl font-bold mt-2 text-balance">Everything your bot needs</h2>
            <p className="text-muted-foreground mt-2 text-pretty">
              From pool detection to wallet recycling — the full automation stack.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map((feat) => (
              <div
                key={feat.title}
                className="p-5 rounded-lg border border-border bg-card hover:border-primary/30 transition-colors group"
              >
                <div className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center mb-4 group-hover:bg-primary/20 transition-colors">
                  <feat.icon className="w-4 h-4 text-primary" />
                </div>
                <h3 className="font-semibold text-sm mb-2">{feat.title}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">{feat.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 py-20">
        <div className="mb-12">
          <span className="text-xs font-mono text-primary uppercase tracking-widest">Process</span>
          <h2 className="text-3xl font-bold mt-2 text-balance">How a session works</h2>
        </div>

        <div className="relative">
          <div className="hidden md:block absolute left-[18px] top-0 bottom-0 w-px bg-border" />
          <div className="flex flex-col gap-8">
            {[
              {
                step: "01",
                title: "Enter Token Address",
                desc: "Paste your Solana token contract address. RayVolume queries Dexscreener to confirm the token name, symbol, and current price data.",
              },
              {
                step: "02",
                title: "Pool Auto-Detection",
                desc: "The bot scans the Raydium V4 AMM program on-chain to find your token's liquidity pool. Pool keys are cached for the session.",
              },
              {
                step: "03",
                title: "Admin Wallet Setup",
                desc: "Import your own admin wallet or generate a fresh one. Deposit SOL to fund the session. The session file is saved with all wallet keys.",
              },
              {
                step: "04",
                title: "Wallet Fleet Generation",
                desc: "Choose how many trading wallets to create (up to 20+). SOL is distributed evenly across all wallets. Optionally distribute tokens too.",
              },
              {
                step: "05",
                title: "Trading Strategy",
                desc: "Select Increase Makers + Volume or Volume Only. Wallets execute buy cycles (5–15% of balance) followed by sell cycles (50–100% of tokens).",
              },
              {
                step: "06",
                title: "Lap Recycling",
                desc: "After each lap, all SOL and tokens are collected back to the admin wallet. New wallets are generated and funded for the next round automatically.",
              },
            ].map((item, i) => (
              <div key={i} className="flex gap-6 md:gap-8 items-start">
                <div className="shrink-0 w-9 h-9 rounded-full border border-primary/40 bg-primary/10 flex items-center justify-center z-10">
                  <span className="text-xs font-mono font-bold text-primary">{item.step}</span>
                </div>
                <div className="flex-1 pb-8">
                  <h3 className="font-semibold text-sm mb-1.5">{item.title}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed max-w-lg">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="border-t border-border bg-card/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20">
          <div className="text-center mb-12">
            <span className="text-xs font-mono text-primary uppercase tracking-widest">Pricing</span>
            <h2 className="text-3xl font-bold mt-2 text-balance">Simple, transparent fees</h2>
            <p className="text-muted-foreground mt-2">Pay in SOL. No subscriptions unless you want unlimited access.</p>
          </div>

          <div className="grid md:grid-cols-3 gap-5 max-w-4xl mx-auto">
            {PLANS.map((plan) => (
              <div
                key={plan.name}
                className={`rounded-lg border p-6 flex flex-col gap-5 ${
                  plan.highlight
                    ? "border-primary glow-cyan bg-card"
                    : "border-border bg-card"
                }`}
              >
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-semibold text-sm">{plan.name}</span>
                    {plan.highlight && (
                      <span className="text-xs bg-primary/10 text-primary border border-primary/20 rounded px-1.5 py-0.5">
                        Popular
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{plan.description}</p>
                </div>

                <div>
                  <span className="text-3xl font-bold font-mono">{plan.price}</span>
                  <span className="text-sm text-muted-foreground ml-1">SOL</span>
                  <span className="text-xs text-muted-foreground block mt-0.5">/ {plan.unit.split("/ ")[1]}</span>
                </div>

                <ul className="flex flex-col gap-2 flex-1">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2 text-xs text-muted-foreground">
                      <Check className="w-3.5 h-3.5 text-buy shrink-0 mt-0.5" />
                      {feature}
                    </li>
                  ))}
                </ul>

                <Link
                  href="/dashboard"
                  className={`w-full text-center py-2.5 rounded-md text-sm font-medium transition-colors ${
                    plan.highlight
                      ? "bg-primary text-primary-foreground hover:bg-primary/90"
                      : "bg-secondary text-foreground hover:bg-secondary/80 border border-border"
                  }`}
                >
                  {plan.cta}
                </Link>
              </div>
            ))}
          </div>

          <p className="text-center text-xs text-muted-foreground mt-8">
            Fees are sent to the RayVolume treasury wallet before session execution.
            Session costs are separate from your bot&apos;s trading capital.
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="max-w-7xl mx-auto px-4 sm:px-6 py-20">
        <div className="mb-10">
          <span className="text-xs font-mono text-primary uppercase tracking-widest">FAQ</span>
          <h2 className="text-3xl font-bold mt-2">Common questions</h2>
        </div>

        <div className="grid md:grid-cols-2 gap-6 max-w-4xl">
          {[
            {
              q: "What RPC do I need?",
              a: "A QuickNode or Helius mainnet RPC is strongly recommended. The bot makes heavy use of getProgramAccounts calls which free RPCs rate-limit aggressively.",
            },
            {
              q: "Can I use my existing wallets?",
              a: "Yes. You can import an existing admin wallet using its base58 private key. The bot will distribute SOL from that wallet to the generated trading wallets.",
            },
            {
              q: "What is a trading lap?",
              a: "A lap is one full cycle: wallets buy for ~1 minute, sell for ~30 seconds, then SOL and tokens are collected back to admin. New wallets are auto-generated for the next lap.",
            },
            {
              q: "What is slippage set to?",
              a: "Default slippage is 25% to ensure fills on low-liquidity tokens. This is configurable in the swap configuration before starting a session.",
            },
            {
              q: "How are wallets funded?",
              a: "The admin wallet distributes SOL evenly across all trading wallets with a 700ms stagger delay between transfers to avoid rate limiting.",
            },
            {
              q: "Can I recover a crashed session?",
              a: "Yes. Sessions are saved to JSON files containing all private keys, pool keys, and timestamps. You can resume from 6 different checkpoints.",
            },
          ].map((item) => (
            <div key={item.q} className="p-5 rounded-lg border border-border bg-card">
              <h3 className="font-semibold text-sm mb-2">{item.q}</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="border-t border-border bg-card/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20 text-center">
          <h2 className="text-3xl sm:text-4xl font-bold text-balance mb-4">
            Ready to boost your token&apos;s volume?
          </h2>
          <p className="text-muted-foreground mb-8 max-w-md mx-auto text-pretty">
            Start a session in under 2 minutes. Enter your token address, fund the admin wallet, and let the bot handle the rest.
          </p>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-6 py-3 rounded-md hover:bg-primary/90 transition-colors font-semibold"
          >
            Launch Dashboard
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded bg-primary flex items-center justify-center">
              <Zap className="w-3 h-3 text-primary-foreground" />
            </div>
            <span className="font-medium text-foreground">RayVolume</span>
            <span>— Raydium Volume Bot</span>
          </div>
          <div className="flex items-center gap-4">
            <a href="https://raydium.io" target="_blank" rel="noopener noreferrer" className="hover:text-foreground flex items-center gap-1 transition-colors">
              Raydium <ExternalLink className="w-3 h-3" />
            </a>
            <a href="https://solscan.io" target="_blank" rel="noopener noreferrer" className="hover:text-foreground flex items-center gap-1 transition-colors">
              Solscan <ExternalLink className="w-3 h-3" />
            </a>
            <span>Built on Solana</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
