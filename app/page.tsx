"use client"

import { useState, useEffect, useRef } from "react"
import {
  ArrowRight, Zap, Shield, ChevronRight, Check,
  TrendingUp, ExternalLink, Menu, X, Rocket, Snowflake,
  Flame, Eye, Activity, ChevronDown,
  Layers, Bot, Target, Coins, Droplets,
  Globe, BarChart3, Lock
} from "lucide-react"
import Link from "next/link"
import { motion, useInView } from "framer-motion"

// ── Animated Section wrapper ──────────────────────────────────────────────────
function FadeIn({
  children, delay = 0, className = "", y = 24,
}: { children: React.ReactNode; delay?: number; className?: string; y?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, margin: "-60px" })
  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y }}
      animate={inView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.5, delay, ease: [0.25, 0.46, 0.45, 0.94] }}
      className={className}
    >
      {children}
    </motion.div>
  )
}

// ── Live SOL price from CoinGecko (free, no key) ─────────────────────────────
function useSolPrice() {
  const [data, setData] = useState<{ price: number; change24h: number } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true",
      { signal: controller.signal },
    )
      .then((r) => r.json())
      .then((d: any) => {
        if (d?.solana) setData({ price: d.solana.usd, change24h: d.solana.usd_24h_change })
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  return data
}

// ── Live Solana TPS ───────────────────────────────────────────────────────────
function useSolanaTps() {
  const [tps, setTps] = useState<number | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetch("https://api.mainnet-beta.solana.com", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getRecentPerformanceSamples", params: [4] }),
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((d: any) => {
        const samples = d?.result
        if (samples?.length) {
          const avg = samples.reduce((s: number, x: any) => s + x.numTransactions / x.samplePeriodSecs, 0) / samples.length
          setTps(Math.round(avg))
        }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  return tps
}

// ── Live Solana slot (ticking) ────────────────────────────────────────────────
function useSolanaSlot() {
  const [slot, setSlot] = useState<number | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const fetchSlot = () => {
      fetch("https://api.mainnet-beta.solana.com", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot" }),
        signal: controller.signal,
      })
        .then((r) => r.json())
        .then((d: any) => { if (d?.result) setSlot(d.result) })
        .catch(() => {})
    }
    fetchSlot()
    const iv = setInterval(fetchSlot, 2000)
    return () => { clearInterval(iv); controller.abort() }
  }, [])
  return slot
}

// ── pump.fun live feed ────────────────────────────────────────────────────────
interface PumpStreamEvent {
  type: "new" | "migration"
  name: string
  symbol: string
  mcap: number
  mint: string
  at: number
}

function usePumpPortalFeed() {
  const [events, setEvents] = useState<PumpStreamEvent[]>([])
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    let alive = true
    const ws = new WebSocket("wss://pumpportal.fun/api/data")

    ws.onopen = () => {
      if (!alive) return
      setConnected(true)
      // Keep one websocket connection and subscribe to multiple streams.
      ws.send(JSON.stringify({ method: "subscribeNewToken" }))
      ws.send(JSON.stringify({ method: "subscribeMigration" }))
    }

    ws.onclose = () => {
      if (!alive) return
      setConnected(false)
    }

    ws.onerror = () => {
      if (!alive) return
      setConnected(false)
    }

    ws.onmessage = (evt) => {
      if (!alive) return
      try {
        const data = JSON.parse(String(evt.data))
        const eventType = String(data?.txType || "").toLowerCase()
        const isMigration =
          eventType.includes("migrate") ||
          eventType.includes("migration") ||
          String(data?.method || "").toLowerCase().includes("migration")

        const next: PumpStreamEvent = {
          type: isMigration ? "migration" : "new",
          name: data?.name || "Unknown",
          symbol: data?.symbol || "???",
          mcap: Number(data?.marketCapUsd || data?.usd_market_cap || 0),
          mint: data?.mint || data?.ca || "",
          at: Date.now(),
        }

        setEvents((prev) => [next, ...prev].slice(0, 18))
      } catch {
        // Ignore malformed packets.
      }
    }

    return () => {
      alive = false
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ method: "unsubscribeNewToken" }))
          ws.send(JSON.stringify({ method: "unsubscribeMigration" }))
        }
      } catch {
        // Ignore close-time send failures.
      }
      ws.close()
    }
  }, [])

  return { events, connected }
}

// ── Hero candlestick chart ────────────────────────────────────────────────────
type HeroCandle = { o: number; h: number; l: number; c: number }

const SEED_CANDLES: HeroCandle[] = [
  { o: 22, h: 25, l: 20, c: 24 },
  { o: 24, h: 28, l: 21, c: 27 },
  { o: 27, h: 28, l: 22, c: 24 },
  { o: 24, h: 32, l: 22, c: 30 },
  { o: 30, h: 35, l: 28, c: 33 },
  { o: 33, h: 37, l: 31, c: 36 },
  { o: 36, h: 37, l: 31, c: 33 },
  { o: 33, h: 43, l: 31, c: 41 },
  { o: 41, h: 47, l: 38, c: 45 },
  { o: 45, h: 51, l: 42, c: 49 },
  { o: 49, h: 53, l: 46, c: 52 },
  { o: 52, h: 53, l: 47, c: 49 },
  { o: 49, h: 60, l: 47, c: 58 },
  { o: 58, h: 67, l: 56, c: 65 },
  { o: 65, h: 72, l: 62, c: 70 },
]

const BULL_COLOR = "hsl(142,76%,46%)"
const BEAR_COLOR = "hsl(4,86%,58%)"
const GRID_COLOR = "hsl(220,13%,18%)"

