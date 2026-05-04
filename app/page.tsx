"use client"

import { useState, useEffect, useRef } from "react"
import {
  ArrowRight, Zap, Shield, ChevronRight, Check, CheckCircle,
  TrendingUp, ExternalLink, Menu, X, Rocket, Snowflake,
  Flame, Eye, Activity, ChevronDown,
  Layers, Bot, Target, Coins, Droplets,
  Globe, BarChart3, Lock, Loader2,
  ArrowUpRight, ArrowDownRight, Pause, Square, Upload, Unlock,
} from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { motion, useInView, AnimatePresence } from "framer-motion"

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

// ── Simulated price chart ─────────────────────────────────────────────────────
type Candle = { o: number; h: number; l: number; c: number; v: number }

// 45 OHLC candles
// LAUNCH: 2 dead flat candles → 4 GIANT green rockets to +11,100% → ebb & flow uptrend → ATH ~50,000%
// Chart scale: launch candles are the TALLEST bodies on the chart — impossible to miss
const SEED_CANDLES: Candle[] = [
  // ── Phase 1: Dead on arrival — 2 flat candles ────────────────────
  { o:0.000010, h:0.000011, l:0.000009, c:0.000010, v:0.08 },
  { o:0.000010, h:0.000012, l:0.000009, c:0.000011, v:0.06 },

  // ── Phase 2: LAUNCH ROCKETS — 4 massive green candles, 0→+11,100%
  // Each body is among the tallest on the chart — straight vertical launch
  { o:0.000011, h:0.000056, l:0.000010, c:0.000048, v:2.84 }, // 4.4×
  { o:0.000048, h:0.000238, l:0.000044, c:0.000214, v:5.41 }, // 4.5×
  { o:0.000214, h:0.000804, l:0.000201, c:0.000738, v:7.94 }, // 3.4×
  { o:0.000738, h:0.001341, l:0.000714, c:0.001120, v:9.41 }, // 1.5× → +11,100%

  // ── Phase 3: First pullback — profit-taking, stays above +10,100% ─
  { o:0.001120, h:0.001154, l:0.001038, c:0.001054, v:6.21 },
  { o:0.001054, h:0.001088, l:0.001021, c:0.001031, v:4.84 },
  { o:0.001031, h:0.001068, l:0.001018, c:0.001048, v:3.94 },
  { o:0.001048, h:0.001108, l:0.001038, c:0.001084, v:3.14 },

  // ── Phase 4: Tight base — accumulation (3 candles) ───────────────
  { o:0.001084, h:0.001124, l:0.001071, c:0.001114, v:1.94 },
  { o:0.001114, h:0.001148, l:0.001094, c:0.001108, v:1.64 },
  { o:0.001108, h:0.001168, l:0.001091, c:0.001151, v:1.84 },

  // ── Phase 5: Second leg up (6 candles, 1151→1948) ────────────────
  { o:0.001151, h:0.001328, l:0.001131, c:0.001291, v:3.24 },
  { o:0.001291, h:0.001491, l:0.001264, c:0.001454, v:3.94 },
  { o:0.001454, h:0.001694, l:0.001424, c:0.001648, v:4.41 },
  { o:0.001648, h:0.001894, l:0.001614, c:0.001854, v:4.84 },
  { o:0.001854, h:0.001994, l:0.001814, c:0.001941, v:4.14 },
  { o:0.001941, h:0.002058, l:0.001874, c:0.001888, v:2.94 }, // topping

  // ── Phase 6: Correction (4 candles, natural pullback) ────────────
  { o:0.001888, h:0.001928, l:0.001731, c:0.001754, v:3.84 },
  { o:0.001754, h:0.001801, l:0.001638, c:0.001661, v:3.14 },
  { o:0.001661, h:0.001718, l:0.001621, c:0.001694, v:2.41 },
  { o:0.001694, h:0.001751, l:0.001644, c:0.001671, v:1.84 },

  // ── Phase 7: Recovery coil (3 candles) ───────────────────────────
  { o:0.001671, h:0.001761, l:0.001648, c:0.001731, v:2.04 },
  { o:0.001731, h:0.001851, l:0.001714, c:0.001828, v:2.34 },
  { o:0.001828, h:0.001951, l:0.001808, c:0.001924, v:2.74 },

  // ── Phase 8: Third leg — higher high (6 candles, 1924→2914) ──────
  { o:0.001924, h:0.002148, l:0.001901, c:0.002114, v:4.14 },
  { o:0.002114, h:0.002361, l:0.002084, c:0.002321, v:4.84 },
  { o:0.002321, h:0.002574, l:0.002288, c:0.002531, v:5.14 },
  { o:0.002531, h:0.002764, l:0.002494, c:0.002724, v:5.44 },
  { o:0.002724, h:0.002948, l:0.002688, c:0.002904, v:4.84 },
  { o:0.002904, h:0.003011, l:0.002741, c:0.002761, v:3.64 }, // red

  // ── Phase 9: Pre-ATH base (3 candles) ────────────────────────────
  { o:0.002761, h:0.002838, l:0.002724, c:0.002798, v:2.14 },
  { o:0.002798, h:0.002864, l:0.002761, c:0.002831, v:2.04 },
  { o:0.002831, h:0.002921, l:0.002798, c:0.002888, v:2.34 },

  // ── Phase 10: ATH PUSH — parabolic final leg (6 candles, 2888→5041)
  { o:0.002888, h:0.003241, l:0.002858, c:0.003161, v:5.14 },
  { o:0.003161, h:0.003574, l:0.003124, c:0.003498, v:5.84 },
  { o:0.003498, h:0.003941, l:0.003454, c:0.003864, v:6.41 },
  { o:0.003864, h:0.004348, l:0.003814, c:0.004271, v:6.91 },
  { o:0.004271, h:0.004841, l:0.004211, c:0.004748, v:7.24 },
  { o:0.004748, h:0.005148, l:0.004581, c:0.004888, v:5.84 }, // slight exhaust

  // ── Phase 11: Near ATH — still climbing, chart ends here ─────────
  { o:0.004888, h:0.005014, l:0.004718, c:0.004754, v:4.14 },
  { o:0.004754, h:0.004988, l:0.004714, c:0.004914, v:4.84 },
  { o:0.004914, h:0.005081, l:0.004848, c:0.004981, v:4.41 },
  { o:0.004981, h:0.005248, l:0.004914, c:0.005041, v:5.14 }, // ATH close
]

// Fixed launch price — used for % calc regardless of which candles are in the rolling window
const LAUNCH_PRICE = SEED_CANDLES[0].o

