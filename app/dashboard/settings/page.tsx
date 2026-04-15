"use client"

import { useEffect, useMemo, useState } from "react"
import { AlertCircle, CheckCircle, ChevronDown, Loader2, RotateCcw, Save, Shield, Zap, TrendingUp, Eye, SlidersHorizontal } from "lucide-react"
import { useSettings } from "@/lib/hooks"
import { toast } from "@/lib/components"
import * as api from "@/lib/api-client"

type TabId = "connection" | "alerts" | "advanced"
type LogLevel = "debug" | "info" | "warn" | "error"
type PresetId = "conservative" | "moderate" | "aggressive" | "stealth" | "custom"

const TAB_LABELS: Record<TabId, string> = {
  connection: "Connection",
  alerts: "Alerts",
  advanced: "Advanced",
}

/* ── Preset-controlled keys (trading / stealth / timing) ─────────────────── */
type PresetKeys = {
  minBuyPct: number
  maxBuyPct: number
  minSellPct: number
  maxSellPct: number
  distJitterPercent: number
  lapDurationJitterPercent: number
  dustHolderPercent: number
  dustRetainPercent: number
  buyDuration: number
  sellDuration: number
  loopInterval: number
  slippagePercent: number
  maxLamports: number
  maxRetries: number
}

const PRESET_VALUES: Record<Exclude<PresetId, "custom">, PresetKeys> = {
  conservative: {
    minBuyPct: 3, maxBuyPct: 10,
    minSellPct: 60, maxSellPct: 100,
    distJitterPercent: 35, lapDurationJitterPercent: 30,
    dustHolderPercent: 10, dustRetainPercent: 5,
    buyDuration: 90000, sellDuration: 45000, loopInterval: 12000,
    slippagePercent: 3, maxLamports: 30000, maxRetries: 20,
  },
  moderate: {
    minBuyPct: 5, maxBuyPct: 15,
    minSellPct: 50, maxSellPct: 100,
    distJitterPercent: 25, lapDurationJitterPercent: 20,
    dustHolderPercent: 0, dustRetainPercent: 5,
    buyDuration: 61000, sellDuration: 30000, loopInterval: 8000,
    slippagePercent: 5, maxLamports: 50000, maxRetries: 15,
  },
  aggressive: {
    minBuyPct: 10, maxBuyPct: 25,
    minSellPct: 80, maxSellPct: 100,
    distJitterPercent: 10, lapDurationJitterPercent: 10,
    dustHolderPercent: 0, dustRetainPercent: 0,
    buyDuration: 30000, sellDuration: 15000, loopInterval: 5000,
    slippagePercent: 8, maxLamports: 80000, maxRetries: 10,
  },
  stealth: {
    minBuyPct: 2, maxBuyPct: 8,
    minSellPct: 40, maxSellPct: 90,
    distJitterPercent: 45, lapDurationJitterPercent: 40,
    dustHolderPercent: 20, dustRetainPercent: 10,
    buyDuration: 120000, sellDuration: 60000, loopInterval: 15000,
    slippagePercent: 4, maxLamports: 40000, maxRetries: 25,
  },
}

const PRESET_META: Record<PresetId, { label: string; desc: string; icon: typeof Shield; color: string; stats?: string[] }> = {
  conservative: {
    label: "Conservative",
    desc: "Slower cadence, high randomization. Safe for new tokens.",
    icon: Shield,
    color: "text-buy",
    stats: ["3-10% buys", "90s phases", "35% jitter"],
  },
  moderate: {
    label: "Moderate",
    desc: "Balanced speed and stealth. Good all-around default.",
    icon: TrendingUp,
    color: "text-primary",
    stats: ["5-15% buys", "61s phases", "25% jitter"],
  },
  aggressive: {
    label: "Aggressive",
    desc: "Fast execution, minimal randomization. Maximum throughput.",
    icon: Zap,
    color: "text-amber",
    stats: ["10-25% buys", "30s phases", "10% jitter"],
  },
  stealth: {
    label: "Stealth",
    desc: "Maximum anti-fingerprint. Slow but very hard to detect.",
    icon: Eye,
    color: "text-purple-400",
    stats: ["2-8% buys", "120s phases", "45% jitter"],
  },
  custom: {
    label: "Custom",
    desc: "Full manual control over every parameter.",
    icon: SlidersHorizontal,
    color: "text-muted-foreground",
  },
}

