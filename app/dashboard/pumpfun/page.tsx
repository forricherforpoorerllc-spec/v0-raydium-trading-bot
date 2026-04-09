"use client"

import { useEffect, useState, useRef } from "react"
import {
  Rocket, Flame, ChevronRight, CheckCircle, AlertCircle, Loader2,
  Info, Upload, Eye, EyeOff, ExternalLink, TrendingUp, Copy, BarChart3,
} from "lucide-react"
import * as api from "@/lib/api-client"

// ── Types ──────────────────────────────────────────────────────────────────────
interface LaunchResult {
  mintAddress: string
  bundleStatus: string
  snipeCount: number
  bundleId?: string
  adminWallet?: string
  note?: string
}

// ── Tooltip ────────────────────────────────────────────────────────────────────
function Tip({ text }: { text: string }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative group inline-block">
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

// ── Step indicator ─────────────────────────────────────────────────────────────
const STEP_LABELS = ["Token Details", "Launch Config", "Review & Launch", "Success"]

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

// ── Main page ──────────────────────────────────────────────────────────────────
export default function PumpfunLaunchPage() {
  const [step, setStep] = useState(1)

  // Step 1 — Token Details
  const [name, setName] = useState("")
  const [symbol, setSymbol] = useState("")
  const [description, setDescription] = useState("")
  const [imageUri, setImageUri] = useState("")
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState("")
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [step1Errors, setStep1Errors] = useState<string[]>([])

  // Step 2 — Launch Config
  const [devBuySol, setDevBuySol] = useState("0.5")
  const [snipeCount, setSnipeCount] = useState(2)
  const [jitoTip, setJitoTip] = useState("100000")
  const [dryRun, setDryRun] = useState(false)
  const [adminKeyMode, setAdminKeyMode] = useState<"generate" | "import">("generate")
  const [adminPrivKey, setAdminPrivKey] = useState("")
  const [showPrivKey, setShowPrivKey] = useState(false)
  const [step2Errors, setStep2Errors] = useState<string[]>([])

  // Step 3 — Review & Launch
  const [launching, setLaunching] = useState(false)
  const [launchError, setLaunchError] = useState("")
  const [preflightLoading, setPreflightLoading] = useState(false)
  const [preflightError, setPreflightError] = useState("")
  const [preflightResult, setPreflightResult] = useState<{
    address: string
    balanceSol: number
    requiredSol: number
    sufficient: boolean
  } | null>(null)

  // Step 4 — Success
  const [result, setResult] = useState<LaunchResult | null>(null)
  const [bondingCurvePct, setBondingCurvePct] = useState<number | null>(null)

  const validateStep1 = () => {
    const errs: string[] = []
    if (!name.trim()) errs.push("Token name is required")
    if (!symbol.trim()) errs.push("Symbol is required")
    if (!description.trim()) errs.push("Description is required")
    if (!imageUri.trim() && !imageFile) errs.push("Token image is required for pump.fun")
    setStep1Errors(errs)
    return errs.length === 0
  }

  const validateStep2 = () => {
    const errs: string[] = []
    const buy = parseFloat(devBuySol)
    if (isNaN(buy) || buy < 0) errs.push("Dev buy SOL must be 0 or more")
    if (snipeCount < 0 || snipeCount > 3) errs.push("Snipe count must be 0–3")
    const tip = parseInt(jitoTip)
    if (isNaN(tip) || tip < 10_000) errs.push("Jito tip must be at least 10,000 lamports")
    if (adminKeyMode === "import" && !adminPrivKey.trim() && !dryRun) errs.push("Admin private key required (or use Generate)")
    setStep2Errors(errs)
    return errs.length === 0
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImageFile(file)
    setPreviewUrl(URL.createObjectURL(file))
    setImageUri("")
  }

  const handleStep1Next = () => { if (validateStep1()) setStep(2) }
  const handleStep2Next = () => { if (validateStep2()) setStep(3) }

  useEffect(() => {
    const requiredSol = Math.max(0, (parseFloat(devBuySol) || 0) + (parseInt(jitoTip) || 100_000) / 1e9 + (snipeCount * 0.1))

    if (step !== 3 || dryRun || adminKeyMode !== "import") {
      setPreflightLoading(false)
      setPreflightResult(null)
      return
    }
    if (!adminPrivKey.trim()) {
      setPreflightResult(null)
      return
    }

    let cancelled = false
    setPreflightLoading(true)
    setPreflightError("")
    api.walletPreflight(adminPrivKey.trim(), requiredSol)
      .then((res) => {
        if (!cancelled) setPreflightResult(res.data)
      })
      .catch((e: any) => {
        if (!cancelled) {
          setPreflightResult(null)
          setPreflightError(e.message || "Failed to check wallet balance")
        }
      })
      .finally(() => {
        if (!cancelled) setPreflightLoading(false)
      })

    return () => { cancelled = true }
  }, [step, dryRun, adminKeyMode, adminPrivKey, devBuySol, jitoTip, snipeCount])

  useEffect(() => {
    if (step !== 4 || dryRun || !result?.mintAddress) {
      setBondingCurvePct(null)
      return
    }

    let cancelled = false
    const refresh = async () => {
      try {
        const res = await api.lookupToken(result.mintAddress)
        const pct = (res.data as any)?.pool?.bondingCurvePct
        if (!cancelled && typeof pct === "number") {
          setBondingCurvePct(pct)
        }
      } catch {
        // no-op
      }
    }

    refresh()
    const timer = setInterval(refresh, 20000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [step, dryRun, result?.mintAddress])

  const handleLaunch = async () => {
    setLaunching(true)
    setLaunchError("")
    try {
      let finalImageUri = imageUri
      if (imageFile) {
        const upJson = await api.uploadImage(imageFile)
        finalImageUri = upJson.uri || imageUri
      }

      const res = await api.launchToken({
        mode: "pumpfun",
        adminPrivateKey: adminKeyMode === "import" ? adminPrivKey.trim() : undefined,
        name: name.trim(),
        symbol: symbol.trim().toUpperCase(),
        description: description.trim(),
        imageUri: finalImageUri,
        devBuySol: parseFloat(devBuySol) || 0,
        snipeCount,
        jitoTipLamports: parseInt(jitoTip) || 100_000,
        dryRun,
      })
      const d = res.data
      setResult({
        mintAddress: d?.mintAddress || "",
        bundleStatus: d?.bundleStatus || "confirmed",
        snipeCount: d?.snipeCount ?? snipeCount,
        bundleId: d?.bundleId,
        adminWallet: d?.adminWallet,
        note: d?.note,
      })
      setStep(4)
    } catch (e: any) {
      setLaunchError(e.message || "Unknown launch error")
    } finally {
      setLaunching(false)
    }
  }

  const copyMint = () => {
    if (result?.mintAddress) navigator.clipboard.writeText(result.mintAddress).catch(() => {})
  }

  const resetForm = () => {
    setStep(1)
    setName(""); setSymbol(""); setDescription("")
    setImageUri(""); setImageFile(null); setPreviewUrl("")
    setResult(null); setLaunchError("")
    setStep1Errors([]); setStep2Errors([])
  }

  return (
    <div className="p-4 sm:p-6 max-w-2xl">
      {/* Page header */}
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <Rocket className="w-4 h-4 text-primary" />
          <h1 className="text-sm font-semibold">pump.fun Token Launch with Jito Snipe</h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Bonding curve token with Jito-bundled snipe buys. Auto-graduates to PumpSwap at the market cap threshold.
        </p>
      </div>

      <StepIndicator step={step} />

      {/* ── Step 1: Token Details ──────────────────────────────────────────────── */}
      {step === 1 && (
        <div className="flex flex-col gap-5">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Token Name" required tip="Full token name, max 32 characters. Shown on pump.fun and DexScreener. E.g. 'Bonk Inu'.">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={32}
                className={INPUT_CLS}
                placeholder="My Token"
              />
            </Field>
            <Field label="Symbol" required tip="Ticker symbol, max 10 characters. Uppercase, no $ prefix. E.g. 'BONK'.">
              <input
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                maxLength={10}
                className={INPUT_CLS}
                placeholder="MYTKN"
              />
            </Field>
          </div>

          <Field label="Description" required tip="Appears on pump.fun and DexScreener token page. Max 500 characters.">
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              rows={3}
              className="bg-input border border-border rounded-md px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors resize-none w-full"
              placeholder="Describe what makes this token special…"
            />
            <span className="text-xs text-muted-foreground self-end">{description.length}/500</span>
          </Field>

          <Field label="Token Image" required tip="PNG, JPG, or GIF. 500×500 recommended. Automatically uploaded to pump.fun IPFS.">
            <div className="flex gap-3 items-start">
              {(previewUrl || imageUri) && (
                <img
                  src={previewUrl || imageUri}
                  alt="Token preview"
                  className="w-16 h-16 rounded-xl object-cover border border-border shrink-0"
                />
              )}
              <div className="flex flex-col gap-2 flex-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 px-3 py-2 border border-dashed border-border rounded-md text-xs text-muted-foreground hover:border-primary hover:text-primary transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {imageFile ? imageFile.name : "Upload image"}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={handleFileSelect}
                />
                <p className="text-xs text-muted-foreground">or paste a URL</p>
                <input
                  value={imageUri}
                  onChange={(e) => { setImageUri(e.target.value); setImageFile(null); setPreviewUrl("") }}
                  className={INPUT_CLS}
                  placeholder="https://…"
                />
              </div>
            </div>
          </Field>

          {step1Errors.length > 0 && (
            <div className="flex flex-col gap-1 p-3 rounded-md bg-destructive/10 border border-destructive/20">
              {step1Errors.map((e, i) => (
                <p key={i} className="flex items-center gap-1.5 text-xs text-destructive">
                  <AlertCircle className="w-3 h-3 shrink-0" />{e}
                </p>
              ))}
            </div>
          )}

          <button
            onClick={handleStep1Next}
            className="self-end flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors"
          >
            Next <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ── Step 2: Launch Config ──────────────────────────────────────────────── */}
      {step === 2 && (
        <div className="flex flex-col gap-5">
          <Field label="Dev Buy SOL" tip="SOL the dev wallet spends buying the token at launch. Bundled with the create tx via Jito. Set to 0 to skip dev buy.">
            <div className="flex items-center gap-3">
              <input
                type="number" min={0} step={0.01} value={devBuySol}
                onChange={(e) => setDevBuySol(e.target.value)}
                className="w-32 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors"
              />
              <span className="text-sm text-muted-foreground">SOL</span>
            </div>
          </Field>

          <Field label="Snipe Wallets" tip="Additional wallets that buy at launch, bundled with Jito. 0–3. More snipes = more initial holders and higher first-block volume.">
            <div className="flex gap-2">
              {[0, 1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setSnipeCount(n)}
                  className={`w-10 h-10 rounded-md text-sm font-semibold border transition-colors ${
                    snipeCount === n ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{snipeCount} snipe wallet{snipeCount !== 1 ? "s" : ""} at launch</p>
          </Field>

          <Field label="Jito Tip (Lamports)" tip="Priority fee for the Jito bundle. Higher = faster inclusion. Default 100,000 (0.0001 SOL). This is separate from the volume bot trading tip.">
            <div className="flex gap-2 flex-wrap mb-2">
              {[50_000, 100_000, 250_000, 500_000].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setJitoTip(String(n))}
                  className={`px-3 py-1.5 rounded-md text-xs border transition-colors ${
                    jitoTip === String(n) ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {n.toLocaleString()}
                </button>
              ))}
            </div>
            <input
              type="number" value={jitoTip}
              onChange={(e) => setJitoTip(e.target.value)}
              className="w-48 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors"
            />
          </Field>

          {/* Admin wallet */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Admin Wallet</span>
              <Tip text="The admin wallet pays for Jito tips and snipe buys. Must hold SOL before launch. Public key shown on the success screen." />
            </div>
            <div className="flex gap-2 mb-1.5">
              {(["generate", "import"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setAdminKeyMode(m)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                    adminKeyMode === m ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {m === "generate" ? "Generate new" : "Import existing"}
                </button>
              ))}
            </div>
            {adminKeyMode === "generate" ? (
              <div className="flex items-center gap-2 p-2.5 rounded-md bg-primary/5 border border-primary/15 text-xs text-muted-foreground">
                <CheckCircle className="w-3.5 h-3.5 text-primary shrink-0" />
                A new keypair is generated server-side. The admin public key is shown on the success screen. Fund it before launch.
              </div>
            ) : (
              <div className="relative">
                <input
                  type={showPrivKey ? "text" : "password"}
                  value={adminPrivKey}
                  onChange={(e) => setAdminPrivKey(e.target.value)}
                  className={`${INPUT_CLS} pr-10`}
                  placeholder="Base58 private key…"
                />
                <button
                  type="button"
                  onClick={() => setShowPrivKey(!showPrivKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showPrivKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}
          </div>

          {/* Dry run */}
          <label className="flex items-center gap-3 cursor-pointer">
            <button
              type="button"
              onClick={() => setDryRun(!dryRun)}
              className={`w-10 h-5 rounded-full transition-colors relative shrink-0 ${dryRun ? "bg-primary" : "bg-secondary border border-border"}`}
            >
              <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${dryRun ? "translate-x-5" : "translate-x-0.5"}`} />
            </button>
            <div>
              <p className="text-sm font-medium">Dry Run</p>
              <p className="text-xs text-muted-foreground">Simulate the launch without submitting any real transactions.</p>
            </div>
          </label>

          {step2Errors.length > 0 && (
            <div className="flex flex-col gap-1 p-3 rounded-md bg-destructive/10 border border-destructive/20">
              {step2Errors.map((e, i) => (
                <p key={i} className="flex items-center gap-1.5 text-xs text-destructive">
                  <AlertCircle className="w-3 h-3 shrink-0" />{e}
                </p>
              ))}
            </div>
          )}

          <div className="flex gap-3">
            <button onClick={() => setStep(1)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">
              ← Back
            </button>
            <button onClick={handleStep2Next} className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
              Review <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── Step 3: Review & Launch ────────────────────────────────────────────── */}
      {step === 3 && (
        <div className="flex flex-col gap-5">
          {/* Token preview card */}
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-secondary/20 flex items-center gap-2">
              <Rocket className="w-3.5 h-3.5 text-primary" />
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Token Preview</span>
            </div>
            <div className="p-4 flex items-start gap-4">
              {(previewUrl || imageUri) && (
                <img src={previewUrl || imageUri} alt={symbol} className="w-14 h-14 rounded-xl object-cover border border-border shrink-0" />
              )}
              <div className="flex-1">
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <span className="font-semibold">{name}</span>
                  <span className="font-mono text-primary text-sm">${symbol}</span>
                  <span className="text-xs px-1.5 py-0.5 rounded border text-amber-400 bg-amber-400/10 border-amber-400/20 font-medium">Bonding Curve</span>
                </div>
                <p className="text-xs text-muted-foreground">{description}</p>
              </div>
            </div>
            <div className="border-t border-border grid grid-cols-3 divide-x divide-border/40">
              <div className="px-4 py-2 text-center">
                <p className="text-xs font-mono font-semibold">{devBuySol} SOL</p>
                <p className="text-xs text-muted-foreground">Dev buy</p>
              </div>
              <div className="px-4 py-2 text-center">
                <p className="text-xs font-mono font-semibold">{snipeCount}</p>
                <p className="text-xs text-muted-foreground">Snipe wallets</p>
              </div>
              <div className="px-4 py-2 text-center">
                <p className="text-xs font-mono font-semibold">{(parseInt(jitoTip) / 1e9).toFixed(5)} SOL</p>
                <p className="text-xs text-muted-foreground">Jito tip</p>
              </div>
            </div>
          </div>

          {/* Pre-flight checklist */}
          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pre-flight</p>
            {[
              { label: "Token metadata complete", ok: !!(name && symbol && description) },
              { label: "Image provided", ok: !!(imageUri || imageFile) },
              { label: "Jito tip ≥ 10,000 lamports", ok: parseInt(jitoTip) >= 10_000 },
              { label: "Admin wallet configured", ok: adminKeyMode === "generate" || !!adminPrivKey },
              {
                label: adminKeyMode === "import"
                  ? (preflightLoading
                    ? "Checking imported admin wallet SOL balance..."
                    : preflightResult
                      ? `Admin SOL ${preflightResult.balanceSol.toFixed(4)} / required ${preflightResult.requiredSol.toFixed(4)}`
                      : preflightError
                        ? `Preflight failed: ${preflightError}`
                        : "Unable to verify wallet balance")
                  : "Generated admin wallet cannot be preflight-checked before funding",
                ok: adminKeyMode === "import" ? !!preflightResult?.sufficient : true,
                warn: adminKeyMode !== "import",
              },
              { label: dryRun ? "Dry run — no real transactions will be submitted" : "Live mode — transactions will go on-chain", ok: true, warn: dryRun },
            ].map((c, i) => (
              <div key={i} className="flex items-center gap-2 text-xs">
                {c.warn ? (
                  <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : c.ok ? (
                  <CheckCircle className="w-3.5 h-3.5 text-buy shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-destructive shrink-0" />
                )}
                <span className={c.ok ? "text-foreground" : "text-destructive"}>{c.label}</span>
              </div>
            ))}
          </div>

          {launchError && (
            <div className="flex items-center gap-2 p-3 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />{launchError}
            </div>
          )}

          <div className="flex gap-3">
            <button onClick={() => setStep(2)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">
              ← Back
            </button>
            <button
              onClick={handleLaunch}
              disabled={launching || preflightLoading || (adminKeyMode === "import" && !dryRun && !preflightResult?.sufficient)}
              className="flex-1 flex items-center justify-center gap-2 py-3 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:pointer-events-none"
            >
              {launching
                ? <><Loader2 className="w-4 h-4 animate-spin" /> Launching…</>
                : <><Rocket className="w-4 h-4" /> {dryRun ? "Simulate Launch" : "Launch on pump.fun"}</>}
            </button>
          </div>
        </div>
      )}

      {/* ── Step 4: Success ────────────────────────────────────────────────────── */}
      {step === 4 && result && (
        <div className="flex flex-col gap-5">
          {/* Success header */}
          <div className="text-center p-6 rounded-lg border border-buy/20 bg-buy/5">
            <CheckCircle className="w-10 h-10 text-buy mx-auto mb-3" />
            <p className="text-lg font-bold">{dryRun ? "Simulation complete" : "Token launched!"}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {dryRun
                ? "Dry run completed — no real transactions submitted."
                : `Bundle ${result.bundleStatus}. ${result.snipeCount} snipe${result.snipeCount !== 1 ? "s" : ""} included.`}
            </p>
          </div>

          {/* Mint address */}
          {result.mintAddress && (
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Mint Address</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs font-mono bg-input rounded px-2 py-1.5 text-foreground truncate">
                  {result.mintAddress}
                </code>
                <button onClick={copyMint} className="shrink-0 p-1.5 rounded border border-border hover:bg-secondary transition-colors">
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* DexScreener embed */}
          {result.mintAddress && !dryRun && (
            <div className="rounded-lg border border-border overflow-hidden">
              <div className="px-3 py-2 border-b border-border bg-secondary/20 flex items-center gap-2">
                <BarChart3 className="w-3.5 h-3.5 text-primary" />
                <span className="text-xs font-semibold">Live Chart</span>
                <a
                  href={`https://dexscreener.com/solana/${result.mintAddress}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-auto text-xs text-primary hover:underline flex items-center gap-1"
                >
                  Open full <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <iframe
                src={`https://dexscreener.com/solana/${result.mintAddress}?embed=1&theme=dark&trades=1`}
                className="w-full border-0"
                style={{ height: 340 }}
                title="DexScreener"
              />
            </div>
          )}

          {/* Bonding curve progress */}
          {!dryRun && (
            <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-4">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="flex items-center gap-1.5 text-amber-400 font-medium">
                  <Flame className="w-3.5 h-3.5" /> Bonding Curve Progress
                </span>
                <span className="text-muted-foreground font-mono">
                  {bondingCurvePct !== null ? `${bondingCurvePct.toFixed(2)}% filled` : "Loading..."}
                </span>
              </div>
              <div className="h-2 rounded-full bg-secondary overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-400 transition-all duration-500"
                  style={{ width: `${Math.max(0, Math.min(100, bondingCurvePct ?? 0))}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Token graduates to PumpSwap when the bonding curve is 100% filled. Push volume to accelerate graduation.
              </p>
            </div>
          )}

          {/* Backend note */}
          {result.note && (
            <div className="flex items-start gap-2 p-3 rounded-md bg-secondary/40 border border-border text-xs text-muted-foreground">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-primary" />{result.note}
            </div>
          )}

          {/* CTAs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <a
              href={`/dashboard/volume${result.mintAddress ? `?token=${result.mintAddress}` : ""}`}
              className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors"
            >
              <TrendingUp className="w-4 h-4" /> Push Volume →
            </a>
            {result.mintAddress && (
              <a
                href={`/dashboard/freeze?token=${result.mintAddress}`}
                className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-border bg-card text-sm hover:bg-secondary transition-colors"
              >
                <ShieldCheck className="w-4 h-4" /> Manage Freeze
              </a>
            )}
            {!dryRun && result.mintAddress && (
              <a
                href={`https://pump.fun/coin/${result.mintAddress}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-border bg-card text-sm hover:bg-secondary transition-colors"
              >
                <ExternalLink className="w-4 h-4" /> View on pump.fun
              </a>
            )}
          </div>

          <button onClick={resetForm} className="text-xs text-muted-foreground hover:text-foreground transition-colors self-center">
            ← Launch another token
          </button>
        </div>
      )}
    </div>
  )
}