function SimulatedChart() {
  const W = 480
  const CHART_H = 190
  const VOL_H = 38
  const TOTAL_H = CHART_H + VOL_H + 10
  const PAD_L = 6
  const PAD_R = 6
  const N = SEED_CANDLES.length

  const [candles, setCandles] = useState<Candle[]>(SEED_CANDLES)
  // Wave state: tracks momentum phase so live ticks ebb & flow naturally
  const waveRef = useRef({ momentum: 0.6, streak: 0 })

  // Every 1.4 s add a new candle — momentum cycles between surge, chop, and dip
  useEffect(() => {
    const id = setInterval(() => {
      setCandles((prev) => {
        const w = waveRef.current
        w.streak++
        if (w.streak > 5) {
          w.momentum = Math.min(0.82, Math.max(0.22, w.momentum * 0.88 + 0.5 * 0.12 + (Math.random() - 0.5) * 0.18))
          w.streak = 0
        }
        const last = prev[prev.length - 1]
        const open = last.c
        const isGreen = Math.random() < w.momentum
        const bodyPct = isGreen ? 0.045 + Math.random() * 0.085 : 0.012 + Math.random() * 0.022
        const close = isGreen ? open * (1 + bodyPct) : Math.max(open * (1 - bodyPct), 0.000001)
        const wickMult = 0.006 + Math.random() * 0.018
        const high = Math.max(open, close) * (1 + wickMult)
        const low = Math.min(open, close) * (1 - wickMult)
        const v = Math.max(0.3, isGreen ? last.v * (0.85 + Math.random() * 0.5) : last.v * (0.5 + Math.random() * 0.4))
        return [...prev.slice(1), { o: open, h: high, l: low, c: close, v }]
      })
    }, 1400)
    return () => clearInterval(id)
  }, [])

  const allHigh = candles.map((c) => c.h)
  const allLow = candles.map((c) => c.l)
  const minP = Math.min(...allLow)
  const maxP = Math.max(...allHigh)
  const rangeP = maxP - minP || 1
  const maxV = Math.max(...candles.map((c) => c.v))

  const current = candles[candles.length - 1].c
  // Always relative to the true launch price — never drifts as window scrolls
  const rawChange = ((current - LAUNCH_PRICE) / LAUNCH_PRICE) * 100
  const change = Math.max(10000, rawChange)
  const isUp = true
  const fmtChange = (c: number) => `+${Math.round(c).toLocaleString()}%`
  const fmtPx = (p: number) => p < 0.0001 ? `$${p.toFixed(7)}` : p < 0.001 ? `$${p.toFixed(6)}` : `$${p.toFixed(4)}`
  const multiplier = Math.max(100, Math.round(current / LAUNCH_PRICE))

  const slotW = (W - PAD_L - PAD_R) / N
  const barW = Math.max(3, slotW - 1.5)
  const cx = (i: number) => PAD_L + (i + 0.5) * slotW
  const py = (p: number) => 4 + ((maxP - p) / rangeP) * (CHART_H - 8)

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-secondary/30">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-primary to-cyan flex items-center justify-center shrink-0">
            <span className="text-[10px] font-bold text-background">Y</span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">YOUR COIN / SOL</span>
              <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${isUp ? "bg-buy/15 text-buy" : "bg-sell/15 text-sell"}`}>
                {fmtChange(change)}
              </span>
            </div>
            <div className="text-xs text-muted-foreground font-mono">{fmtPx(current)}</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" />
          <span className="text-[10px] text-muted-foreground font-mono">LIVE</span>
        </div>
      </div>

      {/* Candlestick chart */}
      <div className="px-2 pt-2 pb-1 bg-background/60">
        <svg width="100%" viewBox={`0 0 ${W} ${TOTAL_H}`} preserveAspectRatio="none" className="block">
          {/* Horizontal guide lines */}
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1={PAD_L} x2={W - PAD_R}
              y1={4 + f * (CHART_H - 8)} y2={4 + f * (CHART_H - 8)}
              stroke="hsl(var(--border))" strokeWidth="0.5" strokeDasharray="3,3" />
          ))}

          {/* Candles */}
          {candles.map((candle, i) => {
            const green = candle.c >= candle.o
            const col = green ? "hsl(var(--buy))" : "hsl(var(--sell))"
            const bodyTop = py(Math.max(candle.o, candle.c))
            const bodyBot = py(Math.min(candle.o, candle.c))
            const bodyH = Math.max(1.5, bodyBot - bodyTop)
            const x = cx(i)
            return (
              <g key={i}>
                <line x1={x} x2={x} y1={py(candle.h)} y2={py(candle.l)} stroke={col} strokeWidth="1" />
                <rect x={x - barW / 2} y={bodyTop} width={barW} height={bodyH} fill={col} rx="0.5" />
              </g>
            )
          })}

          {/* Volume bars */}
          {candles.map((candle, i) => {
            const bh = Math.max(1, (candle.v / maxV) * VOL_H)
            const bx = cx(i) - barW / 2
            const by = CHART_H + 10 + (VOL_H - bh)
            const green = candle.c >= candle.o
            return (
              <rect key={i} x={bx} y={by} width={barW} height={bh}
                fill={green ? "hsl(var(--buy))" : "hsl(var(--sell))"}
                fillOpacity="0.5" rx="0.5" />
            )
          })}
        </svg>
      </div>

      {/* Footer stats */}
      <div className="grid grid-cols-3 divide-x divide-border border-t border-border">
        {[
          { label: "Holders", value: "4,128", highlight: false },
          { label: "Buy Pressure", value: "91%", highlight: true },
          { label: "Peak ROI", value: `×${multiplier}`, highlight: true },
        ].map(({ label, value, highlight }) => (
          <div key={label} className="px-3 py-2 text-center">
            <div className={`text-xs font-mono font-semibold ${highlight ? "text-buy" : "text-foreground"}`}>{value}</div>
            <div className="text-[10px] text-muted-foreground">{label}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Bot terminal animation ────────────────────────────────────────────────────
type TerminalLine = {
  ts: string
  kind: "info" | "buy" | "sell" | "confirm" | "lap" | "warn" | "system"
  text: string
}

function fmtTs(base: number, offset: number) {
  const d = new Date(base + offset * 1000)
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`
}

const WALLETS = ["7xKm…q9fP", "Dex3…8nWr", "9wBn…mR4x", "Hy5q…nT8c", "Pump…k2Lv",
  "4jTr…v2Bx", "RayD…m9Lw", "ZnP8…a3Qe", "8fKw…r7Ys", "Lm2X…h5Nt"]

const SOL_AMTS = [0.038, 0.041, 0.047, 0.033, 0.052, 0.044, 0.039, 0.056, 0.031, 0.049]
const TOK_AMTS = [85432, 92847, 105_318, 73_901, 116_440, 98_760, 87_234, 125_008, 70_442, 109_891]
const TX_IDS = ["a4b2…9f3c", "2c7e…4a1d", "f7d1…b8e2", "3a9c…5f0d", "e1b4…7c2a",
  "9f3e…1d6b", "c8a2…3e9f", "5b7d…8c4a", "1e4f…9b3c", "d3c6…2a7e"]

function buildScript(base: number): TerminalLine[] {
  const lines: TerminalLine[] = []
  let t = 0
  const push = (kind: TerminalLine["kind"], text: string, dt = 1) => {
    lines.push({ ts: fmtTs(base, t), kind, text })
    t += dt
  }

  push("system", "RaydiumPump v2.0 — session initialising", 0)
  push("info", "Token: NOVO/SOL · Pool: Raydium CPMM · Wallets: 20", 1)
  push("info", "Admin: 7xKm…q9fP · Balance: 4.82 SOL", 1)
  push("info", "Distributing SOL to 20 wallets with ±25% jitter…", 2)
  for (let i = 0; i < 5; i++) {
    push("confirm", `✓ wallet_${String(i + 1).padStart(2, "0")} funded — ${SOL_AMTS[i]} SOL`, 0)
  }
  push("info", "…+15 more wallets funded", 1)

  // lap 1
  push("lap", "── Lap 1 started — 18 wallets active ──────────────────", 1)
  for (let i = 0; i < 4; i++) {
    const w = WALLETS[i % WALLETS.length]
    const sol = SOL_AMTS[i]
    const tok = TOK_AMTS[i].toLocaleString()
    push("buy", `BUY  ${sol} SOL → ${tok} NOVO  [${w}]`, 1)
    push("confirm", `  ✓ ${TX_IDS[i]}  (slot 287,442,${891 + i})`, 0)
  }
  for (let i = 0; i < 3; i++) {
    const w = WALLETS[(i + 4) % WALLETS.length]
    const tok = Math.round(TOK_AMTS[i] * 0.77).toLocaleString()
    const sol = (SOL_AMTS[i] * 0.96).toFixed(3)
    push("sell", `SELL ${tok} NOVO → ${sol} SOL  [${w}]`, 1)
    push("confirm", `  ✓ ${TX_IDS[i + 4]}  (slot 287,442,${902 + i})`, 0)
  }
  push("lap", "── Lap 1 complete — vol: 0.84 SOL · makers: 18 ────────", 1)
  push("info", "Collecting from 18 wallets…", 1)
  push("confirm", "✓ Swept 0.79 SOL back to admin", 1)

  // lap 2
  push("lap", "── Lap 2 started — jitter +14.2% — 20 wallets ─────────", 1)
  for (let i = 4; i < 8; i++) {
    const w = WALLETS[i % WALLETS.length]
    const sol = SOL_AMTS[i % SOL_AMTS.length]
    const tok = TOK_AMTS[i % TOK_AMTS.length].toLocaleString()
    push("buy", `BUY  ${sol} SOL → ${tok} NOVO  [${w}]`, 1)
    push("confirm", `  ✓ ${TX_IDS[(i + 1) % TX_IDS.length]}`, 0)
  }
  push("info", "Pool type stable — CPMM · no graduation detected", 1)
  push("lap", "── Lap 2 complete — vol: 1.21 SOL · makers: 37 ────────", 1)
  push("info", "Auto-restarting lap 3 with new wallet subset…", 1)

  return lines
}