const DEFAULTS = {
  rpcUrl: "",
  rpcFallback1: "",
  rpcFallback2: "",
  jitoEnabled: false,
  jitoTipLamports: 10000,
  jitoBlockEngine: "https://ny.mainnet.block-engine.jito.wtf",

  alertWebhookUrl: "",
  alertCrash: true,
  alertWhale: true,
  alertPnl: true,
  alertStatus: true,

  minBuyPct: 5,
  maxBuyPct: 15,
  minSellPct: 50,
  maxSellPct: 100,

  distJitterPercent: 25,
  lapDurationJitterPercent: 20,
  dustHolderPercent: 0,
  dustRetainPercent: 5,

  buyDuration: 61000,
  sellDuration: 30000,
  loopInterval: 8000,

  poolSearchMaxRetries: 10,
  poolSearchRetryInterval: 2000,

  coldWalletAddress: "",
  coldWalletMinKeepSol: 0.5,
  coldWalletSweepEveryN: 0,

  dryRun: false,
  simTokenPriceSol: 0.000001,

  logLevel: "info" as LogLevel,
  logDir: "",

  pumpportalUrl: "https://pumpportal.fun/api/trade-local",
  pumpswapPriorityFee: 0.00005,

  slippagePercent: 5,
  maxLamports: 50000,
  maxRetries: 15,
  rentExemptFee: 900000,
  tokenTransferThreshold: 0,
  minPoolLiquiditySol: 0,
  sessionDir: "./sessions",
}

/* Detect which preset (if any) matches the current config */
function detectPreset(cfg: Config): PresetId {
  for (const [id, vals] of Object.entries(PRESET_VALUES) as [Exclude<PresetId, "custom">, PresetKeys][]) {
    const match = (Object.keys(vals) as (keyof PresetKeys)[]).every((k) => cfg[k] === vals[k])
    if (match) return id
  }
  return "custom"
}

type Config = typeof DEFAULTS

function Tip({ text }: { text: string }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative inline-block">
      <button type="button" onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)} onClick={() => setShow((v) => !v)}>
        <span className="text-xs text-muted-foreground">?</span>
      </button>
      {show && (
        <div className="absolute left-0 bottom-full mb-1.5 w-64 p-2.5 rounded-md bg-card border border-border text-sm text-muted-foreground z-30 shadow-xl pointer-events-none">
          {text}
        </div>
      )}
    </div>
  )
}

function Field({ label, tooltip, children }: { label: string; tooltip?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <label className="text-sm font-medium text-muted-foreground uppercase tracking-wide">{label}</label>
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
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
      className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors"
    />
  )
}

function Toggle({ checked, onChange, label, sub }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; sub?: string
}) {
  return (
    <label className="flex items-center gap-3 cursor-pointer">
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={`w-10 h-5 rounded-full transition-colors relative shrink-0 ${checked ? "bg-primary" : "bg-secondary border border-border"}`}
      >
        <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
      </button>
      <div>
        <p className="text-sm font-medium">{label}</p>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </div>
    </label>
  )
}

