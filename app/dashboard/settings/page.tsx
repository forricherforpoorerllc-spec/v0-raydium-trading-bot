"use client"

import { useState } from "react"
import { Save, Eye, EyeOff, Info, CheckCircle, RotateCcw, ExternalLink } from "lucide-react"

// Default values exactly from swapConfig.ts
const DEFAULTS = {
  rpcUrl:                  "https://serene-green-waterfall.solana-mainnet.quiknode.pro/f8c6f111811d71021ebbda753f89452e6820735a/",
  slippagePercent:         25,
  minBuyPct:               5,
  maxBuyPct:               15,
  minSellPct:              50,
  maxSellPct:              100,
  buyDuration:             61000,
  sellDuration:            30000,
  loopInterval:            8000,
  maxRetries:              15,
  maxLamports:             6000,
  poolSearchMaxRetries:    10,
  poolSearchRetryInterval: 2000,
  rentExemptFee:           900000,
  tokenTransferThreshold:  0,
  sessionDir:              "./sessions",
}

type Config = typeof DEFAULTS

function Tip({ text }: { text: string }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative group inline-block">
      <button onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}
        onClick={() => setShow(!show)}>
        <Info className="w-3.5 h-3.5 text-muted-foreground" />
      </button>
      {show && (
        <div className="absolute left-0 bottom-full mb-1.5 w-64 p-2.5 rounded-md bg-card border border-border text-xs text-muted-foreground z-30 shadow-xl pointer-events-none">
          {text}
        </div>
      )}
    </div>
  )
}

function Field({
  label, tooltip, children, mono = false,
}: { label: string; tooltip?: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</label>
        {tooltip && <Tip text={tooltip} />}
      </div>
      {children}
    </div>
  )
}

function NumInput({ value, onChange, min, max, step = 1 }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number
}) {
  return (
    <input type="number" value={value} min={min} max={max} step={step}
      onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
      className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
  )
}