function TerminalPreview() {
  const ref = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, margin: "-80px" })
  const [visibleCount, setVisibleCount] = useState(0)
  const [baseTime] = useState(() => Date.now())
  const script = useRef<TerminalLine[]>([])

  useEffect(() => {
    script.current = buildScript(baseTime)
  }, [baseTime])

  useEffect(() => {
    if (!inView) return
    setVisibleCount(0)
    let i = 0
    const total = script.current.length

    const tick = () => {
      i++
      if (i >= total) {
        // restart loop after a pause
        setTimeout(() => {
          script.current = buildScript(Date.now())
          setVisibleCount(0)
          i = 0
          iv = setInterval(tick, 110)
        }, 2200)
        return
      }
      setVisibleCount(i)
    }

    let iv = setInterval(tick, 110)
    return () => clearInterval(iv)
  }, [inView])

  // Auto-scroll to bottom
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [visibleCount])

  const lines = script.current.slice(0, visibleCount)

  const kindStyle: Record<TerminalLine["kind"], string> = {
    system:  "text-primary font-semibold",
    info:    "text-muted-foreground",
    buy:     "text-buy",
    sell:    "text-sell",
    confirm: "text-cyan",
    lap:     "text-amber font-semibold",
    warn:    "text-yellow-400",
  }

  return (
    <div ref={ref} className="relative rounded-xl border border-border bg-[hsl(220,16%,4%)] overflow-hidden glow-cyan">
      {/* Title bar */}
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border bg-card/60 select-none">
        <div className="flex gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[hsl(4,86%,58%)]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[hsl(40,86%,58%)]" />
          <span className="w-2.5 h-2.5 rounded-full bg-[hsl(142,76%,46%)]" />
        </div>
        <span className="text-[10px] text-muted-foreground font-mono mx-auto tracking-widest">
          raydiumPump — session · NOVO/SOL
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" />
          <span className="text-[10px] text-muted-foreground font-mono">LIVE</span>
        </span>
      </div>

      {/* Terminal body */}
      <div
        ref={scrollRef}
        className="h-[340px] overflow-hidden p-4 font-mono text-[11px] leading-[1.6] flex flex-col gap-0"
      >
        {lines.map((line, i) => (
          <div key={i} className="flex gap-2 items-start whitespace-pre-wrap break-all">
            <span className="text-[10px] text-muted-foreground/50 shrink-0 mt-px w-[52px]">{line.ts}</span>
            <span className={kindStyle[line.kind]}>{line.text}</span>
          </div>
        ))}
        {/* blinking cursor */}
        <div className="flex gap-2 items-center mt-0.5">
          <span className="w-[52px] shrink-0" />
          <span className="w-2 h-3.5 bg-primary/80 animate-pulse" />
        </div>
      </div>

      {/* Stats footer */}
      <div className="border-t border-border px-4 py-2 flex items-center gap-4 bg-card/40 select-none">
        {[
          { label: "Vol", value: `${(0.84 + visibleCount * 0.006).toFixed(2)} SOL`, color: "text-buy" },
          { label: "Makers", value: String(18 + Math.floor(visibleCount / 4)), color: "text-primary" },
          { label: "Lap", value: visibleCount > 35 ? "2" : "1", color: "text-amber" },
        ].map((m) => (
          <div key={m.label} className="flex items-center gap-1.5">
            <span className="text-[9px] text-muted-foreground uppercase tracking-wider">{m.label}</span>
            <span className={`text-[11px] font-mono font-bold ${m.color}`}>{m.value}</span>
          </div>
        ))}
        <span className="ml-auto text-[9px] font-mono text-muted-foreground/60">CPMM · Jito ✓</span>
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
    a: "Yes. No subscriptions, no API keys required. You only need SOL in your admin wallet for standard Solana network transaction fees and Jito tips. Every tool — volume bot, token launch, freeze authority — is included.",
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

// ── Launch overlay — crypto-themed loading screen ─────────────────────────────
function LaunchOverlay() {
  const msgs = [
    "Connecting to Solana...",
    "Initialising RPC nodes...",
    "Syncing wallet state...",
    "Loading dashboard...",
  ]
  const [idx, setIdx] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setIdx((i) => (i + 1) % msgs.length), 1000)
    return () => clearInterval(t)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-[200] bg-[hsl(220,20%,3%)] flex flex-col items-center justify-center"
    >
      {/* Ambient grid */}
      <div className="absolute inset-0 grid-overlay opacity-25" />
      {/* Glow orb */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[700px] rounded-full bg-primary/5 blur-[160px] pointer-events-none" />

      <div className="relative z-10 flex flex-col items-center gap-10">
        {/* Logo */}
        <motion.div
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.45, ease: [0.34, 1.56, 0.64, 1] }}
          className="flex items-center gap-4"
        >
          <div className="w-14 h-14 rounded-2xl bg-primary flex items-center justify-center shadow-2xl shadow-primary/40">
            <Zap className="w-8 h-8 text-primary-foreground" />
          </div>
          <div>
            <div className="text-3xl font-bold tracking-tight">RaydiumPump</div>
            <div className="text-xs text-muted-foreground font-mono mt-0.5 tracking-widest">v2.0 · Solana Mainnet</div>
          </div>
        </motion.div>

        {/* Pulsing ring + spinner */}
        <div className="relative w-[72px] h-[72px]">
          <div className="absolute inset-0 rounded-full border border-primary/15 animate-ping" style={{ animationDuration: "2.2s" }} />
          <div className="absolute inset-[-14px] rounded-full border border-primary/8" />
          <div className="w-[72px] h-[72px] rounded-full border border-primary/25 flex items-center justify-center">
            <Loader2 className="w-7 h-7 text-primary animate-spin" />
          </div>
        </div>

        {/* Cycling status message */}
        <AnimatePresence mode="wait">
          <motion.p
            key={idx}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22 }}
            className="text-sm text-muted-foreground font-mono tracking-wide"
          >
            {msgs[idx]}
          </motion.p>
        </AnimatePresence>

        {/* Progress bar */}
        <div className="w-64 h-px bg-border/50 overflow-hidden rounded-full">
          <motion.div
            className="h-full bg-primary rounded-full"
            initial={{ width: "0%" }}
            animate={{ width: "88%" }}
            transition={{ duration: 3.2, ease: "easeOut" }}
          />
        </div>

        {/* Network nodes */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5 }}
          className="flex items-center gap-5"
        >
          {[
            { label: "mainnet-beta", delay: "0s" },
            { label: "Jito bundles", delay: "0.3s" },
            { label: "Raydium AMM", delay: "0.6s" },
          ].map(({ label, delay }) => (
            <div key={label} className="flex items-center gap-1.5 text-[10px] text-muted-foreground/50 font-mono">
              <span
                className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse"
                style={{ animationDelay: delay }}
              />
              {label}
            </div>
          ))}
        </motion.div>
      </div>
    </motion.div>
  )
}

// ── Live Demo Section ─────────────────────────────────────────────────────────
type DemoTab = "volume" | "launch" | "freeze"

