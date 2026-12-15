"use client"

import { launchPlatformFeeSol } from "@/src/launch/launchPricing"

import { useEffect, useState, useRef } from "react"
import {
  Rocket, Flame, ChevronRight, CheckCircle, AlertCircle, Loader2,
  Info, Upload, Eye, EyeOff, ExternalLink, TrendingUp, Copy, BarChart3, ShieldCheck, Zap,
  Wallet,
} from "lucide-react"
import * as api from "@/lib/api-client"
import { Keypair } from "@solana/web3.js"
import bs58 from "bs58"

// ── Types ──────────────────────────────────────────────────────────────────────
interface LaunchResult {
  mintAddress: string
  bundleStatus: string
  snipeCount: number
  bundleId?: string
  adminWallet?: string
  note?: string
  tradingSession?: { sessionId: string; status?: 'created' | 'starting' | 'recorded' }
  generatedPrivateKey?: string
  failedSnipeWallets?: Array<{ publicKey: string; privateKey: string }>
  recoveryId?: string
  platformFeeStatus?: string
  platformFeeSignature?: string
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
type LaunchMode = "launch" | "launch+volume"

const STEP_MAP: Record<LaunchMode, string[]> = {
  "launch":        ["Token Details", "Launch Config", "Review & Launch", "Success"],
  "launch+volume": ["Token Details", "Launch Config", "Volume Config", "Review & Launch", "Live"],
}

function StepIndicator({ step, mode }: { step: number; mode: LaunchMode }) {
  const labels = STEP_MAP[mode]
  return (
    <div className="flex items-center gap-0 mb-8">
      {labels.map((label, i) => {
        const num = i + 1
        const isActive = num === step
        const isDone = num < step
        return (
          <div key={i} className="flex items-center flex-1 last:flex-none">
            <div className="flex flex-col items-center gap-1 shrink-0">
              <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold border transition-colors ${
                isDone ? "bg-primary border-primary text-primary-foreground" :
                isActive ? "bg-primary/10 border-primary text-primary" :
                "bg-card border-border text-muted-foreground"
              }`}>
                {isDone ? <CheckCircle className="w-4 h-4" /> : num}
              </div>
              <span className={`text-xs hidden sm:block whitespace-nowrap ${isActive ? "text-foreground font-medium" : "text-muted-foreground"}`}>
                {label}
              </span>
            </div>
            {i < labels.length - 1 && (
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
  const [mode, setMode] = useState<LaunchMode | null>(null)
  const [step, setStep] = useState(0) // 0 = mode picker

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
  const [temporaryRecoveryAccepted,setTemporaryRecoveryAccepted]=useState(false)
  const [genWalletProof,setGenWalletProof]=useState('')
  const [adminPrivKey, setAdminPrivKey] = useState("")
  const [showPrivKey, setShowPrivKey] = useState(false)
  const [step2Errors, setStep2Errors] = useState<string[]>([])

  // Generate-mode wallet state (client-side keypair generation)
  const [genPubkey, setGenPubkey] = useState("")
  const [genPrivkey, setGenPrivkey] = useState("")
  const [genKeySaved, setGenKeySaved] = useState(false)
  const [genKeyCopied, setGenKeyCopied] = useState(false)
  const [genAddrCopied, setGenAddrCopied] = useState(false)
  const [showGenKey, setShowGenKey] = useState(false)
  const [genBalance, setGenBalance] = useState<number | null>(null)
  const [genBalanceLoading, setGenBalanceLoading] = useState(false)

  // Step 2b — Volume config (launch+volume mode only)
  const startTrading = mode === "launch+volume"
  const [tradingStrategy, setTradingStrategy] = useState<"INCREASE_HOLDERS" | "INCREASE_MAKERS_VOLUME" | "INCREASE_VOLUME_ONLY">("INCREASE_HOLDERS")
  const [tradingWalletCount, setTradingWalletCount] = useState(20)
  const [tradingSol, setTradingSol] = useState("1")

  // Step 3 — Review & Launch
  const [launching, setLaunching] = useState(false)
  const [launchError, setLaunchError] = useState("")
  const [recoveryId,setRecoveryId]=useState("")
  const [recoveryState,setRecoveryState]=useState("")
  const [checkingRecovery,setCheckingRecovery]=useState(false)
  useEffect(()=>{
    try{setRecoveryId(window.sessionStorage.getItem('pumpfun-current-launch-id')||'')}catch{}
  },[])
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
  const bundleLanded = result?.bundleStatus === 'landed'
  const [bondingCurvePct, setBondingCurvePct] = useState<number | null>(null)

  const reviewStep = mode === "launch+volume" ? 4 : 3
  const successStep = mode === "launch+volume" ? 5 : 4

  const generatePfWallet = async () => {
    if(!temporaryRecoveryAccepted){setLaunchError('Authorize generated-wallet recovery before issuance');return}
    let wallet
    try{const response=await api.generatePlatformWallets('admin',1,true);wallet=response.data?.wallets?.[0]
      if(!wallet?.platformProof)throw Error('Platform wallet issuance proof missing')}
    catch(e:any){setLaunchError(e?.message||'Wallet generation failed');return}
    setGenPubkey(wallet.address)
    setGenPrivkey(wallet.privateKey)
    setGenWalletProof(wallet.platformProof)
    setGenKeySaved(false)
    setGenKeyCopied(false)
    setGenAddrCopied(false)
    setGenBalance(null)
  }

  // Live balance whenever a generate-mode wallet is set
  useEffect(() => {
    if (adminKeyMode !== "generate" || !genPrivkey) { setGenBalance(null); return }
    setGenBalanceLoading(true)
    api.walletPreflight(genPrivkey, 0)
      .then((r) => setGenBalance(r.data?.balanceSol ?? 0))
      .catch(() => setGenBalance(0))
      .finally(() => setGenBalanceLoading(false))
  }, [genPubkey, adminKeyMode])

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
    if (adminKeyMode === "generate" && !dryRun) {
      if (!genPubkey) errs.push("Click 'Generate Wallet' before continuing")
      else if (!genKeySaved) errs.push("Confirm you have saved your private key before continuing")
    }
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
  const handleStep2Next = () => { if (validateStep2()) setStep(mode === "launch+volume" ? 3 : reviewStep) }

  useEffect(() => {
    const devBuy = parseFloat(devBuySol) || 0
    const totalVolumeSol = tradingWalletCount * (parseFloat(tradingSol) || 0)
    const launchFeeSol = launchPlatformFeeSol('pumpfun',snipeCount)
    const autoTradeRequiredSol = mode === "launch+volume"
      ? totalVolumeSol + (totalVolumeSol * 0.015) + 0.02
      : 0
    const requiredSol = Math.max(
      0,
      devBuy +
      launchFeeSol +
      ((parseInt(jitoTip) || 100_000) / 1e9) +
      (snipeCount * 0.1) +
      autoTradeRequiredSol +
      0.03,
    )
    const effectiveKey = adminKeyMode === "import" ? adminPrivKey.trim() : genPrivkey

    if (step !== reviewStep || dryRun || !effectiveKey) {
      setPreflightLoading(false)
      setPreflightResult(null)
      return
    }

    let cancelled = false
    setPreflightLoading(true)
    setPreflightError("")
    api.walletPreflight(effectiveKey, requiredSol)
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
  }, [step, reviewStep, dryRun, adminKeyMode, adminPrivKey, genPrivkey, devBuySol, jitoTip, snipeCount, mode, tradingWalletCount, tradingSol])

  useEffect(() => {
    if (step !== successStep || dryRun || !bundleLanded || !result?.mintAddress) {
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
  }, [step, dryRun, bundleLanded, result?.mintAddress])

  const checkExistingLaunch = async()=>{
    if(!recoveryId)return
    setCheckingRecovery(true)
    try{
      const response=await api.getLaunchStatus(recoveryId)
      const d=response.data
      setRecoveryState(d.state||'unknown')
      if(d.state==='confirmed' && d.mintAddress){
        setMode('launch')
        setResult({
          mintAddress:d.mintAddress,bundleStatus:'landed',snipeCount:0,
          bundleId:d.bundleId,note:d.note,
          platformFeeStatus:d.platformFeeStatus,
          platformFeeSignature:d.platformFeeSignature,
          tradingSession:d.tradingSessionId?{sessionId:d.tradingSessionId,status:'recorded'}:undefined,
        })
        setStep(4)
        setLaunchError('')
      }else{
        setLaunchError('Original launch: '+d.state+
          (d.chainCheck?.reason?'. '+d.chainCheck.reason:'')+
          '. Recovery ID: '+recoveryId+'. Do not submit another launch.')
      }
    }catch(err:any){setLaunchError(err.message||'Recovery status could not be read')}
    finally{setCheckingRecovery(false)}
  }

  const handleLaunch = async () => {
    if(!dryRun && (adminKeyMode==='generate'||snipeCount>0||startTrading) && !temporaryRecoveryAccepted){setLaunchError('Authorize temporary recovery for generated wallets before launch');return}
    setLaunching(true)
    setLaunchError("")
    let stableRequestId: string|undefined
    if(!dryRun){
      try{
        stableRequestId=window.sessionStorage.getItem('pumpfun-current-launch-id')||crypto.randomUUID()
        window.sessionStorage.setItem('pumpfun-current-launch-id',stableRequestId)
        setRecoveryId(stableRequestId)
      }catch{
        setLaunchError('Cannot safely preserve this launch identity. Enable session storage and try again.')
        setLaunching(false)
        return
      }
    }
    try {
      let finalImageUri = imageUri
      if (imageFile) {
        const upJson = await api.uploadImage(imageFile)
        finalImageUri = upJson.uri || imageUri
      }
      const totalTradingSol = tradingWalletCount * (parseFloat(tradingSol) || 0)

      const res = await api.launchToken({
        mode: "pumpfun",
        requestId:stableRequestId,
        adminWalletProof:adminKeyMode==='generate'?genWalletProof:undefined,
        temporaryRecoveryAccepted,
        // Always pass the key — generate mode uses the client-side keypair so the wallet can be pre-funded
        adminPrivateKey: adminKeyMode === "import" ? adminPrivKey.trim() : (genPrivkey || undefined),
        name: name.trim(),
        symbol: symbol.trim().toUpperCase(),
        description: description.trim(),
        imageUri: finalImageUri,
        devBuySol: parseFloat(devBuySol) || 0,
        snipeCount,
        jitoTipLamports: parseInt(jitoTip) || 100_000,
        dryRun,
        startTrading,
        tradingStrategy,
        tradingWalletCount,
        tradingSolToDistribute: totalTradingSol,
      })
      const d = res.data
      setResult({
        mintAddress: d?.mintAddress || "",
        bundleStatus: d?.bundleStatus || "unknown",
        snipeCount: d?.snipeCount ?? snipeCount,
        bundleId: d?.bundleId,
        adminWallet: d?.adminWallet,
        recoveryId: d?.recoveryId,
        note: d?.note,
        tradingSession: d?.tradingSession,
        generatedPrivateKey: d?.generatedPrivateKey,
        failedSnipeWallets: d?.failedSnipeWallets,
        platformFeeStatus:d?.platformFeeStatus,
        platformFeeSignature:d?.platformFeeSignature,
      })
      setStep(successStep)
    } catch (e: any) {
      setLaunchError((e.message || "Unknown launch error")+
        (stableRequestId ? " Recovery reference: "+stableRequestId+". Check existing status before retrying." : ""))
    } finally {
      setLaunching(false)
    }
  }

  const copyMint = () => {
    if (result?.mintAddress) navigator.clipboard.writeText(result.mintAddress).catch(() => {})
  }

  const resetForm = () => {
    setStep(0)
    setMode(null)
    setName(""); setSymbol(""); setDescription("")
    setImageUri(""); setImageFile(null); setPreviewUrl("")
    setResult(null); setLaunchError("")
    if(dryRun || bundleLanded){
      try{window.sessionStorage.removeItem('pumpfun-current-launch-id')}catch{}
      setRecoveryId('')
      setRecoveryState('')
    }
    setStep1Errors([]); setStep2Errors([])
    setTradingWalletCount(20); setTradingSol("1")
  }

  const totalVolumeSol = tradingWalletCount * (parseFloat(tradingSol) || 0)

  return (
    <div className="p-4 sm:p-6 max-w-2xl">
      {/* Page header */}
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <Rocket className="w-4 h-4 text-primary" />
          <h1 className="text-sm font-semibold">
            {mode === "launch+volume" ? "Launch Token + Volume" : mode === "launch" ? "pump.fun Token Launch" : "pump.fun Launcher"}
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          {mode === "launch+volume"
            ? "Launch on pump.fun with Jito snipe, then immediately start volume trading."
            : mode === "launch"
            ? "Bonding curve token with Jito-bundled snipe buys."
            : "Choose your flow below."}
        </p>
      </div>

      {/* Durable recovery survives reloads and uncertain network responses. */}
      {recoveryId && !dryRun && (
        <div className="mb-4 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3 text-xs">
          <p className="font-semibold">Existing launch recovery reference</p>
          <p className="font-mono break-all mt-1">{recoveryId}</p>
          {recoveryState && <p className="mt-1">Status: {recoveryState}</p>}
          <button type="button" onClick={checkExistingLaunch} disabled={checkingRecovery}
            className="mt-2 px-3 py-1.5 rounded border border-border disabled:opacity-50">
            {checkingRecovery ? 'Checking original launch…' : 'Check original launch status'}
          </button>
          <p className="mt-2 text-muted-foreground">
            A connection error does not mean the transaction failed. Do not start another launch until the original is reconciled.
          </p>
        </div>
      )}
      {/* ── Step 0: Mode Picker ──────────────────────────────────────────── */}
      {step === 0 && (
        <div className="flex flex-col gap-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide font-semibold">What do you want to do?</p>

          <button
            onClick={() => { setMode("launch+volume"); setStep(1) }}
            className="group relative text-left rounded-xl border-2 border-buy/30 bg-buy/5 hover:border-buy/60 p-5 transition-all"
          >
            <div className="absolute top-3 right-3">
              <span className="px-2 py-0.5 rounded-full bg-buy/15 text-buy text-[10px] font-bold uppercase tracking-wide">Recommended</span>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-buy/10 flex items-center justify-center shrink-0">
                <Zap className="w-5 h-5 text-buy" />
              </div>
              <div>
                <p className="font-semibold text-sm mb-1">Launch + Volume</p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Mint on pump.fun → Jito snipe → immediately start volume trading. Most users choose this.
                </p>
              </div>
            </div>
          </button>

          <button
            onClick={() => { setMode("launch"); setStep(1) }}
            className="group text-left rounded-xl border border-border hover:border-primary/40 p-5 transition-all"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-secondary flex items-center justify-center shrink-0">
                <Rocket className="w-5 h-5 text-muted-foreground" />
              </div>
              <div>
                <p className="font-semibold text-sm mb-1">Launch Token Only</p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Just launch on pump.fun with Jito snipe. Start volume later from the dashboard.
                </p>
              </div>
            </div>
          </button>
        </div>
      )}

      {step >= 1 && mode && <StepIndicator step={step} mode={mode} />}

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

          <button onClick={() => { setStep(0); setMode(null) }}
            className="self-start px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">
            ← Change mode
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

          <label className="flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={temporaryRecoveryAccepted} onChange={e=>setTemporaryRecoveryAccepted(e.target.checked)} className="mt-0.5 accent-primary" /><span>I authorize recovery of remaining assets from platform-generated temporary wallets after their 12-hour expiry to the designated recovery custody wallet. Imported wallets are excluded; recovered funds remain mine to claim.</span></label>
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
              <div className="flex flex-col gap-3">
                {!genPubkey ? (
                  <>
                    <div className="p-2.5 rounded-md bg-primary/5 border border-primary/15 text-xs text-muted-foreground leading-relaxed">
                      A temporary wallet is issued and backed up by the platform. Fund the address shown, then launch.
                    </div>
                    <button type="button" onClick={generatePfWallet}
                      className="w-fit flex items-center gap-2 px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors">
                      <Wallet className="w-3.5 h-3.5" /> Generate Wallet
                    </button>
                  </>
                ) : (
                  <>
                    <div className="rounded-lg border border-border bg-background p-3 flex flex-col gap-2">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Wallet Address — fund before launching</p>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono break-all flex-1 text-foreground">{genPubkey}</span>
                        <button type="button" onClick={() => { navigator.clipboard.writeText(genPubkey); setGenAddrCopied(true); setTimeout(() => setGenAddrCopied(false), 2000) }}
                          className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                          {genAddrCopied ? <CheckCircle className="w-4 h-4 text-buy" /> : <Copy className="w-4 h-4" />}
                        </button>
                        <a href={`https://solscan.io/account/${genPubkey}`} target="_blank" rel="noopener noreferrer"
                          className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                      <div className="flex items-center gap-2 pt-1 border-t border-border mt-1">
                        {genBalanceLoading ? (
                          <><Loader2 className="w-3 h-3 animate-spin text-muted-foreground" /><span className="text-xs text-muted-foreground">Checking balance...</span></>
                        ) : genBalance !== null ? (
                          <>
                            <span className={`text-xs font-mono font-bold ${genBalance > 0 ? "text-buy" : "text-foreground"}`}>
                              {genBalance.toFixed(4)} SOL
                            </span>
                            <span className="text-xs text-muted-foreground">on mainnet</span>
                            {genBalance === 0 && <span className="text-xs text-yellow-400/80 ml-1">— unfunded</span>}
                            <button type="button" onClick={() => {
                              setGenBalanceLoading(true)
                              api.walletPreflight(genPrivkey, 0)
                                .then((r) => setGenBalance(r.data?.balanceSol ?? 0))
                                .catch(() => setGenBalance(0))
                                .finally(() => setGenBalanceLoading(false))
                            }} className="ml-auto text-xs text-muted-foreground hover:text-primary underline">Refresh</button>
                          </>
                        ) : null}
                      </div>
                    </div>
                    <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-3 flex flex-col gap-2">
                      <p className="text-xs font-semibold text-amber-400 uppercase tracking-wide">Private Key — save before continuing</p>
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-mono break-all flex-1 ${showGenKey ? "text-foreground" : "blur-sm select-none"}`}>{genPrivkey}</span>
                        <button type="button" onClick={() => setShowGenKey(!showGenKey)} className="shrink-0 text-muted-foreground hover:text-foreground">
                          {showGenKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                        <button type="button" onClick={() => { navigator.clipboard.writeText(genPrivkey); setGenKeyCopied(true); setTimeout(() => setGenKeyCopied(false), 2000) }}
                          className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                          {genKeyCopied ? <CheckCircle className="w-4 h-4 text-buy" /> : <Copy className="w-4 h-4" />}
                        </button>
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer mt-1">
                        <input type="checkbox" checked={genKeySaved} onChange={(e) => setGenKeySaved(e.target.checked)} className="accent-primary w-4 h-4" />
                        <span className="text-xs font-medium">I have saved my private key somewhere safe</span>
                      </label>
                    </div>
                    <button type="button" onClick={generatePfWallet}
                      className="w-fit text-xs text-muted-foreground hover:text-foreground transition-colors">
                      Generate a different wallet
                    </button>
                  </>
                )}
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
            <button onClick={handleStep2Next} className="ml-auto flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
              {mode === "launch+volume" ? "Volume Config" : "Review"} <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── Step 3 (launch+volume only): Volume Config ───────────────────── */}
      {step === 3 && mode === "launch+volume" && (
        <div className="flex flex-col gap-5">
          <div className="rounded-lg border border-buy/20 bg-buy/5 p-3 flex items-start gap-2">
            <TrendingUp className="w-4 h-4 text-buy mt-0.5 shrink-0" />
            <p className="text-xs text-muted-foreground">
              After your token launches and snipe executes, these wallets will immediately start generating volume.
            </p>
          </div>

          <Field label="Strategy" tip="Holders+Makers+Volume is recommended — builds all three metrics simultaneously each lap.">
            <div className="flex flex-col gap-2">
              {([
                { id: "INCREASE_HOLDERS" as const, label: "Holders + Makers + Volume", sub: "Recommended — grows holders, makers & volume", recommended: true },
                { id: "INCREASE_MAKERS_VOLUME" as const, label: "Makers + Volume", sub: "More unique wallets on chart", recommended: false },
                { id: "INCREASE_VOLUME_ONLY" as const, label: "Volume Only", sub: "Max raw volume, fewer makers", recommended: false },
              ] as const).map((s) => (
                <button key={s.id} type="button" onClick={() => setTradingStrategy(s.id)}
                  className={`flex items-center gap-3 px-4 py-3 rounded-lg text-sm font-medium border-2 transition-all text-left ${
                    tradingStrategy === s.id
                      ? "border-buy bg-buy/10 text-buy"
                      : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-primary/30"
                  }`}>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="block font-semibold text-xs">{s.label}</span>
                      {s.recommended && <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/15 text-primary font-medium shrink-0">Recommended</span>}
                    </div>
                    <span className="block text-[10px] mt-0.5 opacity-70">{s.sub}</span>
                  </div>
                  {tradingStrategy === s.id && <div className="w-1.5 h-1.5 rounded-full bg-buy shrink-0" />}
                </button>
              ))}
            </div>
          </Field>

          <Field label="Trading Wallets" tip="Number of wallets that trade simultaneously.">
            <div className="flex flex-wrap gap-2">
              {[10, 20, 30, 50, 75, 100].map((n) => (
                <button key={n} type="button" onClick={() => setTradingWalletCount(n)}
                  className={`flex-1 min-w-[60px] h-11 rounded-lg text-sm font-semibold border-2 transition-all ${
                    tradingWalletCount === n
                      ? "border-buy bg-buy/10 text-buy"
                      : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-primary/30"
                  }`}>
                  {n}
                </button>
              ))}
            </div>
          </Field>

          <Field label="SOL per Wallet" tip="Amount of SOL distributed to each trading wallet.">
            <div className="flex items-center gap-2">
              <input type="number" min={0.01} step={0.1} value={tradingSol} onChange={(e) => setTradingSol(e.target.value)}
                className="w-32 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono" />
              <span className="text-sm text-muted-foreground">SOL</span>
            </div>
          </Field>

          <div className="rounded-lg border border-border bg-card p-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Total volume capital</span>
              <span className="font-mono font-semibold">{totalVolumeSol.toFixed(2)} SOL</span>
            </div>
            <p className="text-[10px] text-muted-foreground mt-1">
              {tradingWalletCount} wallets × {tradingSol || "0"} SOL each. Admin wallet must hold this + launch costs.
            </p>
          </div>

          <div className="flex gap-3">
            <button onClick={() => setStep(2)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">← Back</button>
            <button onClick={() => setStep(4)}
              className="ml-auto flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
              Review <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── Review Step (dynamic) ──────────────────────────────────────────── */}
      {step === reviewStep && (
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

          <div className="rounded-lg border border-border bg-card p-3 flex justify-between text-sm">
            <span>Platform service fee</span><strong className="font-mono">{launchPlatformFeeSol('pumpfun',snipeCount).toFixed(3)} SOL</strong>
          </div>
          {/* Volume summary (launch+volume only) */}
          {mode === "launch+volume" && (
            <div className="rounded-lg border border-buy/20 bg-buy/5 p-4">
              <div className="flex items-center gap-2 mb-3">
                <TrendingUp className="w-3.5 h-3.5 text-buy" />
                <span className="text-xs font-semibold uppercase tracking-wide text-buy">Volume Bot — starts automatically</span>
              </div>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div>
                  <p className="text-xs font-mono font-semibold">{tradingWalletCount}</p>
                  <p className="text-xs text-muted-foreground">Wallets</p>
                </div>
                <div>
                  <p className="text-xs font-mono font-semibold">{tradingSol} SOL</p>
                  <p className="text-xs text-muted-foreground">Per wallet</p>
                </div>
                <div>
                  <p className="text-xs font-mono font-semibold">{tradingStrategy === "INCREASE_HOLDERS" ? "Holders+Makers" : tradingStrategy === "INCREASE_MAKERS_VOLUME" ? "Makers" : "Volume"}</p>
                  <p className="text-xs text-muted-foreground">Strategy</p>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-buy/10 flex justify-between text-sm">
                <span className="text-muted-foreground">Total capital</span>
                <span className="font-mono font-semibold text-buy">{totalVolumeSol.toFixed(2)} SOL</span>
              </div>
            </div>
          )}

          {/* Pre-flight checklist */}
          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pre-flight</p>
            {[
              { label: "Token metadata complete", ok: !!(name && symbol && description) },
              { label: "Image provided", ok: !!(imageUri || imageFile) },
              { label: "Jito tip ≥ 10,000 lamports", ok: parseInt(jitoTip) >= 10_000 },
              { label: "Admin wallet configured", ok: adminKeyMode === "generate" || !!adminPrivKey },
              {
                label: preflightLoading
                  ? "Checking admin wallet SOL balance..."
                  : preflightResult
                    ? `Admin SOL ${preflightResult.balanceSol.toFixed(4)} / required ${preflightResult.requiredSol.toFixed(4)}`
                    : dryRun
                      ? "Preview does not require wallet funding"
                      : preflightError
                        ? `Preflight failed: ${preflightError}`
                        : "Unable to verify admin wallet balance",
                ok: dryRun || !!preflightResult?.sufficient,
                warn: dryRun,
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
            <button onClick={() => setStep(mode === "launch+volume" ? 3 : 2)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">
              ← Back
            </button>
            <button
              onClick={handleLaunch}
              disabled={launching || preflightLoading || (!dryRun && !preflightResult?.sufficient)}
              className="flex-1 flex items-center justify-center gap-2 py-3 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:pointer-events-none"
            >
              {launching
                ? <><Loader2 className="w-4 h-4 animate-spin" /> {mode === "launch+volume" ? "Launching + Starting Bot..." : "Launching…"}</>
                : <><Rocket className="w-4 h-4" /> {dryRun ? "Simulate Launch" : mode === "launch+volume" ? "Launch & Start Volume" : "Launch on pump.fun"}</>}
            </button>
          </div>
        </div>
      )}

      {/* ── Success Step (dynamic) ─────────────────────────────────────────── */}
      {step === successStep && result && (
        <div className="flex flex-col gap-5">
          {/* Success header */}
          <div className={`text-center p-6 rounded-lg border ${dryRun || bundleLanded ? "border-buy/20 bg-buy/5" : "border-amber-400/30 bg-amber-400/10"}`}>
            {dryRun || bundleLanded
              ? <CheckCircle className="w-10 h-10 text-buy mx-auto mb-3" />
              : <AlertCircle className="w-10 h-10 text-amber-400 mx-auto mb-3" />}
            <p className="text-lg font-bold">
              {dryRun ? "Simulation complete" : !bundleLanded ? "Launch outcome not verified" : result.tradingSession ? "Launched + Trading Session Started" : "Token launched!"}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {dryRun
                ? "Preview complete. No token, trading session, or wallet distribution was created."
                : !bundleLanded
                ? `Bundle status: ${result.bundleStatus}. The transaction may have landed; check chain receipts and wallet balances before any retry.`
                : result.tradingSession
                ? `Session created for ${tradingWalletCount} wallets. Verify activity in Manage Session.`
                : `Bundle landed. ${result.snipeCount} snipe${result.snipeCount !== 1 ? "s" : ""} requested.`}
            </p>
          </div>

          {result.note && (
            <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-4">
              <div className="flex items-center gap-2 mb-2">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <p className="text-sm font-semibold text-amber-400">Launch completed with follow-up issue</p>
              </div>
              <p className="text-xs text-muted-foreground">{result.note}</p>
            </div>
          )}

          {result.platformFeeStatus && result.platformFeeStatus!=='not-charged' && (
            <div className="rounded-lg border border-border bg-card p-3 text-xs">
              <span>Platform fee: <strong>{result.platformFeeStatus}</strong></span>
              {result.platformFeeSignature && (
                <a href={`https://solscan.io/tx/${result.platformFeeSignature}`}
                  target="_blank" rel="noopener noreferrer"
                  className="ml-2 text-primary underline">View confirmed fee transaction</a>
              )}
            </div>
          )}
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

          {/* Generated admin key — user must save */}
          {result.generatedPrivateKey && (
            <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-4">
              <div className="flex items-center gap-2 mb-2">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <p className="text-sm font-semibold text-amber-400">Save your admin wallet key</p>
              </div>
              <p className="text-xs text-muted-foreground mb-3">
                This wallet holds your token supply and controls the trading session. Save this private key securely.
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs font-mono bg-input rounded px-2 py-1.5 text-foreground break-all select-all">{result.generatedPrivateKey}</code>
                <button
                  onClick={() => navigator.clipboard.writeText(result.generatedPrivateKey!).catch(() => {})}
                  className="shrink-0 p-1.5 rounded border border-border hover:bg-secondary transition-colors"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {result.failedSnipeWallets && result.failedSnipeWallets.length > 0 && (
            <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-4">
              <div className="flex items-center gap-2 mb-2">
                <AlertCircle className="w-4 h-4 text-destructive shrink-0" />
                <p className="text-sm font-semibold text-destructive">Manual refund required for failed snipe wallets</p>
              </div>
              <p className="text-xs text-muted-foreground mb-3">
                These wallets were funded for the launch bundle but could not be swept back automatically. Save these keys and recover the SOL manually.
              </p>
              <div className="flex flex-col gap-3">
                {result.failedSnipeWallets.map((wallet) => (
                  <div key={wallet.publicKey} className="rounded-md border border-border bg-background p-3 text-xs">
                    <p className="text-muted-foreground uppercase tracking-wide mb-1">Wallet</p>
                    <p className="font-mono break-all text-foreground mb-2">{wallet.publicKey}</p>
                    <p className="text-muted-foreground uppercase tracking-wide mb-1">Private Key</p>
                    <div className="flex items-start gap-2">
                      <p className="font-mono break-all text-foreground flex-1">{wallet.privateKey}</p>
                      <button
                        onClick={() => navigator.clipboard.writeText(wallet.privateKey).catch(() => {})}
                        className="shrink-0 p-1.5 rounded border border-border hover:bg-secondary transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* DexScreener embed */}
          {result.mintAddress && !dryRun && bundleLanded && (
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
          {!dryRun && bundleLanded && (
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

          {/* Live session card */}
          {bundleLanded && result.tradingSession && (
            <div className="rounded-lg border border-buy/20 bg-buy/5 p-4">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-2 h-2 rounded-full bg-primary" />
                <span className="text-sm font-semibold text-buy">{result.tradingSession.status === 'starting' ? 'Trading Session Starting' : 'Trading Session Saved'}</span>
              </div>
              <p className="text-xs text-muted-foreground mb-3">
                {tradingWalletCount} wallets × {tradingSol} SOL each — {tradingStrategy === "INCREASE_HOLDERS" ? "Holders + Makers + Volume" : tradingStrategy === "INCREASE_MAKERS_VOLUME" ? "Makers + Volume" : "Volume Only"} strategy
              </p>
              <a
                href="/dashboard/sessions"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-buy text-white font-semibold text-sm hover:bg-buy/90 transition-colors"
              >
                <BarChart3 className="w-4 h-4" /> View Session →
              </a>
            </div>
          )}

          {/* CTAs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {bundleLanded && result.tradingSession ? (
              <a
                href={`/dashboard/sessions`}
                className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors"
              >
                <BarChart3 className="w-4 h-4" /> Manage Session →
              </a>
            ) : bundleLanded ? (
              <a
                href={`/dashboard/volume${result.mintAddress ? `?token=${result.mintAddress}` : ""}`}
                className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors"
              >
                <TrendingUp className="w-4 h-4" /> Open Trading →
              </a>
            ) : null}
            {bundleLanded && result.mintAddress && (
              <a
                href={`/dashboard/freeze?token=${result.mintAddress}`}
                className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-border bg-card text-sm hover:bg-secondary transition-colors"
              >
                <ShieldCheck className="w-4 h-4" /> Manage Freeze
              </a>
            )}
            {!dryRun && bundleLanded && result.mintAddress && (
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

          {(dryRun || bundleLanded) && (
            <button onClick={resetForm} className="text-xs text-muted-foreground hover:text-foreground transition-colors self-center">
              ← Launch another token
            </button>
          )}
        </div>
      )}
    </div>
  )
}

