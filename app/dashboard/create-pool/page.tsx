"use client"

import { Suspense, useEffect, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import {
  AlertCircle,
  CheckCircle,
  ChevronRight,
  Droplets,
  ExternalLink,
  Info,
  Loader2,
} from "lucide-react"
import * as api from "@/lib/api-client"

function Tip({ text }: { text: string }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative inline-block">
      <button
        type="button"
        onMouseEnter={() => setShow(true)}
        onMouseLeave={() => setShow(false)}
        className="text-muted-foreground hover:text-foreground transition-colors"
      >
        <Info className="w-3.5 h-3.5" />
      </button>
      {show && (
        <div className="absolute left-0 bottom-full mb-1.5 w-64 p-2.5 rounded-md bg-card border border-border text-xs text-muted-foreground z-30 shadow-xl pointer-events-none">
          {text}
        </div>
      )}
    </div>
  )
}

function Field({ label, tip, required, children }: { label: string; tip?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</span>
        {required && <span className="text-xs text-destructive">*</span>}
        {tip && <Tip text={tip} />}
      </div>
      {children}
    </div>
  )
}

const INPUT_CLS = "bg-input border border-border rounded-md px-3 py-2 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors w-full"
const STEP_LABELS = ["Token", "Liquidity", "Review & Deploy", "Success"]