const DEMO_HOLDER_DATA = [
  { rank: 1, owner: "7kQuP…E4dL", balance: "12.4M", pct: 12.4, whale: true },
  { rank: 2, owner: "Dex3…8nWr",  balance: "8.1M",  pct: 8.1,  whale: true },
  { rank: 3, owner: "Pump…k2Lv",  balance: "3.8M",  pct: 3.8,  whale: true },
  { rank: 4, owner: "9wBn…mR4x",  balance: "1.2M",  pct: 1.2,  whale: false },
  { rank: 5, owner: "Hy5q…nT8c",  balance: "850K",  pct: 0.85, whale: false },
  { rank: 6, owner: "ZnP8…a3Qe",  balance: "620K",  pct: 0.62, whale: false },
  { rank: 7, owner: "Kp7m…v2Rn",  balance: "440K",  pct: 0.44, whale: false },
]

function VolumeBotDemoPanel() {
  type Phase = "setup" | "starting" | "cockpit"
  const [phase, setPhase] = useState<Phase>("setup")
  const [startingStep, setStartingStep] = useState(0)
  const [swapRows, setSwapRows] = useState<Array<{ id: number; isBuy: boolean; sol: number; wallet: string; ts: string }>>([])
  const [volumeSol, setVolumeSol] = useState(0)
  const [buys, setBuys] = useState(0)
  const [sells, setSells] = useState(0)
  const [lap, setLap] = useState(1)
  const swapIdRef = useRef(0)

  const nowTs = () => {
    const d = new Date()
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`
  }

  useEffect(() => {
    let alive = true
    let swapInterval: ReturnType<typeof setInterval> | null = null
    let restartTimeout: ReturnType<typeof setTimeout> | null = null

    const runCycle = () => {
      setPhase("setup")
      setStartingStep(0)
      setSwapRows([])
      setVolumeSol(0)
      setBuys(0)
      setSells(0)
      setLap(1)

      const t1 = setTimeout(() => { if (!alive) return; setPhase("starting"); setStartingStep(1) }, 3600)
      const t2 = setTimeout(() => { if (alive) setStartingStep(2) }, 5400)
      const t3 = setTimeout(() => { if (alive) setStartingStep(3) }, 7000)
      const t4 = setTimeout(() => { if (!alive) return; setPhase("cockpit") }, 8600)

      let swapCount = 0
      const DEMO_W = ["7kW8p…3mXq", "Bm9tR…k2Lv", "Ky4vL…n8Wc", "2wHnM…r5Pz", "Rj5uZ…d9Qa", "Cx7oN…b4Wr"]
      const DEMO_SOL = [0.022, 0.018, 0.031, 0.015, 0.027, 0.019, 0.024, 0.033]

      const t5 = setTimeout(() => {
        if (!alive) return
        swapInterval = setInterval(() => {
          if (!alive) { if (swapInterval) clearInterval(swapInterval); return }
          swapCount++
          const isBuy = swapCount % 3 !== 0
          const solAmt = DEMO_SOL[swapCount % DEMO_SOL.length]
          const wallet = DEMO_W[swapCount % DEMO_W.length]
          const ev = { id: ++swapIdRef.current, isBuy, sol: solAmt, wallet, ts: nowTs() }
          setSwapRows(prev => [ev, ...prev].slice(0, 8))
          setVolumeSol(v => parseFloat((v + solAmt).toFixed(3)))
          if (isBuy) setBuys(b => b + 1); else setSells(s => s + 1)
          if (swapCount % 22 === 0) setLap(l => l + 1)
        }, 1100)
      }, 9000)

      restartTimeout = setTimeout(() => {
        if (!alive) return
        if (swapInterval) clearInterval(swapInterval)
        runCycle()
      }, 29000)

      return () => {
        clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4); clearTimeout(t5)
      }
    }

    const innerCleanup = runCycle()
    return () => {
      alive = false
      innerCleanup?.()
      if (swapInterval) clearInterval(swapInterval)
      if (restartTimeout) clearTimeout(restartTimeout)
    }
  }, [])

  if (phase === "setup") {
    return (
      <motion.div key="vol-setup" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}
        className="max-w-xl mx-auto flex flex-col gap-4">
        {/* Token paste input + resolved card */}
        <div className="rounded-lg border border-primary/30 bg-card p-4 flex flex-col gap-3">
          <div className="flex gap-2">
            <input readOnly value="9noxa5KnkFBqCFuBK2eJu1PgGMe…NOVO" className="flex-1 bg-input border border-primary/50 rounded-md px-3 py-2.5 text-sm font-mono text-foreground focus:outline-none ring-1 ring-primary/30" />
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-md border border-buy/30 bg-buy/10 text-buy text-xs font-mono font-semibold shrink-0">
              <CheckCircle className="w-3.5 h-3.5" /> NOVO
            </div>
          </div>
          {/* Token card */}
          <div className="rounded-lg border border-border bg-secondary/20 p-3 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary/30 to-primary/5 border border-primary/20 flex items-center justify-center shrink-0">
              <span className="text-[10px] font-bold text-primary">N</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm">NOVO</span>
                <span className="text-xs font-mono text-muted-foreground">$NOVO</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded border font-semibold border-blue-400/30 bg-blue-400/10 text-blue-400">CPMM</span>
              </div>
              <div className="grid grid-cols-3 gap-3 mt-2">
                {([["Price", "$0.00214"], ["Vol 24h", "$18.4K"], ["Liq", "$6.2K"]] as const).map(([l, v]) => (
                  <div key={l}>
                    <p className="text-[9px] text-muted-foreground uppercase tracking-widest">{l}</p>
                    <p className="text-xs font-mono font-semibold">{v}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
          {/* Bonding curve */}
          <div>
            <div className="flex justify-between text-[10px] mb-1">
              <span className="text-muted-foreground font-mono">Bonding Curve</span>
              <span className="text-amber-400 font-mono font-semibold">67.3% to graduation</span>
            </div>
            <div className="h-2 bg-secondary rounded-full overflow-hidden">
              <div className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-400" style={{ width: "67.3%" }} />
            </div>
          </div>
        </div>

        {/* Strategy */}
        <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-2">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Strategy</p>
          <div className="flex gap-2">
            <div className="flex-1 px-3 py-2.5 rounded-md border border-primary/30 bg-primary/10 text-primary text-sm font-semibold text-center cursor-default">
              Makers + Volume <span className="ml-1.5 text-[10px] font-normal opacity-70">Recommended</span>
            </div>
            <div className="flex-1 px-3 py-2.5 rounded-md border border-border text-muted-foreground text-sm text-center cursor-default">
              Volume Only
            </div>
          </div>
        </div>

        {/* Wallet count + SOL amount */}
        <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">Wallet Count</p>
            <div className="flex flex-wrap gap-1.5">
              {[1, 5, 10, 15, 20, 25, 30, 40].map(n => (
                <button key={n} className={`px-2.5 py-1 rounded text-xs font-mono font-medium border transition-colors ${n === 20 ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground"}`}>{n}</button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex flex-col gap-1 flex-1">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">SOL per Lap</p>
              <div className="flex items-center gap-2">
                <input readOnly value="1.5" className="w-24 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono" />
                <span className="text-sm text-muted-foreground">SOL</span>
              </div>
            </div>
          </div>
        </div>

        {/* Admin wallet (generated) */}
        <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-2">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Admin Wallet</p>
          <div className="flex gap-1.5 mb-2">
            <span className="px-3 py-1.5 border-b-2 border-primary text-primary text-xs font-medium cursor-default">Generate new</span>
            <span className="px-3 py-1.5 text-muted-foreground text-xs cursor-default">Import existing</span>
          </div>
          <div className="rounded-md border border-border bg-secondary/20 p-2.5 flex items-center gap-2">
            <span className="text-xs font-mono flex-1">DKf5…8mXp</span>
            <span className="text-xs text-buy flex items-center gap-1 shrink-0"><CheckCircle className="w-3 h-3" /> 2.14 SOL · funded ✓</span>
          </div>
        </div>

        {/* Launch summary pill */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2.5 rounded-md bg-secondary/40 border border-border text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">NOVO</span>
          <span className="text-border">·</span><span>Makers + Volume</span>
          <span className="text-border">·</span><span>20 wallets</span>
          <span className="text-border">·</span><span>1.5 SOL</span>
          <span className="text-border">·</span><span className="font-mono">DKf5…8mXp</span>
        </div>

        {/* Start button (spinning, about to launch) */}
        <button className="flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-primary text-primary-foreground font-semibold text-sm opacity-80 cursor-default">
          <Loader2 className="w-4 h-4 animate-spin" /> Starting in a moment…
        </button>
      </motion.div>
    )
  }

  if (phase === "starting") {
    const steps = [
      { label: "Creating session",           done: startingStep > 1, active: startingStep === 1 },
      { label: "Distributing SOL to wallets", done: startingStep > 2, active: startingStep === 2 },
      { label: "Starting volume bot",         done: startingStep > 3, active: startingStep === 3 },
    ]
    return (
      <motion.div key="vol-starting" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}
        className="max-w-sm mx-auto flex flex-col items-center gap-8 py-8">
        <div className="relative w-20 h-20 flex items-center justify-center">
          <div className="absolute inset-0 rounded-full border-2 border-primary/20" style={{ borderTopColor: "hsl(var(--primary))", animation: "spin 1.2s linear infinite" }} />
          <Zap className="w-8 h-8 text-primary" />
        </div>
        <div className="w-full flex flex-col gap-3">
          {steps.map((s, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-all ${s.done ? "border-buy bg-buy/10" : s.active ? "border-primary bg-primary/10" : "border-border"}`}>
                {s.done ? <CheckCircle className="w-3.5 h-3.5 text-buy" /> : s.active ? <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" /> : <span className="w-1.5 h-1.5 rounded-full bg-border" />}
              </div>
              <span className={`text-sm ${s.done ? "text-buy" : s.active ? "text-foreground" : "text-muted-foreground"}`}>{s.label}</span>
            </div>
          ))}
        </div>
      </motion.div>
    )
  }

  // Cockpit
  return (
    <motion.div key="vol-cockpit" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}
      className="flex flex-col gap-3 max-w-2xl mx-auto">
      {/* Header row */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="w-2 h-2 rounded-full bg-buy animate-pulse" />
        <span className="text-base font-semibold">NOVO</span>
        <span className="text-sm text-muted-foreground font-mono">$NOVO</span>
        <span className="text-sm px-1.5 py-0.5 rounded border font-medium text-primary bg-primary/10 border-primary/20">Makers+Vol</span>
        <span className="text-sm px-1.5 py-0.5 rounded border text-blue-400 bg-blue-400/10 border-blue-400/20 font-medium">CPMM</span>
        <button className="ml-auto text-sm text-muted-foreground border border-border px-3 py-1.5 rounded-md cursor-default">← New session</button>
      </div>

      {/* Running status */}
      <div className="rounded-lg border border-border bg-card/60 px-3 py-2.5 flex items-center gap-2.5">
        <span className="w-2 h-2 rounded-full bg-buy animate-pulse shrink-0" />
        <span className="text-xs font-semibold text-buy">Running</span>
        <span className="text-xs text-muted-foreground">· 20 wallets · Lap {lap} · CPMM · Jito ✓</span>
        {(buys + sells) > 0 && (
          <div className="ml-auto flex items-center gap-2">
            <div className="w-20 h-1.5 rounded-full bg-secondary/60 overflow-hidden">
              <div className="h-full bg-buy rounded-full transition-all duration-700" style={{ width: `${Math.round((buys / (buys + sells)) * 100)}%` }} />
            </div>
            <span className="text-[10px] font-mono text-muted-foreground tabular-nums">{Math.round((buys / (buys + sells)) * 100)}% buy</span>
          </div>
        )}
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-4 gap-2">
        <div className="p-3 rounded-lg border border-border bg-card/80 flex flex-col gap-0.5">
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest flex items-center gap-1"><TrendingUp className="w-2.5 h-2.5" /> Volume</p>
          <p className="text-base font-bold font-mono tabular-nums mt-0.5 leading-tight">{volumeSol.toFixed(3)}<span className="text-xs text-muted-foreground ml-1 font-normal">SOL</span></p>
        </div>
        <div className="p-3 rounded-lg border border-border bg-card/80 flex flex-col gap-0.5">
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest">Wallets</p>
          <p className="text-base font-bold font-mono tabular-nums mt-0.5 leading-tight">20<span className="text-xs text-muted-foreground ml-1 font-normal">active</span></p>
        </div>
        <div className="p-3 rounded-lg border border-buy/20 bg-buy/5 flex flex-col gap-0.5">
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest flex items-center gap-1"><ArrowUpRight className="w-2.5 h-2.5 text-buy" /> Buys</p>
          <p className="text-base font-bold font-mono tabular-nums text-buy mt-0.5 leading-tight">{buys}</p>
        </div>
        <div className="p-3 rounded-lg border border-sell/20 bg-sell/5 flex flex-col gap-0.5">
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest flex items-center gap-1"><ArrowDownRight className="w-2.5 h-2.5 text-sell" /> Sells</p>
          <p className="text-base font-bold font-mono tabular-nums text-sell mt-0.5 leading-tight">{sells}</p>
        </div>
      </div>

      {/* Live Trade Feed */}
      <div className="rounded-lg border border-border bg-card overflow-hidden">
        <div className="px-4 py-2.5 border-b border-border bg-secondary/20 flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-primary" />
          <span className="text-sm font-semibold">Live Trade Feed</span>
          <span className="flex items-center gap-1.5 text-xs text-buy ml-auto font-mono font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse" /> LIVE
          </span>
        </div>
        <div className="px-4 py-1.5 min-h-[120px] max-h-[200px] overflow-y-auto">
          {swapRows.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-5 text-xs text-muted-foreground">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Waiting for first swap…
            </div>
          ) : (
            swapRows.map((ev) => (
              <div key={ev.id} className="flex items-center gap-3 py-2 border-b border-border/30 last:border-0 font-mono text-[11px]">
                <span className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${ev.isBuy ? "bg-buy/10 text-buy" : "bg-sell/10 text-sell"}`}>
                  {ev.isBuy ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                  {ev.isBuy ? "BUY" : "SELL"}
                </span>
                <span className="font-semibold">{ev.sol.toFixed(3)} SOL</span>
                <span className="text-muted-foreground flex-1 truncate">{ev.wallet}</span>
                <span className="text-muted-foreground/60 tabular-nums shrink-0">{ev.ts}</span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2 p-3 rounded-lg border border-border bg-card">
        <button className="flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-yellow-400/30 bg-yellow-400/10 text-yellow-400 font-medium cursor-default">
          <Pause className="w-3.5 h-3.5" /> Pause
        </button>
        <button className="flex items-center gap-1.5 text-sm px-3.5 py-2 rounded-md border border-border bg-secondary text-muted-foreground font-medium cursor-default">
          <Square className="w-3.5 h-3.5" /> Stop
        </button>
        <span className="ml-auto text-xs font-mono text-muted-foreground">CPMM · Jito ✓</span>
      </div>
    </motion.div>
  )
}


function TokenLaunchDemoPanel() {
  type Stage = "form1" | "form2" | "launching" | "success"
  const [stage, setStage] = useState<Stage>("form1")
  const [bundlePct, setBundlePct] = useState(0)

  useEffect(() => {
    let alive = true
    let bundleIv: ReturnType<typeof setInterval> | null = null

    const doReset = () => { setStage("form1"); setBundlePct(0) }
    doReset()

    const t1 = setTimeout(() => { if (alive) setStage("form2") }, 3600)
    const t2 = setTimeout(() => {
      if (!alive) return
      setStage("launching")
      let p = 0
      bundleIv = setInterval(() => { p += 5; setBundlePct(Math.min(100, p)); if (p >= 100 && bundleIv) clearInterval(bundleIv) }, 80)
    }, 7000)
    const t3 = setTimeout(() => { if (alive) setStage("success") }, 9500)
    const t4 = setTimeout(() => { if (alive) doReset() }, 22000)

    return () => {
      alive = false
      clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4)
      if (bundleIv) clearInterval(bundleIv)
    }
  }, [])

  const stepNum = stage === "form1" ? 1 : stage === "form2" ? 2 : stage === "launching" ? 3 : 4

  return (
    <motion.div key="launch-panel" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}
      className="max-w-lg mx-auto flex flex-col gap-5">

      {/* Step indicator */}
      <div className="flex items-center gap-0">
        {(["Token Details", "Launch Config", "Review & Launch", "Success"] as const).map((label, i) => {
          const num = i + 1
          const isDone = num < stepNum
          const isActive = num === stepNum
          return (
            <div key={i} className="flex items-center flex-1 last:flex-none">
              <div className="flex flex-col items-center gap-1 shrink-0">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold border transition-colors ${isDone ? "bg-primary border-primary text-primary-foreground" : isActive ? "bg-primary/10 border-primary text-primary" : "bg-card border-border text-muted-foreground"}`}>
                  {isDone ? <CheckCircle className="w-4 h-4" /> : num}
                </div>
                <span className={`text-[10px] hidden sm:block whitespace-nowrap ${isActive ? "text-foreground font-medium" : "text-muted-foreground"}`}>{label}</span>
              </div>
              {i < 3 && <div className={`flex-1 h-px mx-2 mb-3 transition-colors ${num < stepNum ? "bg-primary" : "bg-border"}`} />}
            </div>
          )
        })}
      </div>

      {/* Stage: Token Details form */}
      {stage === "form1" && (
        <div className="rounded-lg border border-border bg-card p-5 flex flex-col gap-4">
          <p className="text-xs font-mono text-primary uppercase tracking-widest">Step 1 — Token Details</p>
          <div className="flex gap-3 items-start">
            {/* Image slot */}
            <div className="w-16 h-16 rounded-xl border-2 border-dashed border-border bg-secondary/40 flex flex-col items-center justify-center gap-1 shrink-0 cursor-default">
              <Upload className="w-4 h-4 text-muted-foreground/40" />
              <span className="text-[9px] text-muted-foreground/40">Image</span>
            </div>
            <div className="flex-1 flex flex-col gap-2.5">
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1">Token Name <span className="text-destructive">*</span></p>
                <div className="bg-input border border-primary/40 rounded-md px-3 py-2 text-sm font-mono text-foreground ring-1 ring-primary/20">NOVO</div>
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1">Symbol <span className="text-destructive">*</span></p>
                <div className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono text-foreground">$NOVO</div>
              </div>
            </div>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1">Description <span className="text-destructive">*</span></p>
            <div className="bg-input border border-border rounded-md px-3 py-2 text-sm text-foreground min-h-[48px]">The next generation of decentralized trading on Solana.</div>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" /> Moving to launch configuration…
          </div>
        </div>
      )}

      {/* Stage: Launch Config */}
      {stage === "form2" && (
        <div className="rounded-lg border border-border bg-card p-5 flex flex-col gap-4">
          <p className="text-xs font-mono text-primary uppercase tracking-widest">Step 2 — Launch Config</p>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1.5">Dev Buy</p>
              <div className="flex items-center gap-2">
                <div className="flex-1 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono text-foreground">0.5</div>
                <span className="text-sm text-muted-foreground">SOL</span>
              </div>
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1.5">Snipe Wallets</p>
              <div className="flex gap-1.5">
                {[0, 1, 2, 3].map(n => (
                  <button key={n} className={`flex-1 py-2 rounded text-sm font-mono border cursor-default ${n === 2 ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground"}`}>{n}</button>
                ))}
              </div>
            </div>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1.5">Admin Wallet</p>
            <div className="flex gap-1.5 mb-2">
              <span className="px-3 py-1.5 border-b-2 border-primary text-primary text-xs font-medium cursor-default">Generate new</span>
              <span className="px-3 py-1.5 text-muted-foreground text-xs cursor-default">Import</span>
            </div>
            <div className="rounded-md border border-border bg-secondary/20 p-2.5 flex items-center gap-2">
              <span className="text-xs font-mono flex-1">7kQuP…E4dL</span>
              <span className="text-[10px] text-muted-foreground shrink-0">checking balance…</span>
            </div>
            <p className="text-[10px] text-muted-foreground mt-1.5 flex items-center gap-1"><Zap className="w-3 h-3 text-primary" /> Fund with at least 1.2 SOL to launch</p>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" /> Preparing Jito bundle…
          </div>
        </div>
      )}

      {/* Stage: Launching — bundle progress */}
      {stage === "launching" && (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-5 flex flex-col gap-3">
          <p className="text-xs font-mono text-primary uppercase tracking-widest flex items-center gap-2"><Zap className="w-3.5 h-3.5" />Building Jito Bundle</p>
          <div className="flex flex-col gap-1.5 font-mono text-[11px]">
            {["✓ IPFS metadata uploaded", "✓ Token mint instruction ready", "✓ Dev buy included", "◌ Signing snipe wallet transactions…"].map(l => (
              <span key={l} className={l.startsWith("✓") ? "text-buy" : "text-amber-400 animate-pulse"}>{l}</span>
            ))}
          </div>
          <div className="h-1.5 bg-border rounded-full overflow-hidden">
            <div className="h-full bg-primary rounded-full transition-all duration-100" style={{ width: `${bundlePct}%` }} />
          </div>
          <div className="text-[10px] text-primary font-mono text-right">{bundlePct}%</div>
        </div>
      )}

      {/* Stage: Success */}
      {stage === "success" && (
        <div className="rounded-lg border border-buy/25 bg-buy/5 p-5 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-buy/20 flex items-center justify-center shrink-0">
              <CheckCircle className="w-5 h-5 text-buy" />
            </div>
            <div>
              <p className="font-semibold text-buy">Token launched on pump.fun!</p>
              <p className="text-[10px] text-muted-foreground font-mono mt-0.5">7kQuP…E4dL · NOVO</p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            {([["Block time", "4.2s"], ["Dev buy", "0.5 SOL"], ["Snipe txns", "2"]] as const).map(([l, v]) => (
              <div key={l} className="rounded-lg bg-card border border-border p-2.5">
                <p className="text-xs font-mono font-bold">{v}</p>
                <p className="text-[9px] text-muted-foreground mt-0.5">{l}</p>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 text-[11px] text-primary font-mono">
            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
            Bonding curve: 0% → volume bot started → DexScreener chart live
          </div>
        </div>
      )}
    </motion.div>
  )
}

function FreezeAuthorityDemoPanel() {
  type FreezePhase = "scanning" | "ready" | "freezing" | "done"
  const [freezePhase, setFreezePhase] = useState<FreezePhase>("scanning")
  const [scanCount, setScanCount] = useState(0)
  const [frozenSet, setFrozenSet] = useState<Set<number>>(new Set())
  const [filter, setFilter] = useState<"all" | "active" | "frozen">("all")

  useEffect(() => {
    let alive = true
    let scanIv: ReturnType<typeof setInterval> | null = null
    let restartIv: ReturnType<typeof setInterval> | null = null

    const doRun = () => {
      setScanCount(0)
      setFrozenSet(new Set())
      setFreezePhase("scanning")
      setFilter("all")

      let sc = 0
      scanIv = setInterval(() => {
        sc += 52; if (sc > 847) sc = 847
        if (alive) setScanCount(sc)
        if (sc >= 847 && scanIv) clearInterval(scanIv)
      }, 85)

      const t1 = setTimeout(() => { if (alive) setFreezePhase("ready") }, 2000)
      const t2 = setTimeout(() => { if (alive) setFreezePhase("freezing") }, 3400)

      const whaleRanks = DEMO_HOLDER_DATA.filter(h => h.whale).map(h => h.rank)
      whaleRanks.forEach((rank, i) => {
        setTimeout(() => { if (alive) setFrozenSet(f => new Set([...f, rank])) }, 3400 + (i + 1) * 750)
      })
      setTimeout(() => {
        if (alive) { setFreezePhase("done"); setFilter("frozen") }
      }, 3400 + whaleRanks.length * 750 + 400)
    }

    doRun()
    restartIv = setInterval(() => { if (alive) doRun() }, 15000)

    return () => {
      alive = false
      if (scanIv) clearInterval(scanIv)
      if (restartIv) clearInterval(restartIv)
    }
  }, [])

  const frozenCount = frozenSet.size
  const activeCount = DEMO_HOLDER_DATA.length - frozenCount
  const displayed = DEMO_HOLDER_DATA.filter(h => {
    if (filter === "active") return !frozenSet.has(h.rank)
    if (filter === "frozen") return frozenSet.has(h.rank)
    return true
  })

  return (
    <motion.div key="freeze-panel" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}
      className="flex flex-col gap-4 max-w-2xl mx-auto">

      {/* Step 1: Token mint input */}
      <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-primary/15 flex items-center justify-center text-primary text-xs font-bold shrink-0">1</div>
          <p className="text-sm font-semibold">Token Mint Address</p>
        </div>
        <div className="flex gap-2">
          <input readOnly value="9noxa5KnkFBqCFuBK2eJu1PgGMePPWsVq4dL8E4dLra" className="flex-1 bg-input border border-primary/50 rounded-md px-3 py-2 text-sm font-mono ring-1 ring-primary/20 truncate" />
          <button className="flex items-center gap-1.5 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-semibold shrink-0 cursor-default">
            {freezePhase === "scanning" ? <><Loader2 className="w-4 h-4 animate-spin" /> Scanning…</> : <><CheckCircle className="w-4 h-4" /> Scanned</>}
          </button>
        </div>
      </div>

      {/* Stats bar */}
      {scanCount > 150 && (
        <div className="grid grid-cols-3 gap-3">
          <div className="p-3 rounded-lg border border-border bg-card text-center">
            <p className="text-xl font-bold font-mono">{DEMO_HOLDER_DATA.length}</p>
            <p className="text-xs text-muted-foreground mt-0.5">Total Holders</p>
          </div>
          <div className="p-3 rounded-lg border border-buy/20 bg-buy/5 text-center">
            <p className="text-xl font-bold font-mono text-buy">{activeCount}</p>
            <p className="text-xs text-muted-foreground mt-0.5">Active</p>
          </div>
          <div className="p-3 rounded-lg border border-destructive/20 bg-destructive/5 text-center">
            <p className="text-xl font-bold font-mono text-destructive">{frozenCount}</p>
            <p className="text-xs text-muted-foreground mt-0.5">Frozen</p>
          </div>
        </div>
      )}

      {/* Filter + action bar */}
      {scanCount > 150 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 flex-1">
            {(["all", "active", "frozen"] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium border transition-colors ${filter === f ? "bg-primary/10 text-primary border-primary/20" : "text-muted-foreground border-transparent hover:text-foreground"}`}>
                {f.charAt(0).toUpperCase() + f.slice(1)}
                <span className="ml-1.5 text-muted-foreground">({f === "all" ? DEMO_HOLDER_DATA.length : f === "active" ? activeCount : frozenCount})</span>
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-md border border-destructive/30 bg-destructive/10 text-destructive cursor-default">
              <Lock className="w-3.5 h-3.5" /> Freeze All
            </button>
            <button className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded-md border border-amber-500/20 bg-amber-500/5 text-amber-400 cursor-default">
              <Target className="w-3.5 h-3.5" /> Freeze Whales
            </button>
          </div>
        </div>
      )}

      {/* Holder table */}
      {scanCount > 150 && (
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/20">
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground w-8">#</th>
                  <th className="px-4 py-3 text-left font-medium text-muted-foreground">Owner</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">Balance</th>
                  <th className="px-4 py-3 text-right font-medium text-muted-foreground">%</th>
                  <th className="px-4 py-3 text-center font-medium text-muted-foreground">Status</th>
                  <th className="px-4 py-3 text-center font-medium text-muted-foreground">Action</th>
                </tr>
              </thead>
              <tbody>
                {displayed.map((h) => {
                  const isFrozen = frozenSet.has(h.rank)
                  const isBeingFrozen = freezePhase === "freezing" && h.whale && !isFrozen
                  return (
                    <tr key={h.rank} className="border-b border-border last:border-0 hover:bg-secondary/20 transition-colors">
                      <td className="px-4 py-3 text-muted-foreground font-mono">{h.rank}</td>
                      <td className="px-4 py-3 font-mono text-sm">{h.owner}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">{h.balance}</td>
                      <td className="px-4 py-3 text-right font-mono text-muted-foreground">{h.pct.toFixed(2)}%</td>
                      <td className="px-4 py-3 text-center">
                        {isBeingFrozen ? (
                          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-border text-muted-foreground">
                            <Loader2 className="w-3 h-3 animate-spin" /> Freezing…
                          </span>
                        ) : isFrozen ? (
                          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-destructive/30 bg-destructive/10 text-destructive font-semibold">
                            <Snowflake className="w-3 h-3" /> Frozen
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-buy/30 bg-buy/10 text-buy font-semibold">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button className={`flex items-center gap-1 mx-auto px-3 py-1.5 rounded text-sm font-semibold cursor-default ${isFrozen ? "border border-buy/20 text-buy" : "border border-destructive/30 text-destructive"}`}>
                          {isFrozen ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          {isFrozen ? "Thaw" : "Freeze"}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Scanning state */}
      {scanCount > 0 && scanCount < 150 && (
        <div className="flex items-center justify-center gap-3 py-8 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin text-primary" /> Scanning holders… {scanCount} found
        </div>
      )}
    </motion.div>
  )
}


function LiveDemoSection({ onLaunch }: { onLaunch: (href: string) => void }) {
  const [tab, setTab] = useState<DemoTab>("volume")

  const TABS = [
    { id: "volume" as DemoTab, icon: Bot,       label: "Volume Bot",       sub: "Watch 20 wallets drive your chart live" },
    { id: "launch" as DemoTab, icon: Rocket,    label: "Token Launch",     sub: "pump.fun + Jito bundle — deployed in 5 min" },
    { id: "freeze" as DemoTab, icon: Snowflake, label: "Freeze Authority", sub: "Batch-freeze whale holders live" },
  ]

  const CTA = {
    volume: { label: "Start the volume bot",    href: "/dashboard/volume" },
    launch: { label: "Launch your token",        href: "/dashboard/pumpfun" },
    freeze: { label: "Manage freeze authority",  href: "/dashboard/freeze" },
  }

  return (
    <section id="demo" className="border-t border-border bg-card/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 sm:py-24">
        <FadeIn>
          <div className="text-center mb-10">
            <span className="text-xs font-mono text-primary uppercase tracking-widest">Live Preview</span>
            <h2 className="text-3xl sm:text-4xl font-bold mt-3 mb-3 text-balance">
              See exactly what you&apos;ll get
            </h2>
            <p className="text-muted-foreground max-w-lg mx-auto text-sm">
              This is the real interface — running a simulated session so you know exactly what to expect before you start.
            </p>
          </div>
        </FadeIn>

        <FadeIn delay={0.1}>
          <div className="flex justify-center mb-10">
            <div className="flex rounded-xl border border-border bg-card p-1 gap-1">
              {TABS.map(t => (
                <button key={t.id} onClick={() => setTab(t.id)}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all duration-200 ${
                    tab === t.id
                      ? "bg-primary text-primary-foreground shadow-md"
                      : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
                  }`}>
                  <t.icon className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:block">{t.label}</span>
                </button>
              ))}
            </div>
          </div>
        </FadeIn>

        <FadeIn delay={0.15}>
          <p className="text-center text-sm text-muted-foreground mb-8 font-mono">
            {TABS.find(t => t.id === tab)?.sub}
          </p>
        </FadeIn>

        <AnimatePresence mode="wait">
          {tab === "volume" && <VolumeBotDemoPanel key="v" />}
          {tab === "launch" && <TokenLaunchDemoPanel key="l" />}
          {tab === "freeze" && <FreezeAuthorityDemoPanel key="f" />}
        </AnimatePresence>

        <div className="mt-10 flex flex-col items-center gap-3">
          <button
            onClick={() => onLaunch(CTA[tab].href)}
            className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-7 py-3 rounded-lg font-bold text-sm hover:bg-primary/90 transition-all shadow-lg shadow-primary/25 hover:shadow-primary/40 hover:-translate-y-0.5"
          >
            {CTA[tab].label} — free <ArrowRight className="w-4 h-4" />
          </button>
          <span className="text-xs text-muted-foreground">No API keys · No subscriptions · Self-custodial</span>
        </div>
      </div>
    </section>
  )
}

// ── Data ──────────────────────────────────────────────────────────────────────

export default function LandingPage() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const sol = useSolPrice()
  const router = useRouter()
  const [launching, setLaunching] = useState(false)

  const handleLaunch = (href: string, extraFn?: () => void) => {
    if (launching) return
    setLaunching(true)
    if (extraFn) extraFn()
    setTimeout(() => {
      router.push(href)
    }, 3000)
    // Safety: reset if navigation somehow stalls
    setTimeout(() => setLaunching(false), 15_000)
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* ── Launch overlay ─────────────────────────────────────────────────── */}
      <AnimatePresence>{launching && <LaunchOverlay />}</AnimatePresence>
      {/* ── Nav ─────────────────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between h-14">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded bg-primary flex items-center justify-center">
              <Zap className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="font-bold text-sm tracking-tight">RaydiumPump</span>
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
            <a href="#demo" className="flex items-center gap-1 text-primary font-semibold hover:text-primary/80 transition-colors">
              <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />Try Demo
            </a>
            <a href="#volume-bot" className="hover:text-foreground transition-colors">Volume Bot</a>
            <a href="#pumpfun" className="hover:text-foreground transition-colors">pump.fun</a>
            <a href="#raydium" className="hover:text-foreground transition-colors">Raydium</a>
            <a href="#freeze" className="hover:text-foreground transition-colors">Freeze</a>
            <a href="#faq" className="hover:text-foreground transition-colors">FAQ</a>
          </nav>
          <div className="flex items-center gap-3">
            <button
              onClick={() => handleLaunch("/dashboard")}
              className="hidden sm:flex items-center gap-1.5 text-sm bg-primary text-primary-foreground px-4 py-1.5 rounded-md hover:bg-primary/90 transition-colors font-semibold"
            >
              Get Started <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button className="md:hidden p-1.5 text-muted-foreground hover:text-foreground" onClick={() => setMobileOpen(!mobileOpen)}>
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
        {mobileOpen && (
          <div className="md:hidden border-t border-border bg-card px-4 py-4 flex flex-col gap-3 text-sm">
            {[
              { id: "demo",       label: "🟢 Try Demo" },
              { id: "volume-bot", label: "Volume Bot" },
              { id: "pumpfun",    label: "pump.fun" },
              { id: "raydium",    label: "Raydium" },
              { id: "freeze",     label: "Freeze" },
              { id: "faq",        label: "FAQ" },
            ].map((item) => (
              <a key={item.id} href={`#${item.id}`} className="text-muted-foreground hover:text-foreground py-1"
                onClick={() => setMobileOpen(false)}>{item.label}</a>
            ))}
            <button
              onClick={() => handleLaunch("/dashboard", () => setMobileOpen(false))}
              className="flex items-center gap-1.5 bg-primary text-primary-foreground px-3 py-2 rounded-md font-semibold w-fit"
            >
              Get Started <ArrowRight className="w-3.5 h-3.5" />
            </button>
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
                  <button onClick={() => handleLaunch("/dashboard/pumpfun")} className="group flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:border-primary/40 transition-all hover:-translate-y-0.5 duration-200 text-left">
                    <div className="w-9 h-9 rounded-lg bg-purple-500/15 flex items-center justify-center shrink-0">
                      <Rocket className="w-4 h-4 text-purple-400" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold group-hover:text-primary transition-colors">Launch on pump.fun</div>
                      <div className="text-[10px] text-muted-foreground">Bonding curve + Jito snipe</div>
                    </div>
                  </button>
                  <button onClick={() => handleLaunch("/dashboard/create-token")} className="group flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:border-primary/40 transition-all hover:-translate-y-0.5 duration-200 text-left">
                    <div className="w-9 h-9 rounded-lg bg-buy/15 flex items-center justify-center shrink-0">
                      <Coins className="w-4 h-4 text-buy" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold group-hover:text-primary transition-colors">Launch on Raydium</div>
                      <div className="text-[10px] text-muted-foreground">Mint SPL + CPMM pool</div>
                    </div>
                  </button>
                  <button onClick={() => handleLaunch("/dashboard/volume")} className="group flex items-center gap-3 p-3 rounded-lg border border-border bg-card hover:border-primary/40 transition-all hover:-translate-y-0.5 duration-200 text-left">
                    <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
                      <TrendingUp className="w-4 h-4 text-primary" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold group-hover:text-primary transition-colors">I have a token</div>
                      <div className="text-[10px] text-muted-foreground">Paste address → volume</div>
                    </div>
                  </button>
                </div>
              </FadeIn>

              <FadeIn delay={0.35}>
                <div className="flex flex-wrap items-center gap-4 mb-6">
                  <a href="#demo"
                    className="inline-flex items-center gap-2 text-sm font-semibold border border-primary/40 text-primary bg-primary/5 px-4 py-2 rounded-lg hover:bg-primary/10 transition-all hover:-translate-y-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                    See a live demo
                  </a>
                  <button onClick={() => handleLaunch("/dashboard")}
                    className="inline-flex items-center gap-2 text-sm font-bold bg-primary text-primary-foreground px-4 py-2 rounded-lg hover:bg-primary/90 transition-all hover:-translate-y-0.5 shadow-lg shadow-primary/20">
                    Get Started <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-6 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-buy" /> No API keys</span>
                  <span className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-buy" /> No subscriptions</span>
                  <span className="flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-buy" /> Self-custodial</span>
                </div>
              </FadeIn>
            </div>

            <FadeIn delay={0.3} y={0}>
              <div className="lg:ml-auto w-full max-w-xl animate-float" style={{ animationDuration: "6s" }}>
                <SimulatedChart />
              </div>
            </FadeIn>
          </div>
        </div>
      </section>

      {/* ── Live Demo ─────────────────────────────────────────────────────── */}
      <LiveDemoSection onLaunch={handleLaunch} />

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
                No subscriptions. No API keys. Deposit SOL to your own wallet and start.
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
              <button
                onClick={() => handleLaunch("/dashboard")}
                className="relative w-full text-center py-3 rounded-lg text-sm font-bold bg-primary text-primary-foreground hover:bg-primary/90 transition-all shadow-lg shadow-primary/25 hover:shadow-primary/40">
                Open the Dashboard — Free
              </button>
            </div>
          </div>
        </FadeIn>
        <p className="text-center text-xs text-muted-foreground mt-8">
          Your SOL stays in your own wallet. Standard Solana network fees and Jito tips apply.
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
                <button
                  onClick={() => handleLaunch(card.href)}
                  className={`group p-6 rounded-xl border border-border bg-card ${card.border} transition-all flex flex-col gap-4 hover:-translate-y-1 duration-300 w-full text-left`}>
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
                </button>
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
              <span className="text-sm text-muted-foreground">RaydiumPump — Free Solana Volume Bot for Raydium &amp; pump.fun</span>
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
            <div className="flex items-center gap-4">
              <Link href="/terms" className="hover:text-foreground transition-colors">Terms of Service</Link>
              <p className="font-mono">SOL · RAY · PUMP · DEXSCREENER</p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  )
}
