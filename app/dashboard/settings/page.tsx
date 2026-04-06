"use client"

import { useState } from "react"
import { Save, Info, Eye, EyeOff } from "lucide-react"

interface Config {
  rpcUrl: string
  slippagePercent: number
  minBuyPct: number
  maxBuyPct: number
  minSellPct: number
  maxSellPct: number
  buyDuration: number
  sellDuration: number
  loopInterval: number
  maxRetries: number
  maxLamports: number
  poolSearchMaxRetries: number
  poolSearchRetryInterval: number
  sessionDir: string
}

const DEFAULT_CONFIG: Config = {
  rpcUrl: "https://your-rpc-endpoint.solana-mainnet.quiknode.pro/",
  slippagePercent: 25,
  minBuyPct: 5,
  maxBuyPct: 15,
  minSellPct: 50,
  maxSellPct: 100,
  buyDuration: 61000,
  sellDuration: 30000,
  loopInterval: 8000,
  maxRetries: 15,
  maxLamports: 6000,
  poolSearchMaxRetries: 10,
  poolSearchRetryInterval: 2000,
  sessionDir: "./sessions",
}

function FieldGroup({ label, tooltip, children }: { label: string; tooltip?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</label>
        {tooltip && (
          <div className="group relative">
            <Info className="w-3.5 h-3.5 text-muted-foreground cursor-help" />
            <div className="absolute left-0 bottom-full mb-1 w-56 p-2 rounded-md bg-card border border-border text-xs text-muted-foreground hidden group-hover:block z-10 shadow-lg">
              {tooltip}
            </div>
          </div>
        )}
      </div>
      {children}
    </div>
  )
}