function StepIndicator({ step }: { step: number }) {
  return (
    <div className="flex items-center gap-0 mb-8">
      {STEP_LABELS.map((label, i) => {
        const isActive = i + 1 === step
        const isDone = i + 1 < step
        return (
          <div key={i} className="flex items-center flex-1 last:flex-none">
            <div className="flex flex-col items-center gap-1 shrink-0">
              <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold border transition-colors ${
                isDone ? "bg-primary border-primary text-primary-foreground" :
                isActive ? "bg-primary/10 border-primary text-primary" :
                "bg-card border-border text-muted-foreground"
              }`}>
                {isDone ? <CheckCircle className="w-4 h-4" /> : i + 1}
              </div>
              <span className={`text-xs hidden sm:block whitespace-nowrap ${isActive ? "text-foreground font-medium" : "text-muted-foreground"}`}>
                {label}
              </span>
            </div>
            {i < STEP_LABELS.length - 1 && (
              <div className={`flex-1 h-px mx-2 mb-3 transition-colors ${isDone ? "bg-primary" : "bg-border"}`} />
            )}
          </div>
        )
      })}
    </div>
  )
}

function CreatePoolInner() {
  const searchParams = useSearchParams()
  const prefilledToken = searchParams.get("token") || ""

  const [step, setStep] = useState(1)
  const [tokenAddress, setTokenAddress] = useState(prefilledToken)
  const [tokenLoading, setTokenLoading] = useState(false)
  const [tokenError, setTokenError] = useState("")
  const [tokenCard, setTokenCard] = useState<any | null>(null)

  const [initialLiquiditySol, setInitialLiquiditySol] = useState("5")
  const [snipeCount, setSnipeCount] = useState(0)
  const [burnLp, setBurnLp] = useState(true)
  const [liquidityTokenPct, setLiquidityTokenPct] = useState("20")
  const [adminPrivateKey, setAdminPrivateKey] = useState("")

  const [deploying, setDeploying] = useState(false)
  const [deployError, setDeployError] = useState("")
  const [result, setResult] = useState<{ mintAddress: string; poolId: string } | null>(null)

  useEffect(() => {
    if (!prefilledToken) return
    lookupToken(prefilledToken)
  }, [prefilledToken])

  const lookupToken = async (address: string) => {
    if (!address || address.length < 32) return
    setTokenLoading(true)
    setTokenError("")
    try {
      const res = await api.lookupToken(address)
      setTokenCard(res.data)
    } catch (e: any) {
      setTokenError(e.message || "Token lookup failed")
      setTokenCard(null)
    } finally {
      setTokenLoading(false)
    }
  }

  const validateStep1 = () => {
    if (!tokenAddress.trim()) {
      setTokenError("Token address is required")
      return false
    }
    return true
  }

  const validateStep2 = () => {
    if (!adminPrivateKey.trim()) {
      setDeployError("Admin private key is required")
      return false
    }
    const liq = Number(initialLiquiditySol)
    if (!Number.isFinite(liq) || liq <= 0) {
      setDeployError("SOL liquidity amount must be greater than zero")
      return false
    }
    return true
  }

  const handleDeploy = async () => {
    setDeploying(true)
    setDeployError("")
    try {
      const liq = Number(initialLiquiditySol)
      const pct = Number(liquidityTokenPct)
      const name = tokenCard?.token?.name || "Token"
      const symbol = tokenCard?.token?.symbol || "TOKEN"

      const json = await api.launchToken({
        mode: "raydium",
        createPool: true,
        existingMintAddress: tokenAddress.trim(),
        adminPrivateKey: adminPrivateKey.trim(),
        name,
        symbol,
        description: `${name} Raydium pool launch`,
        initialLiquiditySol: liq,
        liquidityTokenPct: pct,
        snipeCount,
        burnLp,
      })

      setResult({
        mintAddress: json.data?.mintAddress || tokenAddress.trim(),
        poolId: json.data?.poolId || "",
      })
      setStep(4)
    } catch (e: any) {
      setDeployError(e.message || "Pool deployment failed")
    } finally {
      setDeploying(false)
    }
  }

  const tokenForPreview = tokenCard?.token || null
  const initialPriceHint = tokenCard?.pool?.priceUsd

  return (
    <div className="p-4 sm:p-6 max-w-2xl">
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <Droplets className="w-4 h-4 text-primary" />
          <h1 className="text-sm font-semibold">Raydium CPMM Liquidity Pool Creator</h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Have a token? Paste address. Need one? <Link href="/dashboard/create-token" className="text-primary hover:underline">Create Solana Token</Link>
        </p>
      </div>

      <StepIndicator step={step} />

      {step === 1 && (
        <div className="flex flex-col gap-5">
          <Field label="Token Address" required tip="Paste a Solana mint address. Token metadata is auto-fetched when available.">
            <div className="flex gap-2">
              <input
                value={tokenAddress}
                onChange={(e) => setTokenAddress(e.target.value)}
                className={INPUT_CLS}
                placeholder="Token mint address"
              />
              <button
                type="button"
                onClick={() => lookupToken(tokenAddress.trim())}
                disabled={tokenLoading}
                className="shrink-0 px-3 py-2 rounded-md border border-border text-xs hover:bg-secondary transition-colors disabled:opacity-50"
              >
                {tokenLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Lookup"}
              </button>
            </div>
          </Field>

          {tokenError && (
            <p className="flex items-center gap-1.5 text-xs text-destructive"><AlertCircle className="w-3 h-3" />{tokenError}</p>
          )}

          <div className="rounded-lg border border-border bg-card p-4">
            {tokenForPreview ? (
              <div className="flex items-center gap-3">
                {tokenForPreview.logoUrl && <img src={tokenForPreview.logoUrl} alt={tokenForPreview.symbol} className="w-10 h-10 rounded-full border border-border" />}
                <div>
                  <p className="font-semibold">{tokenForPreview.name} <span className="text-primary font-mono text-sm">${tokenForPreview.symbol}</span></p>
                  <p className="text-xs text-muted-foreground font-mono">{tokenForPreview.address || tokenAddress}</p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Lookup optional. You can proceed with a valid mint address even if DexScreener has no pair yet.</p>
            )}
          </div>

          <button onClick={() => { if (validateStep1()) setStep(2) }} className="self-end flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
            Next <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-5">
          <Field label="SOL Liquidity" required tip="Initial SOL to seed the CPMM pool.">
            <div className="flex items-center gap-2">
              <input type="number" min={0.1} step={0.1} value={initialLiquiditySol} onChange={(e) => setInitialLiquiditySol(e.target.value)} className="w-40 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono" />
              <span className="text-sm text-muted-foreground">SOL</span>
            </div>
          </Field>

          <Field label="Snipe Wallets" tip="Reserved wallets to buy immediately after pool creation. 0-3.">
            <div className="flex gap-2">
              {[0, 1, 2, 3].map((n) => (
                <button key={n} type="button" onClick={() => setSnipeCount(n)} className={`w-10 h-10 rounded-md text-sm font-semibold border transition-colors ${snipeCount === n ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}>
                  {n}
                </button>
              ))}
            </div>
          </Field>

          <Field label="Burn LP" tip="Burn LP tokens after launch so liquidity cannot be removed from that LP position.">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={burnLp} onChange={(e) => setBurnLp(e.target.checked)} className="accent-primary" />
              Burn LP tokens after pool creation
            </label>
          </Field>

          <Field label="Liquidity Token %" tip="Percent of token supply allocated to initial pool liquidity.">
            <input type="number" min={1} max={100} value={liquidityTokenPct} onChange={(e) => setLiquidityTokenPct(e.target.value)} className="w-40 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono" />
          </Field>

          <Field label="Admin Private Key" required tip="This wallet signs pool deployment and must hold SOL + token allocation.">
            <input type="password" value={adminPrivateKey} onChange={(e) => setAdminPrivateKey(e.target.value)} className={INPUT_CLS} placeholder="Base58 private key" />
          </Field>

          <div className="flex gap-3">
            <button onClick={() => setStep(1)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">← Back</button>
            <button onClick={() => { if (validateStep2()) setStep(3) }} className="ml-auto flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
              Review <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="flex flex-col gap-5">
          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pool Parameters</p>
            <p className="text-sm">Mint: <span className="font-mono text-xs break-all">{tokenAddress}</span></p>
            <p className="text-sm">Initial SOL liquidity: <span className="font-mono">{initialLiquiditySol} SOL</span></p>
            <p className="text-sm">Token liquidity allocation: <span className="font-mono">{liquidityTokenPct}%</span></p>
            <p className="text-sm">Snipe wallets: <span className="font-mono">{snipeCount}</span></p>
            <p className="text-sm">Burn LP: <span className="font-mono">{burnLp ? "Enabled" : "Disabled"}</span></p>
            <p className="text-xs text-muted-foreground mt-1">
              Initial price preview: {initialPriceHint ? `$${Number(initialPriceHint).toFixed(6)} (market reference)` : "derived from on-chain reserves at deploy time"}
            </p>
          </div>

          {deployError && (
            <div className="flex items-center gap-2 p-3 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />{deployError}
            </div>
          )}

          <div className="flex gap-3">
            <button onClick={() => setStep(2)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">← Back</button>
            <button
              onClick={handleDeploy}
              disabled={deploying}
              className="flex-1 flex items-center justify-center gap-2 py-3 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:pointer-events-none"
            >
              {deploying ? <><Loader2 className="w-4 h-4 animate-spin" /> Deploying...</> : <><Droplets className="w-4 h-4" /> Deploy Pool</>}
            </button>
          </div>
        </div>
      )}

      {step === 4 && result && (
        <div className="flex flex-col gap-5">
          <div className="text-center p-6 rounded-lg border border-buy/20 bg-buy/5">
            <CheckCircle className="w-10 h-10 text-buy mx-auto mb-3" />
            <p className="text-lg font-bold">Pool deployed</p>
            <p className="text-xs text-muted-foreground mt-1">Your Raydium CPMM pool is now available.</p>
          </div>

          <div className="rounded-lg border border-border overflow-hidden">
            <div className="px-3 py-2 border-b border-border bg-secondary/20 flex items-center gap-2">
              <span className="text-xs font-semibold">DexScreener</span>
              <a
                href={`https://dexscreener.com/solana/${result.poolId || result.mintAddress}`}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-auto text-xs text-primary hover:underline flex items-center gap-1"
              >
                Open full <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <iframe
              src={`https://dexscreener.com/solana/${result.poolId || result.mintAddress}?embed=1&theme=dark&trades=1&info=0`}
              className="w-full border-0"
              style={{ height: 340 }}
              title="DexScreener"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <Link href={`/dashboard/volume?token=${encodeURIComponent(result.mintAddress)}`} className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors">
              Start Volume Bot <ChevronRight className="w-4 h-4" />
            </Link>
            <Link href={`/dashboard/freeze?token=${encodeURIComponent(result.mintAddress)}`} className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-border text-sm hover:bg-secondary transition-colors">
              Freeze Authority
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}

export default function CreatePoolPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading...</div>}>
      <CreatePoolInner />
    </Suspense>
  )
}