function TerminalPreview() {
  const [tick, setTick] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, margin: "-100px" })

  useEffect(() => {
    if (!inView) return
    const iv = setInterval(() => setTick((v) => v + 1), 700)
    return () => clearInterval(iv)
  }, [inView])

  // Live candle builds upward in a cycle, then resets and a new one forms
  const CYCLE = 22
  const phase = tick % CYCLE
  const cycleCount = Math.floor(tick / CYCLE)
  const liveO = 70 + cycleCount * 5
  const liveC = liveO + 1.5 + (phase / CYCLE) * 9 + Math.sin(phase * 0.5) * 1.5
  const liveH = liveC + 1.5 + Math.abs(Math.sin(phase * 0.9)) * 1.5
  const liveL = liveO - 1 - Math.abs(Math.sin(phase * 0.3)) * 0.8

  const allCandles: HeroCandle[] = [...SEED_CANDLES, { o: liveO, h: liveH, l: liveL, c: liveC }]

  // SVG layout constants
  const CW = 11
  const GAP = 3
  const STRIDE = CW + GAP
  const CHART_H = 82
  const VOL_H = 16
  const TOTAL_H = CHART_H + 6 + VOL_H
  const CHART_W = allCandles.length * STRIDE + 4

  const allPrices = allCandles.flatMap((c) => [c.h, c.l])
  const minP = Math.min(...allPrices) - 3
  const maxP = Math.max(...allPrices) + 3
  const range = maxP - minP
  const toY = (p: number) => (1 - (p - minP) / range) * CHART_H

  const maxVol = Math.max(...allCandles.map((c) => Math.abs(c.c - c.o) * 2 + Math.abs(c.h - c.l)))
  const pctGain = (((liveC - SEED_CANDLES[0].o) / SEED_CANDLES[0].o) * 100).toFixed(1)

  return (
    <div ref={ref} className="relative rounded-xl border border-border bg-[hsl(220,16%,4%)] overflow-hidden glow-cyan noise">
      {/* Header */}
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border bg-card/60">
        <TrendingUp className="w-3.5 h-3.5 text-buy" />
        <span className="text-[11px] text-foreground font-bold tracking-widest">NOVO / SOL</span>
        <span className="text-[12px] font-mono text-buy font-bold ml-1">{liveC.toFixed(4)}</span>
        <span className="ml-auto flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" />
          <span className="text-[10px] text-muted-foreground font-mono">LIVE</span>
        </span>
      </div>

      <div className="p-3 h-[340px] flex flex-col gap-3">
        {/* Metrics */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "24h Change", value: `+${pctGain}%`, color: "text-buy" },
            { label: "Makers", value: `${120 + tick}`, color: "text-primary" },
            { label: "Volume", value: `$${(2.1 + tick * 0.04).toFixed(2)}M`, color: "text-amber" },
          ].map((m) => (
            <div key={m.label} className="rounded-lg border border-border bg-card/40 p-2">
              <div className="text-[9px] text-muted-foreground uppercase tracking-wider">{m.label}</div>
              <div className={`text-[13px] font-mono font-bold ${m.color}`}>{m.value}</div>
            </div>
          ))}
        </div>

        {/* Candlestick chart */}
        <div className="relative flex-1 rounded-lg border border-border bg-[hsl(220,16%,3%)] overflow-hidden">
          <svg
            viewBox={`0 0 ${CHART_W + 32} ${TOTAL_H}`}
            className="w-full h-full"
            preserveAspectRatio="xMidYMid meet"
          >
            <defs>
              <filter id="glowBuy" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="1.5" result="coloredBlur" />
                <feMerge>
                  <feMergeNode in="coloredBlur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Horizontal grid */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => (
              <line
                key={t}
                x1="0" y1={t * CHART_H}
                x2={CHART_W + 32} y2={t * CHART_H}
                stroke={GRID_COLOR} strokeWidth="0.5"
              />
            ))}

            {/* Right-axis price labels */}
            {[0.2, 0.5, 0.8].map((t) => {
              const price = maxP - t * range
              return (
                <text
                  key={t}
                  x={CHART_W + 4} y={t * CHART_H + 3}
                  style={{ fontSize: 4.5, fill: "hsl(215,15%,50%)", fontFamily: "monospace" }}
                >
                  {price.toFixed(0)}
                </text>
              )
            })}

            {/* Candles */}
            {allCandles.map((c, i) => {
              const bull = c.c >= c.o
              const color = bull ? BULL_COLOR : BEAR_COLOR
              const x = 4 + i * STRIDE
              const bTop = toY(Math.max(c.o, c.c))
              const bBot = toY(Math.min(c.o, c.c))
              const bH = Math.max(1, bBot - bTop)
              const isLive = i === allCandles.length - 1
              return (
                <g key={i} filter={isLive ? "url(#glowBuy)" : undefined}>
                  <line
                    x1={x + CW / 2} y1={toY(c.h)}
                    x2={x + CW / 2} y2={toY(c.l)}
                    stroke={color} strokeWidth="0.8"
                  />
                  <rect
                    x={x} y={bTop} width={CW} height={bH}
                    fill={bull ? color : "none"}
                    stroke={color} strokeWidth="0.8"
                    rx="0.8"
                  />
                </g>
              )
            })}

            {/* Current price dashed line */}
            <line
              x1="0" y1={toY(liveC)}
              x2={CHART_W} y2={toY(liveC)}
              stroke={BULL_COLOR} strokeWidth="0.5"
              strokeDasharray="2,2" opacity="0.55"
            />

            {/* Price tag */}
            <rect x={CHART_W} y={toY(liveC) - 4} width={30} height={8} fill={BULL_COLOR} rx="2" />
            <text
              x={CHART_W + 15} y={toY(liveC) + 2.8}
              style={{ fontSize: 4.5, fill: "hsl(220,15%,5%)", fontFamily: "monospace", fontWeight: "bold" }}
              textAnchor="middle"
            >
              {liveC.toFixed(2)}
            </text>

            {/* Volume bars */}
            {allCandles.map((c, i) => {
              const bull = c.c >= c.o
              const vol = Math.abs(c.c - c.o) * 2 + Math.abs(c.h - c.l)
              const vH = Math.max(1, (vol / maxVol) * VOL_H)
              const x = 4 + i * STRIDE
              return (
                <rect
                  key={i}
                  x={x} y={CHART_H + 6 + VOL_H - vH}
                  width={CW} height={vH}
                  fill={bull ? BULL_COLOR : BEAR_COLOR}
                  opacity="0.35" rx="0.5"
                />
              )
            })}
          </svg>
        </div>

        {/* Order flow row */}
        <div className="rounded-lg border border-border bg-card/40 px-3 py-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="text-buy">▲ Buys&nbsp;{34 + tick}</span>
            <span className="text-muted-foreground text-[9px] tracking-widest">ORDER FLOW</span>
            <span className="text-sell">▼ Sells&nbsp;{12 + (tick % 8)}</span>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Animated counter ──────────────────────────────────────────────────────────
function AnimatedNumber({ value, suffix = "" }: { value: number; suffix?: string }) {
  const [current, setCurrent] = useState(0)
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })

  useEffect(() => {
    if (!inView) return
    const duration = 1500
    const steps = 40
    const increment = value / steps
    let step = 0
    const timer = setInterval(() => {
      step++
      setCurrent(step >= steps ? value : Math.round(increment * step))
      if (step >= steps) clearInterval(timer)
    }, duration / steps)
    return () => clearInterval(timer)
  }, [inView, value])

  return <span ref={ref}>{current.toLocaleString()}{suffix}</span>
}