export default function SettingsPage() {
  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG)
  const [showRpc, setShowRpc] = useState(false)
  const [saved, setSaved] = useState(false)

  const update = (key: keyof Config, value: string | number) => {
    setConfig((prev) => ({ ...prev, [key]: value }))
    setSaved(false)
  }

  const handleSave = () => {
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  return (
    <div className="p-4 sm:p-6 max-w-2xl flex flex-col gap-6">
      <div>
        <h2 className="text-sm font-semibold">Bot Configuration</h2>
        <p className="text-xs text-muted-foreground">
          These settings map directly to the swapConfig.ts and session parameters used by the Raydium bot.
        </p>
      </div>

      {/* RPC Section */}
      <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">RPC Connection</h3>
        <FieldGroup label="RPC URL" tooltip="Your Solana RPC endpoint. QuickNode or Helius recommended for getProgramAccounts calls.">
          <div className="flex gap-2">
            <input
              type={showRpc ? "text" : "password"}
              value={config.rpcUrl}
              onChange={(e) => update("rpcUrl", e.target.value)}
              className="flex-1 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono placeholder-muted-foreground focus:outline-none focus:border-primary transition-colors"
              placeholder="https://your-rpc.quiknode.pro/..."
            />
            <button
              onClick={() => setShowRpc(!showRpc)}
              className="px-3 border border-border rounded-md bg-secondary text-muted-foreground hover:text-foreground transition-colors"
            >
              {showRpc ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </FieldGroup>
      </div>

      {/* Swap Configuration */}
      <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Swap Parameters</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <FieldGroup label="Slippage %" tooltip="Maximum slippage tolerance for swaps. Default 25% for low-liquidity tokens.">
            <input
              type="number"
              min={1}
              max={100}
              value={config.slippagePercent}
              onChange={(e) => update("slippagePercent", parseFloat(e.target.value))}
              className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full"
            />
          </FieldGroup>
          <FieldGroup label="Max Lamports (priority fee)" tooltip="microLamports for the compute budget. Higher = faster inclusion.">
            <input
              type="number"
              min={1000}
              max={1000000}
              value={config.maxLamports}
              onChange={(e) => update("maxLamports", parseInt(e.target.value))}
              className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full"
            />
          </FieldGroup>
        </div>
      </div>

      {/* Trading Percentages */}
      <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Buy / Sell Percentages</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <FieldGroup label="Min Buy %" tooltip="Minimum percentage of wallet SOL balance to buy with each transaction.">
            <input type="number" min={1} max={50} value={config.minBuyPct} onChange={(e) => update("minBuyPct", parseFloat(e.target.value))} className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full" />
          </FieldGroup>
          <FieldGroup label="Max Buy %" tooltip="Maximum percentage of wallet SOL balance to buy with each transaction.">
            <input type="number" min={1} max={100} value={config.maxBuyPct} onChange={(e) => update("maxBuyPct", parseFloat(e.target.value))} className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full" />
          </FieldGroup>
          <FieldGroup label="Min Sell %" tooltip="Minimum percentage of token balance to sell each cycle.">
            <input type="number" min={1} max={100} value={config.minSellPct} onChange={(e) => update("minSellPct", parseFloat(e.target.value))} className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full" />
          </FieldGroup>
          <FieldGroup label="Max Sell %" tooltip="Maximum percentage of token balance to sell each cycle. 100% = sell everything.">
            <input type="number" min={1} max={100} value={config.maxSellPct} onChange={(e) => update("maxSellPct", parseFloat(e.target.value))} className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full" />
          </FieldGroup>
        </div>
        <div className="p-3 rounded-md border border-border bg-background text-xs text-muted-foreground">
          Current: Buy <strong className="text-foreground">{config.minBuyPct}%–{config.maxBuyPct}%</strong> of SOL balance.
          Sell <strong className="text-foreground">{config.minSellPct}%–{config.maxSellPct}%</strong> of token balance.
        </div>
      </div>

      {/* Timing */}
      <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Timing (milliseconds)</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <FieldGroup label="Buy Phase Duration" tooltip="How long each buy phase lasts in ms. Default: 61,000ms (61 seconds).">
            <input type="number" min={5000} step={1000} value={config.buyDuration} onChange={(e) => update("buyDuration", parseInt(e.target.value))} className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full" />
          </FieldGroup>
          <FieldGroup label="Sell Phase Duration" tooltip="How long each sell phase lasts in ms. Default: 30,000ms (30 seconds).">
            <input type="number" min={5000} step={1000} value={config.sellDuration} onChange={(e) => update("sellDuration", parseInt(e.target.value))} className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full" />
          </FieldGroup>
          <FieldGroup label="Loop Interval" tooltip="Delay between swap executions in ms. Half of this value is used between buys.">
            <input type="number" min={1000} step={500} value={config.loopInterval} onChange={(e) => update("loopInterval", parseInt(e.target.value))} className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full" />
          </FieldGroup>
          <FieldGroup label="Max Retries" tooltip="Max number of times to retry a failed transaction before skipping.">
            <input type="number" min={1} max={50} value={config.maxRetries} onChange={(e) => update("maxRetries", parseInt(e.target.value))} className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full" />
          </FieldGroup>
        </div>
        <div className="p-3 rounded-md border border-border bg-background text-xs text-muted-foreground">
          Cycle time: <strong className="text-foreground">{((config.buyDuration + config.sellDuration) / 1000).toFixed(0)}s</strong> per lap
          ({(config.buyDuration / 1000).toFixed(0)}s buy + {(config.sellDuration / 1000).toFixed(0)}s sell).
        </div>
      </div>

      {/* Pool search */}
      <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pool Detection</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <FieldGroup label="Max Pool Search Retries" tooltip="How many times to scan Raydium for the pool before giving up.">
            <input type="number" min={1} max={30} value={config.poolSearchMaxRetries} onChange={(e) => update("poolSearchMaxRetries", parseInt(e.target.value))} className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full" />
          </FieldGroup>
          <FieldGroup label="Pool Search Retry Interval" tooltip="Milliseconds to wait between pool search retries.">
            <input type="number" min={500} max={10000} step={500} value={config.poolSearchRetryInterval} onChange={(e) => update("poolSearchRetryInterval", parseInt(e.target.value))} className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors w-full" />
          </FieldGroup>
        </div>
      </div>

      {/* Save */}
      <div className="flex items-center justify-between pt-2">
        <p className="text-xs text-muted-foreground">
          Settings are applied to new sessions. Active sessions use the config from when they were started.
        </p>
        <button
          onClick={handleSave}
          className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
            saved
              ? "bg-buy/20 text-buy border border-buy/30"
              : "bg-primary text-primary-foreground hover:bg-primary/90"
          }`}
        >
          <Save className="w-4 h-4" />
          {saved ? "Saved!" : "Save Configuration"}
        </button>
      </div>
    </div>
  )
}