function Section({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="px-4 py-3 border-b border-border bg-secondary/20">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
        {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
      </div>
      <div className="p-4 flex flex-col gap-4">{children}</div>
    </div>
  )
}

export default function SettingsPage() {
  const [cfg, setCfg] = useState<Config>(DEFAULTS)
  const [showRpc, setShowRpc] = useState(false)
  const [saved, setSaved] = useState(false)

  const set = <K extends keyof Config>(key: K, value: Config[K]) => {
    setCfg((p) => ({ ...p, [key]: value }))
    setSaved(false)
  }

  const reset = () => { setCfg(DEFAULTS); setSaved(false) }

  const handleSave = () => {
    setSaved(true)
    setTimeout(() => setSaved(false), 3000)
  }

  const cycleMs = cfg.buyDuration + cfg.sellDuration
  const halfLoop = cfg.loopInterval / 2

  return (
    <div className="p-4 sm:p-6 max-w-2xl flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Bot Configuration</h2>
          <p className="text-xs text-muted-foreground">
            Maps directly to <span className="font-mono text-foreground">swapConfig.ts</span>. Applied to new sessions — active sessions use their startup config.
          </p>
        </div>
        <button onClick={reset}
          className="flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors shrink-0">
          <RotateCcw className="w-3.5 h-3.5" /> Reset defaults
        </button>
      </div>

      {/* ── RPC ─────────────────────────────────────────────────────────────── */}
      <Section title="RPC Connection" sub="Used for all on-chain queries: pool detection, balance reads, transaction submission">
        <Field label="RPC URL" tooltip="Full HTTP endpoint. QuickNode or Helius recommended — getProgramAccounts calls require high throughput for pool scanning.">
          <div className="flex gap-2">
            <input type={showRpc ? "text" : "password"} value={cfg.rpcUrl}
              onChange={(e) => set("rpcUrl", e.target.value)}
              className="flex-1 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors"
              placeholder="https://your-rpc.quiknode.pro/..." />
            <button onClick={() => setShowRpc(!showRpc)}
              className="px-3 border border-border rounded-md bg-secondary text-muted-foreground hover:text-foreground transition-colors">
              {showRpc ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </Field>
        <div className="flex items-center gap-2 text-xs text-muted-foreground p-3 rounded-md bg-background border border-border">
          <span>Raydium V4 AMM:</span>
          <span className="font-mono text-foreground">675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8</span>
          <a href="https://solscan.io/account/675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"
            target="_blank" rel="noopener noreferrer"
            className="text-primary hover:underline flex items-center gap-1 ml-auto">
            View <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </Section>

      {/* ── SWAP CONFIG ──────────────────────────────────────────────────────── */}
      <Section title="Swap Parameters" sub="Core swap settings passed to RaydiumSwap.getSwapTransaction()">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Slippage %" tooltip="SLIPPAGE_PERCENT — maximum slippage tolerance. Default 25% for low-liquidity meme tokens. Passed to getSwapTransaction().">
            <NumInput value={cfg.slippagePercent} onChange={(v) => set("slippagePercent", v)} min={1} max={100} />
          </Field>
          <Field label="Max Lamports (priority fee)" tooltip="maxLamports — microLamports for the compute budget instruction. Higher = faster block inclusion during congestion. Default: 6000.">
            <NumInput value={cfg.maxLamports} onChange={(v) => set("maxLamports", v)} min={1000} max={5000000} step={1000} />
          </Field>
          <Field label="Max Retries" tooltip="maxRetries — number of times to retry a failed swap or transfer before giving up. Default: 15.">
            <NumInput value={cfg.maxRetries} onChange={(v) => set("maxRetries", v)} min={1} max={50} />
          </Field>
          <Field label="Rent-Exempt Fee (lamports)" tooltip="RENT_EXEMPT_FEE — deducted from SOL balance before calculating send amount to avoid draining wallet. Default: 900000 lamports (0.0009 SOL).">
            <NumInput value={cfg.rentExemptFee} onChange={(v) => set("rentExemptFee", v)} min={0} step={100000} />
          </Field>
        </div>
      </Section>

      {/* ── BUY/SELL PERCENTAGES ─────────────────────────────────────────────── */}
      <Section title="Buy / Sell Percentages"
        sub="getRandomAmount() and getRandomSellAmount() use these to randomise swap sizes">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Min Buy %" tooltip="minPercentage — lower bound for buy amount as % of SOL wallet balance. Default: 5%.">
            <NumInput value={cfg.minBuyPct} onChange={(v) => set("minBuyPct", v)} min={1} max={50} />
          </Field>
          <Field label="Max Buy %" tooltip="maxPercentage — upper bound for buy amount. Default: 15%. Buy amount = random(5%–15%) × solBalance.">
            <NumInput value={cfg.maxBuyPct} onChange={(v) => set("maxBuyPct", v)} min={1} max={100} />
          </Field>
          <Field label="Min Sell %" tooltip="minSellPercentage — lower bound for sell as % of token balance. Default: 50%.">
            <NumInput value={cfg.minSellPct} onChange={(v) => set("minSellPct", v)} min={1} max={100} />
          </Field>
          <Field label="Max Sell %" tooltip="maxSellPercentage — upper bound for sell. Default: 100% (sell everything). Sell amount = random(50%–100%) × tokenBalance.">
            <NumInput value={cfg.maxSellPct} onChange={(v) => set("maxSellPct", v)} min={1} max={100} />
          </Field>
        </div>
        <div className="p-3 rounded-md bg-background border border-border text-xs text-muted-foreground">
          Per tx: buy <strong className="text-foreground font-mono">{cfg.minBuyPct}%–{cfg.maxBuyPct}%</strong> of SOL balance ·
          sell <strong className="text-foreground font-mono">{cfg.minSellPct}%–{cfg.maxSellPct}%</strong> of token balance
        </div>
      </Section>

      {/* ── TIMING ───────────────────────────────────────────────────────────── */}
      <Section title="Timing (milliseconds)"
        sub="Controls phase durations and loop cadence — these directly affect transaction rate">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Buy Phase Duration (ms)"
            tooltip="buyDuration — how long the buy phase runs per lap. Default: 61,000ms (61s). Used in startTrading.ts swapLoop.">
            <NumInput value={cfg.buyDuration} onChange={(v) => set("buyDuration", v)} min={5000} step={1000} />
          </Field>
          <Field label="Sell Phase Duration (ms)"
            tooltip="sellDuration — how long the sell phase runs per lap. Default: 30,000ms (30s). Bot sells 50–100% of tokens during this window.">
            <NumInput value={cfg.sellDuration} onChange={(v) => set("sellDuration", v)} min={5000} step={1000} />
          </Field>
          <Field label="Loop Interval (ms)"
            tooltip="loopInterval — the full interval. loopInterval/2 is used between individual swaps inside each phase. Default: 8,000ms → 4s between swaps.">
            <NumInput value={cfg.loopInterval} onChange={(v) => set("loopInterval", v)} min={1000} step={500} />
          </Field>
          <Field label="Wallet Stagger (ms)"
            tooltip="Hard-coded 700ms delay between wallet-level transactions (SOL distribution, token transfer) to avoid RPC rate limits.">
            <input type="number" value={700} disabled
              className="w-full bg-secondary/50 border border-border rounded-md px-3 py-2 text-sm font-mono text-muted-foreground cursor-not-allowed" />
          </Field>
        </div>

        {/* Computed timing preview */}
        <div className="p-3 rounded-md bg-background border border-border text-xs grid sm:grid-cols-3 gap-3">
          <div>
            <p className="text-muted-foreground mb-0.5">Cycle length</p>
            <p className="font-mono font-semibold text-foreground">{(cycleMs / 1000).toFixed(0)}s</p>
            <p className="text-muted-foreground">{(cfg.buyDuration / 1000).toFixed(0)}s buy + {(cfg.sellDuration / 1000).toFixed(0)}s sell</p>
          </div>
          <div>
            <p className="text-muted-foreground mb-0.5">Swap interval</p>
            <p className="font-mono font-semibold text-foreground">{(halfLoop / 1000).toFixed(1)}s</p>
            <p className="text-muted-foreground">loopInterval / 2</p>
          </div>
          <div>
            <p className="text-muted-foreground mb-0.5">Makers+Vol lap</p>
            <p className="font-mono font-semibold text-foreground">~3 min</p>
            <p className="text-muted-foreground">181,000ms hard limit</p>
          </div>
        </div>
      </Section>

      {/* ── POOL DETECTION ───────────────────────────────────────────────────── */}
      <Section title="Pool Detection"
        sub="performSwap() retries getProgramAccounts until pool keys are found">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Max Pool Search Retries"
            tooltip="poolSearchMaxRetries — how many times to scan Raydium V4 for the pool. Default: 10.">
            <NumInput value={cfg.poolSearchMaxRetries} onChange={(v) => set("poolSearchMaxRetries", v)} min={1} max={50} />
          </Field>
          <Field label="Retry Interval (ms)"
            tooltip="poolSearchRetryInterval — wait time between pool search attempts. Default: 2,000ms.">
            <NumInput value={cfg.poolSearchRetryInterval} onChange={(v) => set("poolSearchRetryInterval", v)} min={500} max={10000} step={500} />
          </Field>
        </div>
        <div className="p-3 rounded-md bg-background border border-border text-xs text-muted-foreground">
          Max wait before giving up: <strong className="text-foreground font-mono">{((cfg.poolSearchMaxRetries * cfg.poolSearchRetryInterval) / 1000).toFixed(0)}s</strong>
          {" "} ({cfg.poolSearchMaxRetries} × {(cfg.poolSearchRetryInterval / 1000).toFixed(1)}s)
        </div>
      </Section>

      {/* ── ADVANCED ─────────────────────────────────────────────────────────── */}
      <Section title="Advanced"
        sub="Token transfer threshold and session file path">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Token Transfer Threshold"
            tooltip="TOKEN_TRANSFER_THRESHOLD — minimum tokens to leave in wallet during collection. Default: 0 (transfer everything). collectSolAndTokensFromTradingWallets() uses this.">
            <NumInput value={cfg.tokenTransferThreshold} onChange={(v) => set("tokenTransferThreshold", v)} min={0} />
          </Field>
          <Field label="Session Directory"
            tooltip="SESSION_DIR — path to save session JSON files. Default: ./sessions">
            <input type="text" value={cfg.sessionDir} onChange={(e) => set("sessionDir", e.target.value)}
              className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
          </Field>
        </div>
      </Section>

      {/* Save / reset bar */}
      <div className="flex items-center justify-between gap-4 pt-2">
        <p className="text-xs text-muted-foreground max-w-xs">
          Settings apply to new sessions only. Active sessions use the config from when they were created.
        </p>
        <button onClick={handleSave}
          className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-semibold transition-colors shrink-0 ${
            saved ? "bg-buy/20 text-buy border border-buy/30" : "bg-primary text-primary-foreground hover:bg-primary/90"
          }`}>
          {saved ? <CheckCircle className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          {saved ? "Configuration saved" : "Save Configuration"}
        </button>
      </div>
    </div>
  )
}