// ── Market ticker bar ─────────────────────────────────────────────────────────
function MarketTicker() {
  const sol = useSolPrice()
  const tps = useSolanaTps()
  const slot = useSolanaSlot()

  const items = [
    { label: "SOL", value: sol ? `$${sol.price.toFixed(2)}` : "—", change: sol?.change24h },
    { label: "Network TPS", value: tps ? tps.toLocaleString() : "—" },
    { label: "Slot", value: slot ? slot.toLocaleString() : "—" },
    { label: "Pools", value: "AMM V4 · CLMM · CPMM · PumpSwap" },
    { label: "Protection", value: "Jito MEV Bundles" },
    { label: "Price", value: "Free forever" },
  ]

  return (
    <div className="border-y border-border bg-card/40 overflow-hidden">
      <div className="flex animate-marquee whitespace-nowrap py-2.5">
        {[...items, ...items].map((item, i) => (
          <div key={i} className="flex items-center gap-3 mx-6">
            <span className="text-xs text-muted-foreground">{item.label}</span>
            <span className="text-xs font-mono font-semibold text-foreground">{item.value}</span>
            {"change" in item && item.change != null && (
              <span className={`text-xs font-mono ${item.change >= 0 ? "text-buy" : "text-sell"}`}>
                {item.change >= 0 ? "+" : ""}{item.change.toFixed(1)}%
              </span>
            )}
            <span className="text-border">│</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Data ──────────────────────────────────────────────────────────────────────

const CAPABILITIES = [
  {
    icon: Bot,
    title: "20+ wallets generating organic volume",
    description: "Multi-wallet trading that looks real on DexScreener. Each wallet buys and sells independently with randomized amounts.",
    tag: "Volume Bot",
  },
  {
    icon: Target,
    title: "Auto-detect any Raydium pool type",
    description: "Paste a token address — the bot identifies AMM V4, CLMM, CPMM, or PumpSwap automatically. No pool ID needed.",
    tag: "Auto-Detect",
  },
  {
    icon: Flame,
    title: "Jito MEV-protected atomic bundles",
    description: "Token creation + pool deployment + snipe buys land in the same block. Front-runners can\u2019t see your transactions.",
    tag: "Jito Bundles",
  },
  {
    icon: Eye,
    title: "Stealth engine — invisible on-chain",
    description: "Funding jitter ±25%, timing jitter ±20%, dust holder retention, per-lap wallet recycling. Indistinguishable from organic.",
    tag: "Stealth",
  },
  {
    icon: Snowflake,
    title: "Freeze snipers and monitor new buyers",
    description: "Batch-freeze whales above a threshold, freeze by % of supply, or auto-monitor to freeze new buyers as they appear.",
    tag: "Freeze Authority",
  },
  {
    icon: Layers,
    title: "Token-2022 compatible",
    description: "Full support for both Token and Token-2022 program accounts. Freeze, thaw, and manage holders across both standards.",
    tag: "Token-2022",
  },
]

const FAQ = [
  {
    q: "Is this Raydium volume bot really free?",
    a: "Yes. No subscriptions, no API keys, no hidden fees. You only need SOL in your admin wallet for standard Solana network transaction fees and Jito tips. Every tool — volume bot, token launch, freeze authority — is included at zero cost.",
  },
  {
    q: "Which Raydium pools and DEXs are supported?",
    a: "Four pool types on Raydium: AMM V4 (legacy), CLMM (concentrated liquidity), CPMM (constant product), and PumpSwap (pump.fun graduated AMM). All auto-detected from your token address — no pool ID needed.",
  },
  {
    q: "Should I launch on pump.fun or Raydium?",
    a: "pump.fun creates a bonding curve token that graduates to PumpSwap when the market cap hits the threshold — great for viral, community-driven launches. Raydium CPMM lets you mint an SPL token and create a liquidity pool directly — more control over supply and pricing.",
  },
  {
    q: "How does the volume bot avoid detection on DexScreener?",
    a: "Funding jitter (±25% per wallet), lap timing jitter (±20%), randomised buy/sell amounts, per-lap wallet recycling, and dust retention on old wallets. The on-chain footprint looks like organic retail trading on DexScreener crypto charts.",
  },
  {
    q: "What happens if my session crashes mid-trade?",
    a: "Session state is auto-saved to JSON before every major step. You can resume from 6 checkpoints: token discovery, admin wallet, wallet generation, funding, token distribution, or close/recovery. All keys are AES-256-GCM encrypted.",
  },
  {
    q: "Can I freeze individual token holders?",
    a: "Yes, if your token has freeze authority. You can freeze/thaw individual accounts, batch-freeze all accounts above a balance threshold or above a percentage of total supply, or enable auto-monitor to freeze new buyers as they appear. Both Token and Token-2022 programs are supported.",
  },
  {
    q: "How long does a pump.fun token launch take?",
    a: "About 5 minutes end-to-end. Fill in token details, set your dev buy amount and snipe wallets, and launch. The bot handles IPFS upload, transaction building, and Jito bundle submission. Your token + snipe buys land in one block.",
  },
  {
    q: "Where does my SOL go during volume trading?",
    a: "Your SOL stays in your own wallets. It distributes to your trading wallets for volume, then sweeps back to your admin wallet after each lap. Optional cold wallet auto-sweep for extra safety. You control your keys at all times.",
  },
]

// ── Lifecycle pipeline step ───────────────────────────────────────────────────
function PipelineStep({
  icon: Icon, label, sublabel, active, href, isLast,
}: {
  icon: React.ElementType; label: string; sublabel: string
  active?: boolean; href: string; isLast?: boolean
}) {
  return (
    <div className="flex items-center gap-0">
      <Link href={href} className="group flex flex-col items-center gap-2 min-w-[100px]">
        <div className={`w-12 h-12 rounded-xl border flex items-center justify-center transition-all duration-300 group-hover:-translate-y-1 group-hover:shadow-lg ${
          active
            ? "border-primary bg-primary/15 shadow-lg shadow-primary/20 group-hover:shadow-primary/40"
            : "border-border bg-card group-hover:border-primary/40 group-hover:shadow-primary/20"
        }`}>
          <Icon className={`w-5 h-5 ${active ? "text-primary" : "text-muted-foreground group-hover:text-primary"} transition-colors`} />
        </div>
        <div className="text-center">
          <div className={`text-xs font-semibold ${active ? "text-primary" : "text-foreground"}`}>{label}</div>
          <div className="text-[10px] text-muted-foreground">{sublabel}</div>
        </div>
      </Link>
      {!isLast && (
        <div className="flex sm:items-center sm:-mt-5 sm:mx-1 items-center my-1 sm:my-0">
          <ChevronDown className="w-4 h-4 text-border sm:hidden" />
          <ChevronRight className="w-4 h-4 text-border hidden sm:block" />
        </div>
      )}
    </div>
  )
}

// ── FAQ Item ──────────────────────────────────────────────────────────────────

function FaqItem({ q, a, index }: { q: string; a: string; index: number }) {
  const [open, setOpen] = useState(false)
  return (
    <FadeIn delay={index * 0.05}>
      <div className="border border-border rounded-lg overflow-hidden hover:border-primary/20 transition-colors">
        <button
          onClick={() => setOpen(!open)}
          className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-secondary/30 transition-colors"
        >
          <span className="text-sm font-medium pr-4">{q}</span>
          <ChevronDown className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
        </button>
        {open && (
          <div className="px-5 pb-4 border-t border-border pt-3">
            <p className="text-sm text-muted-foreground leading-relaxed">{a}</p>
          </div>
        )}
      </div>
    </FadeIn>
  )
}

// ── pump.fun live launches feed ───────────────────────────────────────────────
function PumpFunFeed() {
  const { events, connected } = usePumpPortalFeed()
  if (!events.length) {
    return (
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border bg-card/60">
          <Flame className="w-3.5 h-3.5 text-amber" />
          <span className="text-xs font-semibold">pump.fun + PumpSwap Live Stream</span>
          <span className={`ml-auto w-1.5 h-1.5 rounded-full ${connected ? "bg-buy animate-pulse" : "bg-amber"}`} />
        </div>
        <div className="p-4 text-xs text-muted-foreground">Waiting for live events from PumpPortal websocket...</div>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border bg-card/60">
        <Flame className="w-3.5 h-3.5 text-amber" />
        <span className="text-xs font-semibold">pump.fun + PumpSwap Live Stream</span>
        <span className={`ml-auto w-1.5 h-1.5 rounded-full ${connected ? "bg-buy animate-pulse" : "bg-amber"}`} />
      </div>
      <div className="divide-y divide-border max-h-[340px] overflow-hidden">
        {events.map((event, i) => (
          <div key={`${event.mint}-${event.at}-${i}`} className="flex items-center gap-3 px-4 py-2.5 text-xs hover:bg-secondary/20 transition-colors" style={{ animation: `slide-up 0.3s ease-out ${i * 0.03}s both` }}>
            <div className="w-6 h-6 rounded-full bg-muted flex items-center justify-center">
              {event.type === "migration"
                ? <Droplets className="w-3 h-3 text-primary" />
                : <Rocket className="w-3 h-3 text-amber" />}
            </div>
            <div className="flex-1 min-w-0">
              <span className="font-semibold text-foreground truncate block">{event.name}</span>
              <span className="text-muted-foreground">
                ${event.symbol} · {event.type === "migration" ? "PumpSwap Migration" : "New Token"}
              </span>
            </div>
            {event.mcap > 0 && (
              <span className="font-mono text-buy shrink-0">
                ${event.mcap >= 1000 ? `${(event.mcap / 1000).toFixed(1)}K` : event.mcap.toFixed(0)}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Data ──────────────────────────────────────────────────────────────────────

export default function LandingPage() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const sol = useSolPrice()

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* ── Nav ─────────────────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between h-14">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded bg-primary flex items-center justify-center">
              <Zap className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="font-bold text-sm tracking-tight">RayVolume</span>
            {sol && (
              <span className="hidden sm:flex items-center gap-1.5 text-xs font-mono text-muted-foreground border border-border rounded px-2 py-0.5">
                SOL ${sol.price.toFixed(2)}
                <span className={sol.change24h >= 0 ? "text-buy" : "text-sell"}>
                  {sol.change24h >= 0 ? "↑" : "↓"}{Math.abs(sol.change24h).toFixed(1)}%
                </span>
              </span>
            )}
          </div>
          <nav className="hidden md:flex items-center gap-6 text-sm text-muted-foreground">
            <a href="#volume-bot" className="hover:text-foreground transition-colors">Volume Bot</a>
            <a href="#pumpfun" className="hover:text-foreground transition-colors">pump.fun</a>
            <a href="#raydium" className="hover:text-foreground transition-colors">Raydium</a>
            <a href="#freeze" className="hover:text-foreground transition-colors">Freeze</a>
            <a href="#faq" className="hover:text-foreground transition-colors">FAQ</a>
          </nav>
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="hidden sm:flex items-center gap-1.5 text-sm bg-primary text-primary-foreground px-4 py-1.5 rounded-md hover:bg-primary/90 transition-colors font-semibold"
            >
              Open Dashboard <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <button className="md:hidden p-1.5 text-muted-foreground hover:text-foreground" onClick={() => setMobileOpen(!mobileOpen)}>
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
        {mobileOpen && (
          <div className="md:hidden border-t border-border bg-card px-4 py-4 flex flex-col gap-3 text-sm">
            {[
              { id: "volume-bot", label: "Volume Bot" },
              { id: "pumpfun", label: "pump.fun" },
              { id: "raydium", label: "Raydium" },
              { id: "freeze", label: "Freeze" },
              { id: "faq", label: "FAQ" },
            ].map((item) => (
              <a key={item.id} href={`#${item.id}`} className="text-muted-foreground hover:text-foreground py-1"
                onClick={() => setMobileOpen(false)}>{item.label}</a>
            ))}
            <Link href="/dashboard" className="flex items-center gap-1.5 bg-primary text-primary-foreground px-3 py-2 rounded-md font-semibold w-fit"
              onClick={() => setMobileOpen(false)}>
              Open Dashboard <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}
      </header>

      {/* ── Market Ticker ──────────────────────────────────────────────────── */}
      <MarketTicker />

      {/* ── Hero ───────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 grid-overlay opacity-40" />
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[500px] bg-primary/5 rounded-full blur-[120px]" />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 pt-16 sm:pt-24 pb-12">
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
            <div>
              <FadeIn>
                <div className="flex items-center gap-2 mb-6 flex-wrap">
                  <span className="text-xs font-mono text-primary border border-primary/30 rounded-full px-3 py-1.5 bg-primary/5 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                    Live on Solana Mainnet
                  </span>
                  <span className="text-xs font-mono text-muted-foreground border border-border rounded-full px-3 py-1.5">
                    v2.0 — Raydium · pump.fun · PumpSwap
                  </span>
                </div>
              </FadeIn>

              <FadeIn delay={0.1}>
                <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-bold leading-[1.1] tracking-tight mb-6">
                  Free{" "}
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary via-cyan to-primary animate-gradient">
                    Solana Volume Bot
                  </span>
                  {" "}for Raydium &amp; pump.fun
                </h1>
              </FadeIn>

              <FadeIn delay={0.2}>
                <p className="text-lg text-muted-foreground leading-relaxed mb-6 max-w-xl">
                  Launch tokens, generate organic trading volume, manage freeze authority — the full
                  Solana token lifecycle from one dashboard. Works with{" "}
                  <strong className="text-foreground">Raydium</strong>,{" "}
                  <strong className="text-foreground">pump.fun</strong>, and{" "}
                  <strong className="text-foreground">PumpSwap</strong>.{" "}
                  <strong className="text-foreground">Always free.</strong>
                </p>
              </FadeIn>

              <FadeIn delay={0.25}>
                <p className="text-sm text-muted-foreground mb-4 font-medium">
                  What do you need?
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8">
                  <Link href="/dashboard/pumpfun" className="group flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:border-primary/40 transition-all hover:-translate-y-0.5 duration-200">
                    <div className="w-9 h-9 rounded-lg bg-purple-500/15 flex items-center justify-center shrink-0">
                      <Rocket className="w-4 h-4 text-purple-400" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold group-hover:text-primary transition-colors">Launch on pump.fun</div>
                      <div className="text-[10px] text-muted-foreground">Bonding curve + Jito snipe</div>
                    </div>
                  </Link>
                  <Link href="/dashboard/create-token" className="group flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:border-primary/40 transition-all hover:-translate-y-0.5 duration-200">
                    <div className="w-9 h-9 rounded-lg bg-buy/15 flex items-center justify-center shrink-0">
                      <Coins className="w-4 h-4 text-buy" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold group-hover:text-primary transition-colors">Launch on Raydium</div>
                      <div className="text-[10px] text-muted-foreground">Mint SPL + CPMM pool</div>
                    </div>
                  </Link>
                  <Link href="/dashboard/volume" className="group flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:border-primary/40 transition-all hover:-translate-y-0.5 duration-200">
                    <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
                      <TrendingUp className="w-4 h-4 text-primary" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold group-hover:text-primary transition-colors">I have a token</div>
                      <div className="text-[10px] text-muted-foreground">Paste address → volume</div>
                    </div>
                  </Link>
                </div>
              </FadeIn>

              <FadeIn delay={0.35}>
                <div className="flex items-center gap-6 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-buy" /> No API keys</span>
                  <span className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-buy" /> No subscriptions</span>
                  <span className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-buy" /> Self-custodial</span>
                </div>
              </FadeIn>
            </div>

            <FadeIn delay={0.3} y={0}>
              <div className="lg:ml-auto w-full max-w-xl animate-float" style={{ animationDuration: "6s" }}>
                <TerminalPreview />
              </div>
            </FadeIn>
          </div>
        </div>
      </section>

      {/* ── Lifecycle Pipeline ─────────────────────────────────────────────── */}
      <section className="border-y border-border bg-card/30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          <FadeIn>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-0">
              <PipelineStep icon={Rocket} label="CREATE" sublabel="Launch token" href="/dashboard/pumpfun" active />
              <PipelineStep icon={Droplets} label="LIQUIDITY" sublabel="Add pool" href="/dashboard/create-pool" />
              <PipelineStep icon={TrendingUp} label="VOLUME" sublabel="Push trades" href="/dashboard/volume" />
              <PipelineStep icon={Shield} label="PROTECT" sublabel="Freeze auth" href="/dashboard/freeze" isLast />
            </div>
            <p className="text-center text-xs text-muted-foreground mt-4">Jump in at any stage — each tool works independently</p>
          </FadeIn>
        </div>
      </section>

      {/* ── Stats Bar ──────────────────────────────────────────────────────── */}
      <section className="border-b border-border bg-card/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
            {[
              { value: 4, label: "Pool Types", sub: "AMM V4 · CLMM · CPMM · PumpSwap" },
              { value: 2, label: "Launch Modes", sub: "pump.fun + Raydium CPMM" },
              { value: 6, label: "Recovery Points", sub: "AES-256-GCM encrypted checkpoints" },
              { value: 0, label: "Cost", sub: "Free forever — only pay gas + Jito tips", display: "$0" },
            ].map((stat, i) => (
              <FadeIn key={stat.label} delay={i * 0.1}>
                <div className="flex flex-col gap-1.5">
                  <span className="text-3xl sm:text-4xl font-bold text-primary font-mono">
                    {stat.display || <AnimatedNumber value={stat.value} />}
                  </span>
                  <span className="text-sm font-medium">{stat.label}</span>
                  <span className="text-xs text-muted-foreground">{stat.sub}</span>
                </div>
              </FadeIn>
            ))}
          </div>
        </div>
      </section>

      {/* ── pump.fun Lifecycle ─────────────────────────────────────────────── */}
      <section id="pumpfun" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
        <div className="grid lg:grid-cols-2 gap-12 items-center">
          <FadeIn>
            <div>
              <div className="flex items-center gap-2 mb-4">
                <Flame className="w-5 h-5 text-amber" />
                <span className="text-xs font-mono text-amber uppercase tracking-widest">pump.fun Lifecycle</span>
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold mb-4 text-balance">
                Launch on pump.fun, push volume, graduate
              </h2>
              <p className="text-muted-foreground mb-8 text-pretty leading-relaxed">
                Create a bonding curve token with built-in sniper wallets, push organic volume to climb
                DexScreener charts, then auto-graduate to PumpSwap. The bot detects graduation and
                switches pool types automatically.
              </p>
              <div className="flex flex-col gap-4 mb-8">
                {[
                  { step: "01", text: "Create token — Name, symbol, image. Jito bundles your dev buy + 3 snipe wallets in one block.", color: "text-purple-400" },
                  { step: "02", text: "Push volume — 20+ wallets generate organic trading. Watch your candles on DexScreener.", color: "text-buy" },
                  { step: "03", text: "Graduate — Auto-detected when bonding curve fills. Bot switches to PumpSwap seamlessly.", color: "text-primary" },
                  { step: "04", text: "Protect — Freeze snipers, revoke authorities, sweep SOL back to your admin wallet.", color: "text-amber" },
                ].map((item, i) => (
                  <FadeIn key={i} delay={i * 0.1}>
                    <div className="flex items-start gap-3 text-sm">
                      <span className={`text-xs font-mono font-bold ${item.color} shrink-0 mt-0.5`}>{item.step}</span>
                      <span className="text-muted-foreground">{item.text}</span>
                    </div>
                  </FadeIn>
                ))}
              </div>
              <Link href="/dashboard/pumpfun"
                className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:text-primary/80 transition-colors">
                Launch on pump.fun <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </FadeIn>
          <FadeIn delay={0.2}>
            <PumpFunFeed />
          </FadeIn>
        </div>
      </section>

      {/* ── Raydium Lifecycle ──────────────────────────────────────────────── */}
      <section id="raydium" className="border-t border-border bg-card/30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
          <div className="grid lg:grid-cols-2 gap-12 items-start">
            <FadeIn>
              <div>
                <div className="flex items-center gap-2 mb-4">
                  <BarChart3 className="w-5 h-5 text-buy" />
                  <span className="text-xs font-mono text-buy uppercase tracking-widest">Raydium Lifecycle</span>
                </div>
                <h2 className="text-3xl sm:text-4xl font-bold mb-4 text-balance">
                  Mint a token, create a Raydium pool, push volume
                </h2>
                <p className="text-muted-foreground mb-8 text-pretty leading-relaxed">
                  Full control over your token. Mint an SPL token with custom supply and decimals,
                  deploy a Raydium CPMM liquidity pool, then run the volume bot to build your
                  DexScreener chart. Self-buy at launch with Jito-bundled snipe wallets.
                </p>
                <div className="flex flex-col gap-4 mb-8">
                  {[
                    { step: "01", text: "Mint token — Name, symbol, supply, decimals. Optionally revoke mint & freeze authority.", color: "text-buy" },
                    { step: "02", text: "Create pool — Set SOL liquidity, snipe wallets, burn LP. Jito bundle: pool + buys in one block.", color: "text-primary" },
                    { step: "03", text: "Push volume — Same volume bot, auto-detects CPMM. Your candles appear on DexScreener instantly.", color: "text-amber" },
                  ].map((item, i) => (
                    <FadeIn key={i} delay={i * 0.1}>
                      <div className="flex items-start gap-3 text-sm">
                        <span className={`text-xs font-mono font-bold ${item.color} shrink-0 mt-0.5`}>{item.step}</span>
                        <span className="text-muted-foreground">{item.text}</span>
                      </div>
                    </FadeIn>
                  ))}
                </div>
                <div className="flex items-center gap-4">
                  <Link href="/dashboard/create-token"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:text-primary/80 transition-colors">
                    Create Token <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link href="/dashboard/create-pool"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors">
                    Create Pool <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            </FadeIn>

            <FadeIn delay={0.15}>
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border bg-card/60">
                  <Globe className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs font-semibold">DexScreener — Live Chart</span>
                  <span className="ml-auto text-[10px] text-muted-foreground font-mono">Solana</span>
                </div>
                <div className="h-[300px] sm:h-[460px] bg-[hsl(220,16%,4%)]">
                  <iframe
                    src="https://dexscreener.com/solana/so11111111111111111111111111111111111111112?embed=1&theme=dark&trades=1&info=0"
                    className="w-full h-full border-0"
                    title="DexScreener Solana Chart"
                    loading="lazy"
                    sandbox="allow-scripts allow-same-origin"
                  />
                </div>
              </div>
            </FadeIn>
          </div>
        </div>
      </section>

      {/* ── Volume Bot (flagship) ──────────────────────────────────────────── */}
      <section id="volume-bot" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
        <FadeIn>
          <div className="mb-14 text-center max-w-2xl mx-auto">
            <span className="text-xs font-mono text-primary uppercase tracking-widest">Flagship</span>
            <h2 className="text-3xl sm:text-4xl font-bold mt-3 text-balance">
              Solana Volume Bot — any token, any pool
            </h2>
            <p className="text-muted-foreground mt-3 text-pretty">
              Paste any Solana token address. The bot auto-detects the pool type on Raydium or PumpSwap,
              spins up your wallet fleet, and generates organic-looking volume visible on DexScreener.
            </p>
          </div>
        </FadeIn>
        <div className="grid lg:grid-cols-3 gap-5">
          {[
            {
              icon: TrendingUp, title: "Makers + Volume",
              description: "Maximize unique maker count and trading volume simultaneously. Each wallet is a unique maker on DexScreener. Recommended for new tokens.",
              tag: "Strategy A",
              gradient: "from-buy/20 to-primary/20",
            },
            {
              icon: BarChart3, title: "Volume Only",
              description: "Pure volume generation. Fewer wallets, larger trades. Best for tokens that already have maker count but need volume floors on DexScreener crypto charts.",
              tag: "Strategy B",
              gradient: "from-primary/20 to-cyan/20",
            },
            {
              icon: Eye, title: "Stealth Engine",
              description: "Built into every session. Funding jitter ±25%, lap timing jitter ±20%, randomized buy/sell amounts, per-lap wallet recycling, dust holder retention.",
              tag: "Anti-Detection",
              gradient: "from-purple-500/20 to-primary/20",
            },
          ].map((p, i) => (
            <FadeIn key={p.title} delay={i * 0.1}>
              <div className="relative p-6 rounded-xl border border-border bg-card hover:border-primary/40 transition-all group flex flex-col gap-4 hover:-translate-y-1 duration-300">
                <div className={`absolute inset-0 rounded-xl bg-gradient-to-br ${p.gradient} opacity-0 group-hover:opacity-100 transition-opacity duration-500`} />
                <div className="relative flex items-center gap-3">
                  <div className="w-11 h-11 rounded-lg bg-primary/10 flex items-center justify-center group-hover:bg-primary/20 transition-colors">
                    <p.icon className="w-5 h-5 text-primary" />
                  </div>
                  <div>
                    <h3 className="font-semibold">{p.title}</h3>
                    <span className="text-[10px] font-mono text-muted-foreground">{p.tag}</span>
                  </div>
                </div>
                <p className="relative text-sm text-muted-foreground leading-relaxed flex-1">{p.description}</p>
              </div>
            </FadeIn>
          ))}
        </div>
        <FadeIn delay={0.3}>
          <div className="mt-8 text-center">
            <Link href="/dashboard/volume"
              className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-6 py-3 rounded-lg hover:bg-primary/90 transition-all font-semibold text-sm shadow-lg shadow-primary/25 hover:shadow-primary/40 hover:-translate-y-0.5">
              Open Volume Bot <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </FadeIn>
      </section>

      {/* ── Freeze Authority ───────────────────────────────────────────────── */}
      <section id="freeze" className="border-t border-border bg-card/30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <FadeIn>
              <div>
                <div className="flex items-center gap-2 mb-4">
                  <Lock className="w-5 h-5 text-blue-400" />
                  <span className="text-xs font-mono text-blue-400 uppercase tracking-widest">Freeze Authority</span>
                </div>
                <h2 className="text-3xl sm:text-4xl font-bold mb-4 text-balance">
                  Solana token freeze authority manager
                </h2>
                <p className="text-muted-foreground mb-8 text-pretty leading-relaxed">
                  List all on-chain holders for any token you control. Freeze or thaw accounts individually,
                  batch-freeze whales above a balance threshold or percentage of supply, or enable auto-monitor
                  to freeze new buyers as they appear. Supports both Token and Token-2022 programs.
                </p>
                <div className="grid grid-cols-2 gap-3 mb-8">
                  {[
                    { icon: Snowflake, text: "Freeze / thaw any holder" },
                    { icon: Target, text: "Batch-freeze by threshold" },
                    { icon: Activity, text: "Auto-monitor new buyers" },
                    { icon: Layers, text: "Token-2022 compatible" },
                  ].map((item, i) => (
                    <FadeIn key={i} delay={i * 0.08}>
                      <div className="flex items-center gap-2.5 text-sm text-muted-foreground p-3 rounded-lg border border-border bg-card">
                        <item.icon className="w-4 h-4 text-blue-400 shrink-0" />
                        <span>{item.text}</span>
                      </div>
                    </FadeIn>
                  ))}
                </div>
                <Link href="/dashboard/freeze"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:text-primary/80 transition-colors">
                  Manage Freeze Authority <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </FadeIn>
            <FadeIn delay={0.2}>
              <div className="rounded-xl border border-border bg-[hsl(220,16%,4%)] overflow-hidden p-5">
                <div className="text-xs font-mono text-muted-foreground mb-3 flex items-center gap-2">
                  <Snowflake className="w-3.5 h-3.5 text-blue-400" />
                  Holder scan — $MOON
                </div>
                <div className="space-y-2">
                  {[
                    { addr: "7xKm...q9fP", bal: "2,450,000", pct: "2.4%", status: "active" },
                    { addr: "Dex3...8nWr", bal: "1,800,000", pct: "1.8%", status: "frozen" },
                    { addr: "Pump...k2Lv", bal: "950,000", pct: "0.9%", status: "active" },
                    { addr: "9wBn...mR4x", bal: "3,200,000", pct: "3.2%", status: "frozen" },
                    { addr: "Hy5q...nT8c", bal: "420,000", pct: "0.4%", status: "active" },
                  ].map((h, i) => (
                    <div key={i} className="flex items-center gap-3 text-xs font-mono py-1.5 px-2 rounded bg-card/40" style={{ animation: `slide-in-row 0.25s ease-out ${i * 0.08}s both` }}>
                      <span className="text-muted-foreground w-24 truncate">{h.addr}</span>
                      <span className="text-foreground flex-1 text-right">{h.bal}</span>
                      <span className="text-muted-foreground w-10 text-right">{h.pct}</span>
                      <span className={`w-14 text-right ${h.status === "frozen" ? "text-blue-400" : "text-buy"}`}>
                        {h.status === "frozen" ? "❄ frozen" : "✓ active"}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 pt-3 border-t border-border flex items-center justify-between text-[10px] text-muted-foreground font-mono">
                  <span>5 holders scanned</span>
                  <span>2 frozen · 3 active</span>
                </div>
              </div>
            </FadeIn>
          </div>
        </div>
      </section>

      {/* ── Capabilities Grid ──────────────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
        <FadeIn>
          <div className="mb-14 text-center max-w-2xl mx-auto">
            <span className="text-xs font-mono text-primary uppercase tracking-widest">Capabilities</span>
                <h2 className="text-3xl sm:text-4xl font-bold mt-3 text-balance">Raydium and pump.fun capabilities with real on-chain results</h2>
            <p className="text-muted-foreground mt-3 text-pretty">
              Every capability maps to real Solana transactions. No simulations, no fake metrics.
            </p>
          </div>
        </FadeIn>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {CAPABILITIES.map((f, i) => (
            <FadeIn key={f.title} delay={i * 0.08}>
              <div className="p-6 rounded-xl border border-border bg-card hover:border-primary/30 transition-all group hover:-translate-y-0.5 duration-300">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center group-hover:bg-primary/20 transition-colors">
                    <f.icon className="w-5 h-5 text-primary" />
                  </div>
                  <span className="text-[10px] font-mono text-primary bg-primary/10 rounded px-2 py-0.5">{f.tag}</span>
                </div>
                <h3 className="font-semibold mb-2">{f.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{f.description}</p>
              </div>
            </FadeIn>
          ))}
        </div>
      </section>

      {/* ── Pricing ────────────────────────────────────────────────────────── */}
      <section className="border-t border-border bg-card/30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
          <FadeIn>
            <div className="text-center mb-14">
              <span className="text-xs font-mono text-primary uppercase tracking-widest">Pricing</span>
              <h2 className="text-3xl sm:text-4xl font-bold mt-3 text-balance">Free Solana volume bot pricing: $0 forever</h2>
              <p className="text-muted-foreground mt-3 max-w-md mx-auto">
                No upfront fees. No subscriptions. No API keys. Deposit SOL to your own wallet and start.
              </p>
            </div>
          </FadeIn>
        <FadeIn delay={0.15}>
          <div className="flex justify-center max-w-lg mx-auto">
            <div className="rounded-xl border border-primary glow-cyan bg-card p-8 flex flex-col gap-6 w-full relative overflow-hidden">
              <div className="absolute top-0 right-0 w-32 h-32 bg-primary/10 rounded-full blur-[60px]" />
              <div className="relative">
                <div className="flex items-center gap-2.5 mb-1">
                  <span className="font-bold text-lg">Full Access</span>
                  <span className="text-xs bg-primary/15 text-primary border border-primary/20 rounded-full px-2.5 py-0.5 font-semibold">All Tools</span>
                </div>
                <p className="text-sm text-muted-foreground">Everything included — launch, volume, freeze, recovery</p>
              </div>
              <div className="relative">
                <div className="flex items-end gap-1">
                  <span className="text-5xl font-bold font-mono">$0</span>
                  <span className="text-muted-foreground mb-1.5">/forever</span>
                </div>
              </div>
              <ul className="relative flex flex-col gap-2.5 flex-1">
                {[
                  "pump.fun token launch + Jito snipe bundles",
                  "Raydium CPMM token mint + pool creation",
                  "Volume bot — 2 strategies, 4 pool types",
                  "Freeze/thaw authority — Token + Token-2022",
                  "Stealth engine (jitter + dust holders)",
                  "DexScreener integration — live charts",
                  "Session recovery — 6 encrypted checkpoints",
                  "Cold wallet auto-sweep",
                  "Webhook alerts (Discord / Telegram / Slack)",
                  "Dry-run simulation mode",
                ].map((feat) => (
                  <li key={feat} className="flex items-start gap-2.5 text-sm text-muted-foreground">
                    <Check className="w-4 h-4 text-buy shrink-0 mt-0.5" />
                    {feat}
                  </li>
                ))}
              </ul>
              <Link href="/dashboard"
                className="relative w-full text-center py-3 rounded-lg text-sm font-bold bg-primary text-primary-foreground hover:bg-primary/90 transition-all shadow-lg shadow-primary/25 hover:shadow-primary/40">
                Open the Dashboard — Free
              </Link>
            </div>
          </div>
        </FadeIn>
        <p className="text-center text-xs text-muted-foreground mt-8">
          Your SOL stays in your own wallet. Only standard Solana network fees and Jito tips apply.
        </p>
        </div>
      </section>

      {/* ── FAQ ────────────────────────────────────────────────────────────── */}
      <section id="faq" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
        <FadeIn>
          <div className="mb-14 text-center max-w-2xl mx-auto">
            <span className="text-xs font-mono text-primary uppercase tracking-widest">FAQ</span>
            <h2 className="text-3xl sm:text-4xl font-bold mt-3 text-balance">Raydium volume bot and pump.fun launch FAQ</h2>
          </div>
        </FadeIn>
        <div className="max-w-2xl mx-auto flex flex-col gap-3">
          {FAQ.map((item, i) => <FaqItem key={item.q} q={item.q} a={item.a} index={i} />)}
        </div>
      </section>

      {/* ── Final CTA — 3 entry cards ──────────────────────────────────────── */}
      <section className="border-t border-border bg-card/30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
          <FadeIn>
            <div className="text-center mb-12">
              <h2 className="text-3xl sm:text-4xl font-bold mb-4 text-balance">Start your Solana token lifecycle on Raydium or pump.fun</h2>
              <p className="text-muted-foreground max-w-lg mx-auto text-pretty">
                Pick your starting point. Each path guides you through the full lifecycle — or jump in at any stage.
              </p>
            </div>
          </FadeIn>
          <div className="grid sm:grid-cols-3 gap-5 max-w-4xl mx-auto mb-10">
            {[
              {
                icon: Rocket,
                color: "text-purple-400",
                bg: "bg-purple-500/15",
                border: "hover:border-purple-400/40",
                title: "Launch on pump.fun",
                desc: "Bonding curve token with Jito-bundled snipe wallets. Push volume to graduate. ~5 minutes.",
                steps: ["Token Details", "Launch", "Volume", "Graduate"],
                href: "/dashboard/pumpfun",
              },
              {
                icon: Coins,
                color: "text-buy",
                bg: "bg-buy/15",
                border: "hover:border-buy/40",
                title: "Launch on Raydium",
                desc: "Mint SPL token, create CPMM pool, self-buy at launch, push volume. Full control.",
                steps: ["Mint Token", "Create Pool", "Volume"],
                href: "/dashboard/create-token",
              },
              {
                icon: TrendingUp,
                color: "text-primary",
                bg: "bg-primary/15",
                border: "hover:border-primary/40",
                title: "I already have a token",
                desc: "Paste your token address. Auto-detect pool type. Start the volume bot in minutes.",
                steps: ["Paste Address", "Configure", "Run"],
                href: "/dashboard/volume",
              },
            ].map((card, i) => (
              <FadeIn key={card.title} delay={i * 0.1}>
                <Link href={card.href}
                  className={`group p-6 rounded-xl border border-border bg-card ${card.border} transition-all flex flex-col gap-4 hover:-translate-y-1 duration-300`}>
                  <div className={`w-12 h-12 rounded-xl ${card.bg} flex items-center justify-center`}>
                    <card.icon className={`w-6 h-6 ${card.color}`} />
                  </div>
                  <div>
                    <h3 className="font-semibold mb-1">{card.title}</h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">{card.desc}</p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap mt-auto">
                    {card.steps.map((step, j) => (
                      <span key={step} className="flex items-center gap-1">
                        <span className="text-[10px] px-2 py-0.5 rounded border border-border bg-background text-muted-foreground">{step}</span>
                        {j < card.steps.length - 1 && <ChevronRight className="w-3 h-3 text-border" />}
                      </span>
                    ))}
                  </div>
                  <span className="flex items-center gap-1 text-xs text-primary font-semibold group-hover:translate-x-0.5 transition-transform mt-1">
                    Get started <ArrowRight className="w-3 h-3" />
                  </span>
                </Link>
              </FadeIn>
            ))}
          </div>
        </div>
      </section>

      {/* ── Footer ─────────────────────────────────────────────────────────── */}
      <footer className="border-t border-border bg-background">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-2.5">
              <div className="w-6 h-6 rounded bg-primary/80 flex items-center justify-center">
                <Zap className="w-3 h-3 text-primary-foreground" />
              </div>
              <span className="text-sm text-muted-foreground">RayVolume — Free Solana Volume Bot for Raydium &amp; pump.fun</span>
            </div>
            <div className="flex items-center gap-5 text-xs text-muted-foreground">
              <a href="https://raydium.io" target="_blank" rel="noopener noreferrer" className="hover:text-foreground transition-colors flex items-center gap-1">
                Raydium <ExternalLink className="w-3 h-3" />
              </a>
              <a href="https://pump.fun" target="_blank" rel="noopener noreferrer" className="hover:text-foreground transition-colors flex items-center gap-1">
                pump.fun <ExternalLink className="w-3 h-3" />
              </a>
              <a href="https://dexscreener.com" target="_blank" rel="noopener noreferrer" className="hover:text-foreground transition-colors flex items-center gap-1">
                DexScreener <ExternalLink className="w-3 h-3" />
              </a>
              <a href="https://jito.network" target="_blank" rel="noopener noreferrer" className="hover:text-foreground transition-colors flex items-center gap-1">
                Jito <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
          <div className="mt-6 pt-6 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
            <p>Built for Solana degens. Not financial advice. Use at your own risk.</p>
            <p className="font-mono">SOL · RAY · PUMP · DEXSCREENER</p>
          </div>
        </div>
      </footer>
    </div>
  )
}
