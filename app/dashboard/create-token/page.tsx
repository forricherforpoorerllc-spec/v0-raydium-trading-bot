"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as api from "@/lib/api-client"
import {
  AlertCircle,
  CheckCircle,
  ChevronRight,
  Coins,
  Copy,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Snowflake,
  Upload,
} from "lucide-react"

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
const STEP_LABELS = ["Token Details", "Authorities", "Review & Mint", "Success"]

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

export default function CreateTokenPage() {
  const router = useRouter()
  const [step, setStep] = useState(1)

  const [name, setName] = useState("")
  const [symbol, setSymbol] = useState("")
  const [supply, setSupply] = useState("1000000000")
  const [decimals, setDecimals] = useState("9")
  const [imageUri, setImageUri] = useState("")
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState("")
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [revokeMint, setRevokeMint] = useState(false)
  const [revokeFreeze, setRevokeFreeze] = useState(false)
  const [adminKeyMode, setAdminKeyMode] = useState<"generate" | "import">("generate")
  const [adminPrivateKey, setAdminPrivateKey] = useState("")
  const [showPrivKey, setShowPrivKey] = useState(false)

  const [errors, setErrors] = useState<string[]>([])
  const [minting, setMinting] = useState(false)
  const [mintError, setMintError] = useState("")
  const [result, setResult] = useState<{ mintAddress: string; adminWallet?: string; generatedPrivateKey?: string } | null>(null)
  const [countdown, setCountdown] = useState(5)
  const [autoRedirectPaused, setAutoRedirectPaused] = useState(false)

  const validateStep1 = () => {
    const errs: string[] = []
    const parsedSupply = Number(supply)
    const parsedDecimals = Number(decimals)
    if (!name.trim()) errs.push("Token name is required")
    if (!symbol.trim()) errs.push("Symbol is required")
    if (!Number.isFinite(parsedSupply) || parsedSupply <= 0) errs.push("Supply must be greater than zero")
    if (!Number.isInteger(parsedDecimals) || parsedDecimals < 0 || parsedDecimals > 9) errs.push("Decimals must be 0-9")
    if (!imageUri.trim() && !imageFile) errs.push("Token image is required")
    setErrors(errs)
    return errs.length === 0
  }

  const validateStep2 = () => {
    const errs: string[] = []
    if (adminKeyMode === "import" && !adminPrivateKey.trim()) errs.push("Admin private key is required when importing")
    setErrors(errs)
    return errs.length === 0
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImageFile(file)
    setPreviewUrl(URL.createObjectURL(file))
    setImageUri("")
  }

  const handleMint = async () => {
    setMinting(true)
    setMintError("")
    try {
      let finalImageUri = imageUri
      if (imageFile) {
        const upJson = await api.uploadImage(imageFile)
        if (!upJson.uri) throw new Error("Image upload failed")
        finalImageUri = upJson.uri
      }

      const json = await api.launchToken({
        mode: "raydium",
        createPool: false,
        name: name.trim(),
        symbol: symbol.trim().toUpperCase(),
        description: `${name.trim()} SPL token`,
        imageUri: finalImageUri,
        totalSupply: Number(supply),
        decimals: Number(decimals),
        revokeMint,
        revokeFreeze,
        adminPrivateKey: adminKeyMode === "import" ? adminPrivateKey.trim() : undefined,
      })

      const mintAddr = json.data?.mintAddress || ""
      const wallet = json.data?.adminWallet || ""
      const generatedKey = json.data?.generatedPrivateKey

      // Guard: if we asked the server to generate a key, it MUST come back
      if (adminKeyMode === "generate" && !generatedKey) {
        throw new Error("Server did not return a generated private key. Please retry.")
      }

      const effectiveKey = adminKeyMode === "import" ? adminPrivateKey.trim() : generatedKey || ""

      setResult({
        mintAddress: mintAddr,
        adminWallet: wallet,
        generatedPrivateKey: generatedKey,
      })

      // Store pipeline context so create-pool can auto-fill admin key.
      // Written here AND re-written on every step-4 render (see useEffect below)
      // so that a page refresh never loses the handoff.
      if (effectiveKey && mintAddr) {
        try {
          sessionStorage.setItem("pipeline", JSON.stringify({
            adminPrivateKey: effectiveKey,
            mintAddress: mintAddr,
            adminWallet: wallet,
          }))
        } catch { /* sessionStorage may not be available */ }
      }

      setStep(4)
    } catch (e: any) {
      setMintError(e.message || "Mint failed")
    } finally {
      setMinting(false)
    }
  }

  const copyMint = () => {
    if (result?.mintAddress) navigator.clipboard.writeText(result.mintAddress).catch(() => {})
  }

  // Re-persist pipeline on every step-4 render so a hard refresh doesn't lose it
  useEffect(() => {
    if (step !== 4 || !result?.mintAddress) return
    const effectiveKey = result.generatedPrivateKey || adminPrivateKey.trim()
    if (!effectiveKey) return
    try {
      sessionStorage.setItem("pipeline", JSON.stringify({
        adminPrivateKey: effectiveKey,
        mintAddress: result.mintAddress,
        adminWallet: result.adminWallet || "",
      }))
    } catch { /* ignored */ }
  }, [step, result, adminPrivateKey])

  // Auto-redirect to create-pool after mint success
  useEffect(() => {
    if (step !== 4 || !result?.mintAddress || autoRedirectPaused) return
    if (result.generatedPrivateKey) return // User must save generated key before continuing
    if (countdown <= 0) {
      router.push(`/dashboard/create-pool?token=${encodeURIComponent(result.mintAddress)}&mode=pool%2Bvolume`)
      return
    }
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [step, result, countdown, autoRedirectPaused, router])

  return (
    <div className="p-4 sm:p-6 max-w-2xl">
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <Coins className="w-4 h-4 text-primary" />
          <h1 className="text-sm font-semibold">Create Solana SPL Token for Raydium</h1>
        </div>
        <p className="text-xs text-muted-foreground">Mint a new SPL token, set authorities, then move into Raydium pool deployment.</p>
      </div>

      <StepIndicator step={step} />

      {step === 1 && (
        <div className="flex flex-col gap-5">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Token Name" required tip="Full token name, max 32 chars.">
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} className={INPUT_CLS} placeholder="My Token" />
            </Field>
            <Field label="Symbol" required tip="Ticker symbol, uppercase, max 10 chars.">
              <input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} maxLength={10} className={INPUT_CLS} placeholder="MYTKN" />
            </Field>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Supply" required tip="Total token supply minted to admin wallet.">
              <input type="number" value={supply} onChange={(e) => setSupply(e.target.value)} className={INPUT_CLS} />
            </Field>
            <Field label="Decimals" required tip="Token decimals. Standard is 9.">
              <input type="number" min={0} max={9} value={decimals} onChange={(e) => setDecimals(e.target.value)} className={INPUT_CLS} />
            </Field>
          </div>

          <Field label="Token Image" required tip="Used for token preview and downstream listing metadata.">
            <div className="flex gap-3 items-start">
              {(previewUrl || imageUri) && (
                <img src={previewUrl || imageUri} alt="Token preview" className="w-16 h-16 rounded-xl object-cover border border-border shrink-0" />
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
                <input ref={fileInputRef} type="file" accept="image/*" className="sr-only" onChange={handleFileSelect} />
                <p className="text-xs text-muted-foreground">or paste a URL</p>
                <input value={imageUri} onChange={(e) => { setImageUri(e.target.value); setImageFile(null); setPreviewUrl("") }} className={INPUT_CLS} placeholder="https://..." />
              </div>
            </div>
          </Field>

          {errors.length > 0 && (
            <div className="flex flex-col gap-1 p-3 rounded-md bg-destructive/10 border border-destructive/20">
              {errors.map((e, i) => (
                <p key={i} className="flex items-center gap-1.5 text-xs text-destructive"><AlertCircle className="w-3 h-3 shrink-0" />{e}</p>
              ))}
            </div>
          )}

          <button onClick={() => { if (validateStep1()) setStep(2) }} className="self-end flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
            Next <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-5">
          <Field label="Mint Authority" tip="If revoked, no one can mint more tokens after creation.">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={revokeMint} onChange={(e) => setRevokeMint(e.target.checked)} className="accent-primary" />
              Revoke mint authority after mint
            </label>
          </Field>

          <Field label="Freeze Authority" tip="If revoked, no one can freeze token accounts.">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={revokeFreeze} onChange={(e) => setRevokeFreeze(e.target.checked)} className="accent-primary" />
              Revoke freeze authority after mint
            </label>
          </Field>

          <Field label="Admin Wallet" required tip="Wallet that receives minted supply and signs authority changes.">
            <div className="flex gap-2 mb-2">
              {(["generate", "import"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setAdminKeyMode(m)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${adminKeyMode === m ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                >
                  {m === "generate" ? "Generate new" : "Import existing"}
                </button>
              ))}
            </div>
            {adminKeyMode === "generate" ? (
              <p className="text-xs text-muted-foreground p-2.5 rounded-md border border-primary/15 bg-primary/5">
                A new keypair will be generated server-side. Fund it if you plan to deploy a pool immediately.
              </p>
            ) : (
              <div className="relative">
                <input
                  type={showPrivKey ? "text" : "password"}
                  value={adminPrivateKey}
                  onChange={(e) => setAdminPrivateKey(e.target.value)}
                  className={`${INPUT_CLS} pr-10`}
                  placeholder="Base58 private key"
                />
                <button type="button" onClick={() => setShowPrivKey(!showPrivKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showPrivKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}
          </Field>

          {errors.length > 0 && (
            <div className="flex flex-col gap-1 p-3 rounded-md bg-destructive/10 border border-destructive/20">
              {errors.map((e, i) => (
                <p key={i} className="flex items-center gap-1.5 text-xs text-destructive"><AlertCircle className="w-3 h-3 shrink-0" />{e}</p>
              ))}
            </div>
          )}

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
          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Mint Preview</p>
            <div className="flex items-center gap-3">
              {(previewUrl || imageUri) && <img src={previewUrl || imageUri} alt={symbol} className="w-14 h-14 rounded-xl object-cover border border-border" />}
              <div>
                <p className="font-semibold">{name} <span className="text-primary font-mono text-sm">${symbol}</span></p>
                <p className="text-xs text-muted-foreground">Supply: {Number(supply).toLocaleString()} · Decimals: {decimals}</p>
              </div>
            </div>
            <div className="text-xs text-muted-foreground flex flex-col gap-1">
              <p>{revokeMint ? "Mint authority will be revoked." : "Mint authority will remain active."}</p>
              <p>{revokeFreeze ? "Freeze authority will be revoked." : "Freeze authority will remain active."}</p>
            </div>
          </div>

          {mintError && (
            <div className="flex items-center gap-2 p-3 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />{mintError}
            </div>
          )}

          <div className="flex gap-3">
            <button onClick={() => setStep(2)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">← Back</button>
            <button
              onClick={handleMint}
              disabled={minting}
              className="flex-1 flex items-center justify-center gap-2 py-3 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:pointer-events-none"
            >
              {minting ? <><Loader2 className="w-4 h-4 animate-spin" /> Minting...</> : <><Coins className="w-4 h-4" /> Mint Token</>}
            </button>
          </div>
        </div>
      )}

      {step === 4 && result && (
        <div className="flex flex-col gap-5">
          <div className="text-center p-6 rounded-lg border border-buy/20 bg-buy/5">
            <CheckCircle className="w-10 h-10 text-buy mx-auto mb-3" />
            <p className="text-lg font-bold">Token minted successfully</p>
            <p className="text-xs text-muted-foreground mt-1">Your SPL token is live on Solana.</p>
          </div>

          <div className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Token Address</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-input rounded px-2 py-1.5 text-foreground truncate">{result.mintAddress}</code>
              <button onClick={copyMint} className="shrink-0 p-1.5 rounded border border-border hover:bg-secondary transition-colors">
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
            {result.adminWallet && (
              <p className="text-xs text-muted-foreground mt-2">Admin wallet: <span className="font-mono">{result.adminWallet}</span></p>
            )}
          </div>

          {/* Generated admin key — user must save before continuing */}
          {result.generatedPrivateKey && (
            <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-4">
              <div className="flex items-center gap-2 mb-2">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <p className="text-sm font-semibold text-amber-400">Save your admin wallet key</p>
              </div>
              <p className="text-xs text-muted-foreground mb-3">
                This wallet holds your entire token supply. Save this private key securely — it will not be shown again.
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
              <Link
                href={`/dashboard/create-pool?token=${encodeURIComponent(result.mintAddress)}&mode=pool%2Bvolume`}
                className="mt-4 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors"
              >
                I saved my key — continue to Pool + Volume <ChevronRight className="w-4 h-4" />
              </Link>
            </div>
          )}

          {/* Auto-progress (import mode only — generated key requires manual continue) */}
          {!result.generatedPrivateKey && !autoRedirectPaused && (
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 text-center">
              <div className="flex items-center justify-center gap-2 mb-2">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                <p className="text-sm font-semibold">Continuing to Pool + Volume in {countdown}s</p>
              </div>
              <div className="h-1 rounded-full bg-secondary overflow-hidden mx-auto max-w-xs">
                <div className="h-full rounded-full bg-primary transition-all duration-1000 ease-linear" style={{ width: `${((5 - countdown) / 5) * 100}%` }} />
              </div>
              <button
                onClick={() => setAutoRedirectPaused(true)}
                className="text-xs text-muted-foreground hover:text-foreground mt-2 transition-colors"
              >
                Cancel auto-redirect
              </button>
            </div>
          )}

          {/* Manual CTAs (fallback or if auto-redirect paused/generated key) */}
          {(autoRedirectPaused || result.generatedPrivateKey) && (
            <div className="grid sm:grid-cols-3 gap-3">
              {!result.generatedPrivateKey && (
                <Link href={`/dashboard/create-pool?token=${encodeURIComponent(result.mintAddress)}&mode=pool%2Bvolume`} className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors">
                  Pool + Volume <ChevronRight className="w-4 h-4" />
                </Link>
              )}
              <Link href={`/dashboard/create-pool?token=${encodeURIComponent(result.mintAddress)}&mode=pool`} className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-border text-sm hover:bg-secondary transition-colors">
                Pool Only
              </Link>
              <Link href={`/dashboard/freeze?token=${encodeURIComponent(result.mintAddress)}`} className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-border text-sm hover:bg-secondary transition-colors">
                <Snowflake className="w-4 h-4" /> Freeze Authority
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