function SelectMenu<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T
  onChange: (next: T) => void
  options: Array<{ value: T; label: string }>
}) {
  const [open, setOpen] = useState(false)
  const current = options.find((o) => o.value === value)

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors"
      >
        <span>{current?.label || value}</span>
        <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute top-full mt-1 w-full rounded-md border border-border bg-card shadow-xl z-30 overflow-hidden">
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => { onChange(opt.value); setOpen(false) }}
              className={`w-full text-left px-3 py-2 text-sm transition-colors ${value === opt.value ? "bg-primary/10 text-primary" : "hover:bg-secondary/50"}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Collapsible({
  title,
  desc,
  open,
  setOpen,
  children,
}: {
  title: string
  desc: string
  open: boolean
  setOpen: (v: boolean) => void
  children: React.ReactNode
}) {
  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <button type="button" onClick={() => setOpen(!open)} className="w-full px-4 py-3 text-left hover:bg-secondary/20 transition-colors">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide">{title}</p>
            <p className="text-sm text-muted-foreground mt-0.5">{desc}</p>
          </div>
          <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
        </div>
      </button>
      {open && <div className="p-4 border-t border-border flex flex-col gap-4">{children}</div>}
    </div>
  )
}

function isHttpUrl(url: string) {
  try {
    const u = new URL(url)
    return u.protocol === "http:" || u.protocol === "https:"
  } catch {
    return false
  }
}

export default function SettingsPage() {
  const { settings, loading, error: loadError } = useSettings()
  const [tab, setTab] = useState<TabId>("connection")

  const [cfg, setCfg] = useState<Config>(DEFAULTS)
  const [initialCfg, setInitialCfg] = useState<Config>(DEFAULTS)
  const [errors, setErrors] = useState<string[]>([])
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [activePreset, setActivePreset] = useState<PresetId>("moderate")

  const [openStealth, setOpenStealth] = useState(true)
  const [openTiming, setOpenTiming] = useState(true)
  const [openPool, setOpenPool] = useState(false)
  const [openCold, setOpenCold] = useState(false)
  const [openDryRun, setOpenDryRun] = useState(false)
  const [openLogging, setOpenLogging] = useState(false)
  const [openPumpSwap, setOpenPumpSwap] = useState(false)

  const isDirty = useMemo(() => JSON.stringify(cfg) !== JSON.stringify(initialCfg), [cfg, initialCfg])

  useEffect(() => {
    if (!settings) return

    const next: Config = {
      ...DEFAULTS,
      rpcUrl: settings.RPC_URL || DEFAULTS.rpcUrl,
      rpcFallback1: settings.RPC_URL_FALLBACK_1 || DEFAULTS.rpcFallback1,
      rpcFallback2: settings.RPC_URL_FALLBACK_2 || DEFAULTS.rpcFallback2,
      jitoEnabled: settings.JITO_ENABLED === "true",
      jitoTipLamports: settings.JITO_TIP_LAMPORTS ? parseInt(settings.JITO_TIP_LAMPORTS, 10) : DEFAULTS.jitoTipLamports,
      jitoBlockEngine: settings.JITO_BLOCK_ENGINE_URL || DEFAULTS.jitoBlockEngine,

      alertWebhookUrl: settings.ALERT_WEBHOOK_URL || DEFAULTS.alertWebhookUrl,
      alertCrash: (settings.ALERT_TYPES || "crash,whale,pnl,status").split(",").includes("crash"),
      alertWhale: (settings.ALERT_TYPES || "crash,whale,pnl,status").split(",").includes("whale"),
      alertPnl: (settings.ALERT_TYPES || "crash,whale,pnl,status").split(",").includes("pnl"),
      alertStatus: (settings.ALERT_TYPES || "crash,whale,pnl,status").split(",").includes("status"),

      minBuyPct: settings.minPercentage ? parseInt(settings.minPercentage, 10) : DEFAULTS.minBuyPct,
      maxBuyPct: settings.maxPercentage ? parseInt(settings.maxPercentage, 10) : DEFAULTS.maxBuyPct,
      minSellPct: settings.minSellPercentage ? parseInt(settings.minSellPercentage, 10) : DEFAULTS.minSellPct,
      maxSellPct: settings.maxSellPercentage ? parseInt(settings.maxSellPercentage, 10) : DEFAULTS.maxSellPct,

      distJitterPercent: settings.DIST_JITTER_PERCENT ? parseInt(settings.DIST_JITTER_PERCENT, 10) : DEFAULTS.distJitterPercent,
      lapDurationJitterPercent: settings.LAP_DURATION_JITTER_PERCENT ? parseInt(settings.LAP_DURATION_JITTER_PERCENT, 10) : DEFAULTS.lapDurationJitterPercent,
      dustHolderPercent: settings.DUST_HOLDER_PERCENT ? parseFloat(settings.DUST_HOLDER_PERCENT) : DEFAULTS.dustHolderPercent,
      dustRetainPercent: settings.DUST_RETAIN_PERCENT ? parseFloat(settings.DUST_RETAIN_PERCENT) : DEFAULTS.dustRetainPercent,

      buyDuration: settings.buyDuration ? parseInt(settings.buyDuration, 10) : DEFAULTS.buyDuration,
      sellDuration: settings.sellDuration ? parseInt(settings.sellDuration, 10) : DEFAULTS.sellDuration,
      loopInterval: settings.loopInterval ? parseInt(settings.loopInterval, 10) : DEFAULTS.loopInterval,

      poolSearchMaxRetries: settings.poolSearchMaxRetries ? parseInt(settings.poolSearchMaxRetries, 10) : DEFAULTS.poolSearchMaxRetries,
      poolSearchRetryInterval: settings.poolSearchRetryInterval ? parseInt(settings.poolSearchRetryInterval, 10) : DEFAULTS.poolSearchRetryInterval,

      coldWalletAddress: settings.COLD_WALLET_ADDRESS || DEFAULTS.coldWalletAddress,
      coldWalletMinKeepSol: settings.COLD_WALLET_MIN_KEEP_SOL ? parseFloat(settings.COLD_WALLET_MIN_KEEP_SOL) : DEFAULTS.coldWalletMinKeepSol,
      coldWalletSweepEveryN: settings.COLD_WALLET_SWEEP_EVERY_N_LAPS ? parseInt(settings.COLD_WALLET_SWEEP_EVERY_N_LAPS, 10) : DEFAULTS.coldWalletSweepEveryN,

      dryRun: settings.DRY_RUN === "true",
      simTokenPriceSol: settings.SIM_TOKEN_PRICE_SOL ? parseFloat(settings.SIM_TOKEN_PRICE_SOL) : DEFAULTS.simTokenPriceSol,

      logLevel: (settings.LOG_LEVEL as LogLevel) || DEFAULTS.logLevel,
      logDir: settings.LOG_DIR || DEFAULTS.logDir,

      pumpportalUrl: settings.PUMPPORTAL_URL || DEFAULTS.pumpportalUrl,
      pumpswapPriorityFee: settings.PUMPSWAP_PRIORITY_FEE_SOL ? parseFloat(settings.PUMPSWAP_PRIORITY_FEE_SOL) : DEFAULTS.pumpswapPriorityFee,

      slippagePercent: settings.SLIPPAGE_PERCENT ? parseInt(settings.SLIPPAGE_PERCENT, 10) : DEFAULTS.slippagePercent,
      maxLamports: settings.maxLamports ? parseInt(settings.maxLamports, 10) : DEFAULTS.maxLamports,
      maxRetries: settings.maxRetries ? parseInt(settings.maxRetries, 10) : DEFAULTS.maxRetries,
      rentExemptFee: settings.RENT_EXEMPT_FEE ? parseInt(settings.RENT_EXEMPT_FEE, 10) : DEFAULTS.rentExemptFee,
      tokenTransferThreshold: settings.TOKEN_TRANSFER_THRESHOLD ? parseInt(settings.TOKEN_TRANSFER_THRESHOLD, 10) : DEFAULTS.tokenTransferThreshold,
      minPoolLiquiditySol: settings.MIN_POOL_LIQUIDITY_SOL ? parseFloat(settings.MIN_POOL_LIQUIDITY_SOL) : DEFAULTS.minPoolLiquiditySol,
      sessionDir: settings.SESSION_DIR || DEFAULTS.sessionDir,
    }

    setCfg(next)
    setInitialCfg(next)
    setActivePreset(detectPreset(next))
  }, [settings])

  const set = <K extends keyof Config>(key: K, value: Config[K]) => {
    setCfg((p) => {
      const updated = { ...p, [key]: value }
      setActivePreset(detectPreset(updated))
      return updated
    })
    setSaved(false)
  }

  const applyPreset = (id: PresetId) => {
    if (id === "custom") {
      setActivePreset("custom")
      return
    }
    const vals = PRESET_VALUES[id]
    setCfg((p) => ({ ...p, ...vals }))
    setActivePreset(id)
    setSaved(false)
  }

  const reset = () => {
    setCfg(DEFAULTS)
    setActivePreset("moderate")
    setSaved(false)
    setErrors([])
  }

  const validate = () => {
    const errs: string[] = []

    if (!cfg.rpcUrl.trim()) errs.push("Primary RPC URL is required")
    if (cfg.rpcUrl.trim() && !isHttpUrl(cfg.rpcUrl.trim())) errs.push("Primary RPC URL is invalid")
    if (cfg.rpcFallback1.trim() && !isHttpUrl(cfg.rpcFallback1.trim())) errs.push("Fallback RPC 1 URL is invalid")
    if (cfg.rpcFallback2.trim() && !isHttpUrl(cfg.rpcFallback2.trim())) errs.push("Fallback RPC 2 URL is invalid")
    if (cfg.alertWebhookUrl.trim() && !isHttpUrl(cfg.alertWebhookUrl.trim())) errs.push("Alert webhook URL is invalid")

    if (cfg.minBuyPct >= cfg.maxBuyPct) errs.push("Min Buy % must be less than Max Buy %")
    if (cfg.minSellPct >= cfg.maxSellPct) errs.push("Min Sell % must be less than Max Sell %")

    return errs
  }

  const handleSave = async () => {
    const validation = validate()
    if (validation.length > 0) {
      setErrors(validation)
      toast("Fix validation errors before saving", "error")
      return
    }
    setSaving(true)

    const alertTypes = [
      cfg.alertCrash ? "crash" : null,
      cfg.alertWhale ? "whale" : null,
      cfg.alertPnl ? "pnl" : null,
      cfg.alertStatus ? "status" : null,
    ].filter(Boolean).join(",")

    try {
      await api.updateSettings({
        RPC_URL: cfg.rpcUrl,
        RPC_URL_FALLBACK_1: cfg.rpcFallback1,
        RPC_URL_FALLBACK_2: cfg.rpcFallback2,
        JITO_ENABLED: String(cfg.jitoEnabled),
        JITO_TIP_LAMPORTS: String(cfg.jitoTipLamports),
        JITO_BLOCK_ENGINE_URL: cfg.jitoBlockEngine,

        ALERT_WEBHOOK_URL: cfg.alertWebhookUrl,
        ALERT_TYPES: alertTypes,

        minPercentage: String(cfg.minBuyPct),
        maxPercentage: String(cfg.maxBuyPct),
        minSellPercentage: String(cfg.minSellPct),
        maxSellPercentage: String(cfg.maxSellPct),

        DIST_JITTER_PERCENT: String(cfg.distJitterPercent),
        LAP_DURATION_JITTER_PERCENT: String(cfg.lapDurationJitterPercent),
        DUST_HOLDER_PERCENT: String(cfg.dustHolderPercent),
        DUST_RETAIN_PERCENT: String(cfg.dustRetainPercent),

        buyDuration: String(cfg.buyDuration),
        sellDuration: String(cfg.sellDuration),
        loopInterval: String(cfg.loopInterval),

        poolSearchMaxRetries: String(cfg.poolSearchMaxRetries),
        poolSearchRetryInterval: String(cfg.poolSearchRetryInterval),

        COLD_WALLET_ADDRESS: cfg.coldWalletAddress,
        COLD_WALLET_MIN_KEEP_SOL: String(cfg.coldWalletMinKeepSol),
        COLD_WALLET_SWEEP_EVERY_N_LAPS: String(cfg.coldWalletSweepEveryN),

        DRY_RUN: String(cfg.dryRun),
        SIM_TOKEN_PRICE_SOL: String(cfg.simTokenPriceSol),

        LOG_LEVEL: cfg.logLevel,
        LOG_DIR: cfg.logDir,

        PUMPPORTAL_URL: cfg.pumpportalUrl,
        PUMPSWAP_PRIORITY_FEE_SOL: String(cfg.pumpswapPriorityFee),

        SLIPPAGE_PERCENT: String(cfg.slippagePercent),
        maxLamports: String(cfg.maxLamports),
        maxRetries: String(cfg.maxRetries),
        RENT_EXEMPT_FEE: String(cfg.rentExemptFee),
        TOKEN_TRANSFER_THRESHOLD: String(cfg.tokenTransferThreshold),
        MIN_POOL_LIQUIDITY_SOL: String(cfg.minPoolLiquiditySol),
        SESSION_DIR: cfg.sessionDir,
      })

      setInitialCfg(cfg)
      setSaved(true)
      setErrors([])
      toast("Settings saved", "success")
      setTimeout(() => setSaved(false), 2500)
    } catch (e: any) {
      toast(e.message || "Failed to save settings", "error")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-4 sm:p-6 max-w-3xl flex flex-col gap-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Settings</h1>
          <p className="text-sm text-muted-foreground">Pick a trading profile or go custom. Configure connection and alerts below.</p>
          {isDirty && (
            <p className="text-sm text-amber mt-1 flex items-center gap-1">
              <AlertCircle className="w-3 h-3" /> Unsaved changes
            </p>
          )}
        </div>
        <button onClick={reset} className="flex items-center gap-1.5 text-sm text-muted-foreground border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors shrink-0">
          <RotateCcw className="w-3.5 h-3.5" /> Reset to Defaults
        </button>
      </div>

      {loadError && (
        <div className="flex items-center gap-2 p-3 rounded-md border border-destructive/30 bg-destructive/10 text-sm text-destructive">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          Failed to load saved settings — showing defaults. {loadError}
        </div>
      )}

      {/* ── Preset Selector ──────────────────────────────────────────────── */}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-muted-foreground uppercase tracking-wide">Trading Profile</p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {(Object.keys(PRESET_META) as PresetId[]).map((id) => {
            const meta = PRESET_META[id]
            const Icon = meta.icon
            const active = activePreset === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => applyPreset(id)}
                className={`relative flex flex-col items-start gap-1.5 p-3 rounded-lg border text-left transition-all ${
                  active
                    ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                    : "border-border bg-card hover:border-primary/40 hover:bg-secondary/30"
                }`}
              >
                <div className="flex items-center gap-2">
                  <Icon className={`w-4 h-4 ${active ? meta.color : "text-muted-foreground"}`} />
                  <span className={`text-sm font-semibold ${active ? "text-foreground" : "text-muted-foreground"}`}>{meta.label}</span>
                </div>
                <p className="text-[11px] leading-tight text-muted-foreground">{meta.desc}</p>
                {meta.stats && (
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {meta.stats.map((s) => (
                      <span key={s} className={`text-[10px] px-1.5 py-0.5 rounded-full ${active ? "bg-primary/10 text-primary" : "bg-secondary text-muted-foreground"}`}>{s}</span>
                    ))}
                  </div>
                )}
                {active && <div className="absolute top-2 right-2 w-2 h-2 rounded-full bg-primary" />}
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {(["connection", "alerts", "advanced"] as TabId[]).map((id) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`text-sm px-3 py-2 rounded-md border transition-colors ${tab === id ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
          >
            {TAB_LABELS[id]}
          </button>
        ))}
      </div>

      {errors.length > 0 && (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 flex flex-col gap-1">
          {errors.map((e, i) => (
              <div key={i} className="flex items-center gap-2 text-sm text-destructive">
              <AlertCircle className="w-3 h-3 shrink-0" />{e}
            </div>
          ))}
        </div>
      )}

      {tab === "connection" && (
        <div className="flex flex-col gap-4">
          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-4">
            <Field label="Primary RPC URL" tooltip="Main endpoint used for all trading and account queries.">
              <input value={cfg.rpcUrl} onChange={(e) => set("rpcUrl", e.target.value)} className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" placeholder="https://your-rpc-endpoint" />
            </Field>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Fallback RPC 1" tooltip="Used if primary fails or times out.">
                <input value={cfg.rpcFallback1} onChange={(e) => set("rpcFallback1", e.target.value)} className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" placeholder="https://fallback-1" />
              </Field>
              <Field label="Fallback RPC 2" tooltip="Third endpoint in failover order.">
                <input value={cfg.rpcFallback2} onChange={(e) => set("rpcFallback2", e.target.value)} className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" placeholder="https://fallback-2" />
              </Field>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-4">
            <Toggle checked={cfg.jitoEnabled} onChange={(v) => set("jitoEnabled", v)} label="Enable Jito Bundles" sub="Bundle buy txs through Jito block engine." />
            {cfg.jitoEnabled && (
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Jito Block Engine" tooltip="Regional Jito relay URL.">
                  <input value={cfg.jitoBlockEngine} onChange={(e) => set("jitoBlockEngine", e.target.value)} className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" />
                </Field>
                <Field label="Jito Tip (lamports)" tooltip="Tip per bundle for inclusion priority.">
                  <NumInput value={cfg.jitoTipLamports} onChange={(v) => set("jitoTipLamports", v)} min={1000} step={5000} />
                </Field>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "alerts" && (
        <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-4">
          <Field label="Webhook URL" tooltip="Discord/Telegram webhook endpoint for bot alerts.">
            <input
              value={cfg.alertWebhookUrl}
              onChange={(e) => set("alertWebhookUrl", e.target.value)}
              className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary"
              placeholder="https://discord.com/api/webhooks/..."
            />
          </Field>

          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium text-muted-foreground uppercase tracking-wide">Alert Types</p>
            {[
              { key: "alertCrash", label: "Crash / runtime errors" },
              { key: "alertWhale", label: "Whale detection / holder threshold" },
              { key: "alertPnl", label: "P&L and lap summaries" },
              { key: "alertStatus", label: "Session state changes" },
            ].map((row) => (
              <label key={row.key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={cfg[row.key as keyof Config] as boolean}
                  onChange={(e) => set(row.key as keyof Config, e.target.checked as never)}
                  className="accent-primary"
                />
                <span>{row.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {tab === "advanced" && (
        <div className="flex flex-col gap-3">
          <Collapsible title="Stealth" desc="Randomization and holder-retention controls" open={openStealth} setOpen={setOpenStealth}>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Distribution Jitter %" tooltip="Randomize SOL distribution per wallet by +/- N%.">
                <NumInput value={cfg.distJitterPercent} onChange={(v) => set("distJitterPercent", v)} min={0} max={50} />
              </Field>
              <Field label="Lap Duration Jitter %" tooltip="Randomize phase durations by +/- N% per lap.">
                <NumInput value={cfg.lapDurationJitterPercent} onChange={(v) => set("lapDurationJitterPercent", v)} min={0} max={50} />
              </Field>
              <Field label="Dust Holder %" tooltip="Percent of wallets that keep token dust.">
                <NumInput value={cfg.dustHolderPercent} onChange={(v) => set("dustHolderPercent", v)} min={0} max={100} />
              </Field>
              <Field label="Dust Retain %" tooltip="Percent retained in selected dust-holder wallets.">
                <NumInput value={cfg.dustRetainPercent} onChange={(v) => set("dustRetainPercent", v)} min={0} max={100} />
              </Field>
            </div>
          </Collapsible>

          <Collapsible title="Timing" desc="Buy/sell phase and cadence controls" open={openTiming} setOpen={setOpenTiming}>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Min Buy %" tooltip="Lower bound for SOL buy percentage per tx.">
                <NumInput value={cfg.minBuyPct} onChange={(v) => set("minBuyPct", v)} min={1} max={100} />
              </Field>
              <Field label="Max Buy %" tooltip="Upper bound for SOL buy percentage per tx.">
                <NumInput value={cfg.maxBuyPct} onChange={(v) => set("maxBuyPct", v)} min={1} max={100} />
              </Field>
              <Field label="Min Sell %" tooltip="Lower bound for token sell percentage per tx.">
                <NumInput value={cfg.minSellPct} onChange={(v) => set("minSellPct", v)} min={1} max={100} />
              </Field>
              <Field label="Max Sell %" tooltip="Upper bound for token sell percentage per tx.">
                <NumInput value={cfg.maxSellPct} onChange={(v) => set("maxSellPct", v)} min={1} max={100} />
              </Field>
              <Field label="Buy Duration (ms)" tooltip="Length of buy phase per lap.">
                <NumInput value={cfg.buyDuration} onChange={(v) => set("buyDuration", v)} min={5000} step={1000} />
              </Field>
              <Field label="Sell Duration (ms)" tooltip="Length of sell phase per lap.">
                <NumInput value={cfg.sellDuration} onChange={(v) => set("sellDuration", v)} min={5000} step={1000} />
              </Field>
              <Field label="Loop Interval (ms)" tooltip="Main bot loop delay; effective tx spacing is loop/2.">
                <NumInput value={cfg.loopInterval} onChange={(v) => set("loopInterval", v)} min={1000} step={500} />
              </Field>
            </div>
          </Collapsible>

          <Collapsible title="Pool Detection" desc="Retries and wait timings while finding pools" open={openPool} setOpen={setOpenPool}>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Max Retries" tooltip="Number of retries while searching for pool keys.">
                <NumInput value={cfg.poolSearchMaxRetries} onChange={(v) => set("poolSearchMaxRetries", v)} min={1} max={50} />
              </Field>
              <Field label="Retry Interval (ms)" tooltip="Delay between pool-search retries.">
                <NumInput value={cfg.poolSearchRetryInterval} onChange={(v) => set("poolSearchRetryInterval", v)} min={500} step={500} />
              </Field>
            </div>
          </Collapsible>

          <Collapsible title="Cold Sweep" desc="Auto-sweep excess SOL to cold wallet" open={openCold} setOpen={setOpenCold}>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Cold Wallet Address" tooltip="Destination wallet for periodic SOL sweeps.">
                <input value={cfg.coldWalletAddress} onChange={(e) => set("coldWalletAddress", e.target.value)} className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" />
              </Field>
              <Field label="Min Keep SOL" tooltip="SOL reserved in admin wallet before sweeping excess.">
                <NumInput value={cfg.coldWalletMinKeepSol} onChange={(v) => set("coldWalletMinKeepSol", v)} min={0} step={0.1} />
              </Field>
              <Field label="Sweep Every N Laps" tooltip="0 disables sweeping; otherwise run every N laps.">
                <NumInput value={cfg.coldWalletSweepEveryN} onChange={(v) => set("coldWalletSweepEveryN", v)} min={0} />
              </Field>
            </div>
          </Collapsible>

          <Collapsible title="Dry Run" desc="Simulation mode without real transactions" open={openDryRun} setOpen={setOpenDryRun}>
            <Toggle checked={cfg.dryRun} onChange={(v) => set("dryRun", v)} label="Enable Dry Run" sub="Runs session logic against simulated balances." />
            <Field label="Sim Token Price (SOL)" tooltip="Price used by buy/sell simulation logic.">
              <NumInput value={cfg.simTokenPriceSol} onChange={(v) => set("simTokenPriceSol", v)} min={0} step={0.000001} />
            </Field>
          </Collapsible>

          <Collapsible title="Logging" desc="Log verbosity and destination" open={openLogging} setOpen={setOpenLogging}>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Log Level" tooltip="Verbosity level for runtime logs.">
                <SelectMenu
                  value={cfg.logLevel}
                  onChange={(v) => set("logLevel", v)}
                  options={[
                    { value: "debug", label: "debug" },
                    { value: "info", label: "info" },
                    { value: "warn", label: "warn" },
                    { value: "error", label: "error" },
                  ]}
                />
              </Field>
              <Field label="Log Directory" tooltip="File path for structured logs; empty keeps console-only.">
                <input value={cfg.logDir} onChange={(e) => set("logDir", e.target.value)} className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" placeholder="./logs" />
              </Field>
            </div>
          </Collapsible>

          <Collapsible title="PumpSwap" desc="pump.fun / PumpSwap route and fee settings" open={openPumpSwap} setOpen={setOpenPumpSwap}>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Pumpportal URL" tooltip="Transaction builder endpoint for pump.fun routes.">
                <input value={cfg.pumpportalUrl} onChange={(e) => set("pumpportalUrl", e.target.value)} className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" />
              </Field>
              <Field label="Priority Fee (SOL)" tooltip="Priority fee sent per PumpSwap trade.">
                <NumInput value={cfg.pumpswapPriorityFee} onChange={(v) => set("pumpswapPriorityFee", v)} min={0} step={0.00001} />
              </Field>
            </div>
          </Collapsible>
        </div>
      )}

      <div className="flex items-center justify-between gap-4 pt-2">
        <p className="text-sm text-muted-foreground max-w-xs">Changes apply to new sessions. Active sessions continue with their startup config.</p>
        <button onClick={handleSave} disabled={loading || saving} className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-semibold transition-colors shrink-0 ${saved ? "bg-buy/20 text-buy border border-buy/30" : "bg-primary text-primary-foreground hover:bg-primary/90"} disabled:opacity-50`}>
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : saved ? <CheckCircle className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          {saving ? "Saving..." : saved ? "Saved" : "Save Configuration"}
        </button>
      </div>
    </div>
  )
}
