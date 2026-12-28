"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { HelpTooltip } from "@/lib/dashboard-help"
import {readBudgetHandoff} from "@/lib/marketing/launch-budget"
import { mintOnlyPlatformFeeSol } from "@/src/launch/launchPricing"
import * as api from "@/lib/api-client"
import {
  AlertCircle,
  CheckCircle,
  ChevronRight,
  Coins,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Snowflake,
  Upload,
  Wallet,
} from "lucide-react"

function Tip({ text, label }: { text: string; label?: string }) {
  return <HelpTooltip text={text} label={label} />
}

function Field({ label, tip, required, children }: { label: string; tip?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{label}</span>
        {required && <span className="text-xs text-destructive">*</span>}
        {tip && <Tip text={tip} label={label} />}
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
  const [tokenStandard,setTokenStandard]=useState<'spl'|'token2022'>('spl')
  const mintPlatformFeeSol=mintOnlyPlatformFeeSol(tokenStandard)
  const estimatedMintFundingSol=Number((mintPlatformFeeSol+0.05).toFixed(2))
  const [imageUri, setImageUri] = useState("")
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState("")
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [revokeMint, setRevokeMint] = useState(false)
  const [revokeFreeze, setRevokeFreeze] = useState(false)
  const [revokeMetadataUpdate,setRevokeMetadataUpdate]=useState(false)
  const [enableTransferFee,setEnableTransferFee]=useState(false)
  const [transferFeeBps,setTransferFeeBps]=useState('150')
  const [maximumTransferFee,setMaximumTransferFee]=useState('10000')
  const [adminKeyMode, setAdminKeyMode] = useState<"generate" | "import">("generate")
  const [temporaryRecoveryAccepted,setTemporaryRecoveryAccepted]=useState(false)
  const [adminPrivateKey, setAdminPrivateKey] = useState("")
  const [showPrivKey, setShowPrivKey] = useState(false)

  // Generate-mode wallet state (client-side keypair generation — mirrors new-session flow)
  const [genPubkey, setGenPubkey] = useState("")
  const [genPrivkey, setGenPrivkey] = useState("")
  const [genWalletProof, setGenWalletProof] = useState("")
  const [genKeySaved, setGenKeySaved] = useState(false)
  const [genKeyCopied, setGenKeyCopied] = useState(false)
  const [genAddrCopied, setGenAddrCopied] = useState(false)
  const [showGenKey, setShowGenKey] = useState(false)
  const [genBalance, setGenBalance] = useState<number | null>(null)
  const [genBalanceLoading, setGenBalanceLoading] = useState(false)

  const [errors, setErrors] = useState<string[]>([])
  const [minting, setMinting] = useState(false)
  const [mintError, setMintError] = useState("")
  const [mintRecoveryId,setMintRecoveryId]=useState("")
  const [mintRecoveryState,setMintRecoveryState]=useState("")
  const [mintRecoveryChecking,setMintRecoveryChecking]=useState(false)
  useEffect(()=>{
    try{
      const pending=sessionStorage.getItem('token-mint-current-request')||''
      setMintRecoveryId(pending)
      const previousStandard=sessionStorage.getItem('token-mint-current-standard')
      const params=new URLSearchParams(window.location.search)
      const requested=params.get("action")
      // A pending mint always retains its original recovery context.
      if(!pending&&(requested==="spl"||requested==="token2022")&&readBudgetHandoff(params,requested)){
        setTokenStandard(requested)
      }else if(previousStandard==='spl'||previousStandard==='token2022'){
        setTokenStandard(previousStandard)
      }
    }catch{}
  },[])
  const [result, setResult] = useState<{
    mintAddress:string;adminWallet?:string;generatedPrivateKey?:string
    note?:string;authorityErrors?:string[];tokenStandard?:'spl'|'token2022'
    mintSignature?:string;metadataUri?:string;mintRecoveryId?:string
    platformFeeStatus?:string;platformFeeSignature?:string
  }|null>(null)
  const [countdown, setCountdown] = useState(5)
  const [autoRedirectPaused, setAutoRedirectPaused] = useState(false)

  const generateWallet = async () => {
    try{
      if(!temporaryRecoveryAccepted)throw Error('Authorize generated-wallet recovery before issuance')
      const response=await api.generatePlatformWallets('admin',1,temporaryRecoveryAccepted)
      const wallet=response.data?.wallets[0]
      if(!wallet?.platformProof)throw Error('Wallet issuance proof unavailable')
      setGenPubkey(wallet.address)
      setGenPrivkey(wallet.privateKey)
      setGenWalletProof(wallet.platformProof)
      setGenKeySaved(false)
      setGenKeyCopied(false)
      setGenAddrCopied(false)
      setGenBalance(null)
    }catch(e:any){setMintError(e?.message||'Platform wallet generation failed')}
  }

  // Live balance check whenever a generate-mode wallet is available
  useEffect(() => {
    if (adminKeyMode !== "generate" || !genPrivkey) { setGenBalance(null); return }
    setGenBalanceLoading(true)
    api.walletPreflight(genPrivkey, 0)
      .then((res) => setGenBalance(res.data?.balanceSol ?? 0))
      .catch(() => setGenBalance(0))
      .finally(() => setGenBalanceLoading(false))
  }, [genPubkey, adminKeyMode])

  const validateStep1 = () => {
    const errs: string[] = []
    const parsedSupply = Number(supply)
    const parsedDecimals = Number(decimals)
    if (!name.trim()) errs.push("Token name is required")
    if (!symbol.trim()) errs.push("Symbol is required")
    if (!Number.isFinite(parsedSupply) || parsedSupply <= 0) errs.push("Supply must be greater than zero")
    if (!Number.isInteger(parsedDecimals) || parsedDecimals < 0 || parsedDecimals > 9) errs.push("Decimals must be 0-9")
    if (!imageUri.trim() && !imageFile) errs.push("Token image is required")
    if(tokenStandard==='token2022'&&enableTransferFee){
      if(!/^\d+$/.test(transferFeeBps)||Number(transferFeeBps)>10000)
        errs.push('Transfer fee must be 0–10000 basis points (100 bps = 1%)')
      if(!/^\d+$/.test(maximumTransferFee)||
         BigInt(maximumTransferFee)>18446744073709551615n)
        errs.push('Maximum transfer fee must be a valid raw token integer under u64 limit')
    }
    setErrors(errs)
    return errs.length === 0
  }

  const validateStep2 = () => {
    const errs: string[] = []
    if (adminKeyMode === "import" && !adminPrivateKey.trim()) errs.push("Admin private key is required when importing")
    if (adminKeyMode === "generate") {
      if (!temporaryRecoveryAccepted) errs.push("Authorize temporary recovery for generated wallet before minting")
      if (!genPubkey) errs.push("Click 'Generate wallet' before continuing")
      else if (!genKeySaved) errs.push("Confirm you have saved your private key before continuing")
      else if (genBalance === null || genBalanceLoading) errs.push("Confirm the admin wallet balance before minting")
      else if (genBalance < estimatedMintFundingSol) errs.push(`Admin wallet needs about ${estimatedMintFundingSol.toFixed(2)} SOL for the creation fee, rent and network reserve`)
    }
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

  const checkExistingMint = async()=>{
    if(!mintRecoveryId)return
    setMintRecoveryChecking(true)
    try{
      const response=await api.getLaunchStatus(mintRecoveryId)
      const attempt=response.data
      setMintRecoveryState(attempt.state||'unknown')
      if(attempt.state==='confirmed'&&attempt.mintAddress){
        const recoveredStandard=attempt.tokenStandard==='token2022'?'token2022':
          attempt.tokenStandard==='spl'?'spl':tokenStandard
        setTokenStandard(recoveredStandard)
        setResult({
          mintAddress:attempt.mintAddress,adminWallet:attempt.adminWallet,
          tokenStandard:recoveredStandard,
          mintSignature:attempt.mintSignature,
          mintRecoveryId:mintRecoveryId,
          metadataUri:attempt.metadataUri,
          authorityErrors:attempt.authorityErrors,
          platformFeeStatus:attempt.platformFeeStatus,
          platformFeeSignature:attempt.platformFeeSignature,
          note:attempt.note||'Recovered the originally confirmed mint without submitting a new transaction.',
        })
        setAutoRedirectPaused(true)
        setStep(4)
        if(attempt.platformFeeStatus!=='needs_review'){
          try{
            sessionStorage.removeItem('token-mint-current-request')
            sessionStorage.removeItem('token-mint-current-standard')
          }catch{}
          setMintRecoveryId('')
        }
        setMintError('')
      }else{
        setMintError('Existing mint status: '+attempt.state+
          (attempt.mintAddress?'. Mint: '+attempt.mintAddress:'')+
          (attempt.chainCheck?.reason?'. '+attempt.chainCheck.reason:'')+
          '. The original receipt remains available; do not submit a duplicate.')
      }
    }catch(error:any){
      if(String(error?.message||'').includes('not found')){
        setMintRecoveryState('not-recorded')
        setMintError('The server has no record of this mint ID yet. If you retry, the SAME request ID will be reused; never create a new ID during an uncertain attempt.')
      }else{
        setMintError(error?.message||'Unable to read original mint status')
      }
    }finally{setMintRecoveryChecking(false)}
  }

  const handleMint = async () => {
    setMinting(true)
    setMintError("")
    let stableMintId=''
    try{
      stableMintId=sessionStorage.getItem('token-mint-current-request')||crypto.randomUUID()
      sessionStorage.setItem('token-mint-current-request',stableMintId)
      sessionStorage.setItem('token-mint-current-standard',tokenStandard)
      setMintRecoveryId(stableMintId)
    }catch{
      setMintError('Cannot preserve your mint recovery ID. Enable session storage before spending SOL.')
      setMinting(false)
      return
    }
    try {
      let finalImageUri = imageUri
      if (imageFile) {
        const upJson = await api.uploadImage(imageFile)
        if (!upJson.uri) throw new Error("Image upload failed")
        finalImageUri = upJson.uri
      }

      const json = await api.launchToken({
        mode: "raydium",
        requestId: stableMintId,
        tokenStandard,
        token2022TransferFee:tokenStandard==='token2022'&&enableTransferFee
          ?{basisPoints:Number(transferFeeBps),maximumFeeBaseUnits:maximumTransferFee}
          :undefined,
        createPool: false,
        name: name.trim(),
        symbol: symbol.trim().toUpperCase(),
        description: `${name.trim()} SPL token`,
        imageUri: finalImageUri,
        totalSupply: Number(supply),
        decimals: Number(decimals),
        revokeMint,
        revokeFreeze,
        revokeMetadataUpdate:tokenStandard==='token2022' && revokeMetadataUpdate,
        // Always pass the private key — in generate mode use the client-generated key so the
        // server signs with the already-funded wallet. In import mode use what the user pasted.
        adminPrivateKey: adminKeyMode === "import" ? adminPrivateKey.trim() : genPrivkey,
        adminWalletProof: adminKeyMode === 'generate' ? genWalletProof : undefined,
        temporaryRecoveryAccepted,
      })

      const mintAddr = json.data?.mintAddress || ""
      const wallet = json.data?.adminWallet || ""
      const generatedKey = json.data?.generatedPrivateKey

      // In generate mode the key was passed from client — effectiveKey is the local genPrivkey.
      // In import mode effectiveKey is what the user pasted.
      // generatedKey from server is only present when no adminPrivateKey was sent (shouldn't
      // happen anymore, but keep as fallback).
      const effectiveKey = adminKeyMode === "import"
        ? adminPrivateKey.trim()
        : (generatedKey || genPrivkey)

      setResult({
        mintAddress: mintAddr,
        adminWallet: wallet,
        // Never show the generated key on the success screen — user already saved it in step 2.
        generatedPrivateKey: undefined,
        tokenStandard,
        note:json.data?.note,
        authorityErrors:json.data?.authorityErrors,
        mintSignature:json.data?.mintSignature,
        mintRecoveryId:stableMintId,
        metadataUri:json.data?.metadataUri,
        platformFeeStatus:json.data?.platformFeeStatus,
        platformFeeSignature:json.data?.platformFeeSignature,
      })

      // Store pipeline context so create-pool can auto-fill admin key.
      // Written here AND re-written on every step-4 render (see useEffect below)
      // so that a page refresh never loses the handoff.
      if (tokenStandard==='spl' && effectiveKey && mintAddr) {
        try {
          sessionStorage.setItem("pipeline", JSON.stringify({
            adminPrivateKey: effectiveKey,
            mintAddress: mintAddr,
            adminWallet: wallet,
            sourceLaunchRecoveryId:stableMintId,
          }))
        } catch { /* sessionStorage may not be available */ }
      }

      setStep(4)
      // Only a successful, unambiguous response releases this browser
      // reference. Server-side durable identity remains in the journal.
      if(!json.data?.authorityErrors?.length && json.data?.platformFeeStatus!=='needs_review'){
        try{
          sessionStorage.removeItem('token-mint-current-request')
          sessionStorage.removeItem('token-mint-current-standard')
        }catch{}
        setMintRecoveryId('')
      }else {
        setMintRecoveryState('needs_review')
        setAutoRedirectPaused(true)
      }
    } catch (e: any) {
      setMintError((e.message || "Mint outcome unknown")+
        ' Original mint recovery ID: '+stableMintId+
        '. Check the original attempt before creating another token.')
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
    // effectiveKey: import mode → user-pasted key; generate mode → client-generated key from step 2
    const effectiveKey = adminKeyMode === "import" ? adminPrivateKey.trim() : genPrivkey
    if (!effectiveKey) return
    try {
      sessionStorage.setItem("pipeline", JSON.stringify({
        adminPrivateKey: effectiveKey,
        mintAddress: result.mintAddress,
        adminWallet: result.adminWallet || "",
        sourceLaunchRecoveryId:result.mintRecoveryId,
      }))
    } catch { /* ignored */ }
  }, [step, result, adminKeyMode, adminPrivateKey, genPrivkey])

  // Auto-redirect to create-pool after mint success.
  // In generate mode the user saved their key in step 2 already — no extra gate needed here.
  useEffect(() => {
    if (step !== 4 || !result?.mintAddress || result.authorityErrors?.length || result.platformFeeStatus==='needs_review' || autoRedirectPaused || tokenStandard==='token2022') return
    if (countdown <= 0) {
      router.push(`/dashboard/create-pool?token=${encodeURIComponent(result.mintAddress)}&mode=pool%2Bvolume`)
      return
    }
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [step, result, countdown, autoRedirectPaused, router, tokenStandard])

  return (
    <div className="p-4 sm:p-6 max-w-2xl">
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <Coins className="w-4 h-4 text-primary" />
          <h1 className="text-sm font-semibold">Create Solana Token</h1>
        </div>
        <p className="text-xs text-muted-foreground">Create a classic SPL token or a Token-2022 mint with on-chain metadata and verified authorities.</p>
      </div>

      <StepIndicator step={step} />

      {step === 1 && (
        <div className="flex flex-col gap-5">
          <Field label="Token Program" required tip="Classic SPL and eligible Token-2022 mints can use Raydium CPMM liquidity pools. Token-2022 pool-and-initial-buy bundles require a different venue and are not yet verified.">
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={()=>setTokenStandard('spl')} aria-pressed={tokenStandard==='spl'}
                className={`rounded-md border px-3 py-2 text-sm ${tokenStandard==='spl'?'border-primary bg-primary/10':'border-border'}`}>
                Classic SPL
              </button>
              <button type="button" onClick={()=>setTokenStandard('token2022')} aria-pressed={tokenStandard==='token2022'}
                className={`rounded-md border px-3 py-2 text-sm ${tokenStandard==='token2022'?'border-primary bg-primary/10':'border-border'}`}>
                Token-2022
              </button>
            </div>
            {tokenStandard==='token2022' && (
              <p className="text-xs text-amber-500 mt-2">
                Token-2022 metadata is stored on the mint. Eligible mints can use Raydium CPMM pool creation; same-slot pool-and-buy bundles are not available on CPMM.
              </p>
            )}
          </Field>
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

          {tokenStandard==='token2022'&&(
            <Field label="Metadata Update Authority" tip="Permanently removes permission to edit Token-2022 on-mint name, symbol and URI.">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={revokeMetadataUpdate}
                  onChange={e=>setRevokeMetadataUpdate(e.target.checked)} className="accent-primary"/>
                Permanently revoke metadata update authority
              </label>
            </Field>
          )}
          {tokenStandard==='token2022'&&(
            <Field label="Transfer Fee Extension" tip="Optional Token-2022 transfer fees. Only enable when you intend to collect an explicit fee on token transfers.">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={enableTransferFee}
                  onChange={e=>setEnableTransferFee(e.target.checked)} className="accent-primary"/>
                Enable Token-2022 transfer fees (advanced)
              </label>
              {enableTransferFee&&(
                <div className="mt-2 space-y-2 border border-amber-500/30 p-3 rounded-md">
                  <p className="text-xs text-amber-500">
                    Transfer fees change how this token behaves. Some exchanges and wallets
                    may not support fee-bearing tokens. Fees are never enabled by default.
                  </p>
                  <label className="block text-xs">
                    Fee (basis points; 100 = 1%)
                    <input type="number" min={0} max={10000} step={1} value={transferFeeBps}
                      onChange={e=>setTransferFeeBps(e.target.value)}
                      className={INPUT_CLS}/>
                  </label>
                  <label className="block text-xs">
                    Maximum fee per transfer (raw token base units)
                    <input type="text" inputMode="numeric" value={maximumTransferFee}
                      onChange={e=>setMaximumTransferFee(e.target.value)}
                      className={INPUT_CLS}/>
                  </label>
                </div>
              )}
            </Field>
          )}
          <Field label="Freeze Authority" tip="If revoked, no one can freeze token accounts.">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={revokeFreeze} onChange={(e) => setRevokeFreeze(e.target.checked)} className="accent-primary" />
              Revoke freeze authority after mint
            </label>
          </Field>

          <Field label="Admin Wallet" required tip="Wallet that receives minted supply and signs authority changes. Must hold SOL to pay for minting fees.">
            <div className="flex gap-2 mb-2">
              {(["generate", "import"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setAdminKeyMode(m); setErrors([]) }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${adminKeyMode === m ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                >
                  {m === "generate" ? "Generate new" : "Import existing"}
                </button>
              ))}
            </div>

            {adminKeyMode === "generate" && (
              <div className="flex flex-col gap-3">
                {!genPubkey ? (
                  <>
                    <div className="p-3 rounded-md border border-border bg-background text-xs text-muted-foreground leading-relaxed">
                      A temporary platform wallet will be generated. You&apos;ll see the wallet address, fund it with about {estimatedMintFundingSol.toFixed(2)} SOL for the creation fee and network costs, then mint.
                    </div>
                    <label className="flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={temporaryRecoveryAccepted} onChange={e=>setTemporaryRecoveryAccepted(e.target.checked)} className="mt-0.5 accent-primary" /><span>I authorize recovery of remaining assets from platform-generated temporary wallets after their 12-hour expiry to the designated recovery custody wallet. Imported wallets are excluded; recovered funds remain mine to claim.</span></label>
                    <button type="button" onClick={generateWallet}
                      className="w-fit flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
                      <Wallet className="w-3.5 h-3.5" /> Generate Wallet
                    </button>
                  </>
                ) : (
                  <>
                    {/* Wallet address */}
                    <div className="rounded-lg border border-border bg-background p-3 flex flex-col gap-2">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Wallet Address — send about {estimatedMintFundingSol.toFixed(2)} SOL here before minting</p>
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
                            <span className={`text-xs font-mono font-bold ${genBalance >= estimatedMintFundingSol ? "text-buy" : "text-foreground"}`}>
                              {genBalance.toFixed(4)} SOL
                            </span>
                            <span className="text-xs text-muted-foreground">on mainnet</span>
                            {genBalance < estimatedMintFundingSol && (
                              <span className="text-xs text-yellow-400/80 ml-1">— unfunded · send SOL before minting</span>
                            )}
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
                    {/* Private key */}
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
                    <button type="button" onClick={generateWallet}
                      className="w-fit text-xs text-muted-foreground hover:text-foreground transition-colors">
                      Generate a different wallet
                    </button>
                  </>
                )}
              </div>
            )}

            {adminKeyMode === "import" && (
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
                <p className="text-xs text-muted-foreground">{tokenStandard==='token2022'?'Token-2022 · on-mint metadata':'Classic SPL · Metaplex metadata'}</p>
                <p className="text-xs text-muted-foreground">Supply: {Number(supply).toLocaleString()} · Decimals: {decimals}</p>
              </div>
            </div>
            <div className="text-xs text-muted-foreground flex flex-col gap-1">
              <p>{revokeMint ? "Mint authority will be revoked." : "Mint authority will remain active."}</p>
              <p>{revokeFreeze ? "Freeze authority will be revoked." : "Freeze authority will remain active."}</p>
              {tokenStandard==='token2022'&&<p>{revokeMetadataUpdate?'Metadata updates will be permanently disabled.':'Metadata updates remain enabled.'}</p>}
              {tokenStandard==='token2022'&&enableTransferFee&&(
                <p>Token transfer fee enabled: {transferFeeBps} basis points,
                   capped at {maximumTransferFee} raw units per transfer.</p>
              )}
            </div>
          </div>

          <p className="text-xs text-muted-foreground">Platform creation fee: <strong className="text-foreground">{mintPlatformFeeSol.toFixed(2)} SOL</strong> · Network fees and account rent are separate.</p>

          {mintRecoveryId && (
            <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 space-y-2 text-xs">
              <p className="font-semibold">Existing token mint recovery reference</p>
              <p className="font-mono break-all">{mintRecoveryId}</p>
              {mintRecoveryState&&<p>Status: {mintRecoveryState}</p>}
              <button type="button" onClick={checkExistingMint} disabled={mintRecoveryChecking}
                className="border border-border rounded px-3 py-2 disabled:opacity-50">
                {mintRecoveryChecking?'Checking original mint…':'Check original mint status'}
              </button>
              <p className="text-muted-foreground">
                Network errors do not prove a mint failed. An existing request must be reconciled before any new mint.
              </p>
              {mintRecoveryState==='rejected_before_submission'&&(
                <button type="button" className="underline" onClick={()=>{
                  try{
                    sessionStorage.removeItem('token-mint-current-request')
                    sessionStorage.removeItem('token-mint-current-standard')
                  }catch{}
                  setMintRecoveryId('')
                  setMintRecoveryState('')
                  setMintError('')
                }}>Start a new request after confirmed pre-submission rejection</button>
              )}
            </div>
          )}
          {mintError && (
            <div className="flex items-center gap-2 p-3 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />{mintError}
            </div>
          )}

          <div className="flex gap-3">
            <button onClick={() => setStep(2)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">← Back</button>
            <button
              onClick={handleMint}
              disabled={minting || ['reserved','prepared','possible_submission','needs_review','confirmed'].includes(mintRecoveryState)}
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
            <p className="text-lg font-bold">{result.authorityErrors?.length?
              'Token minted — authority follow-up needed':result.platformFeeStatus==='needs_review'?
              'Token minted — platform fee needs reconciliation':'Token minted successfully'}</p>
            <p className="text-xs text-muted-foreground mt-1">Your {tokenStandard==='token2022'?'Token-2022':'classic SPL'} mint is live on Solana.</p>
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
            {result.platformFeeStatus && result.platformFeeStatus!=='not-charged' && (
              <div className="mt-3 text-xs text-muted-foreground">
                <span>Platform fee: <strong>{result.platformFeeStatus}</strong></span>
                {result.platformFeeSignature && (
                  <a className="ml-2 underline text-primary"
                    target="_blank" rel="noopener noreferrer"
                    href={`https://solscan.io/tx/${result.platformFeeSignature}`}>View fee receipt</a>
                )}
              </div>
            )}
            {result.mintSignature && (
              <a className="mt-2 block text-xs text-primary underline break-all" target="_blank"
                 rel="noopener noreferrer"
                 href={`https://solscan.io/tx/${result.mintSignature}`}>View confirmed mint transaction</a>
            )}
            {result.metadataUri && (
              <p className="text-xs text-muted-foreground mt-2 break-all">
                Metadata URI: {result.metadataUri}
              </p>
            )}
          </div>

          {result.note&&(
            <div className="p-3 rounded-md border border-amber-500/30 bg-amber-500/10 text-xs">
              {result.note}
              {result.authorityErrors?.map((err,i)=><p key={i} className="mt-1">{err}</p>)}
            </div>
          )}
          {/* Auto-progress is supported only for classic SPL tokens. */}
          {tokenStandard==='spl'&&!autoRedirectPaused && (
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

          {/* Eligible Token-2022 mint owners can continue to the CPMM pool wizard. */}
          {tokenStandard==='token2022' ? (
            <div className="flex flex-wrap gap-3">
              <Link href={`/dashboard/create-pool?token=${encodeURIComponent(result.mintAddress)}&mode=pool`}
                className="flex-1 min-w-[150px] text-center rounded-lg bg-primary text-primary-foreground py-3 text-sm font-semibold">
                Create CPMM Pool
              </Link>
              <Link href={`/dashboard/freeze?token=${encodeURIComponent(result.mintAddress)}`}
                className="flex-1 text-center rounded-lg bg-primary text-primary-foreground py-3 text-sm">
                Manage Freeze Authority
              </Link>
              <Link href={`/dashboard/token2022/metadata?mint=${encodeURIComponent(result.mintAddress)}`}
                className="flex-1 text-center rounded-lg border border-border py-3 text-sm">
                Update Metadata
              </Link>
              {enableTransferFee && (
                <Link href={`/dashboard/token2022/fees?mint=${encodeURIComponent(result.mintAddress)}`}
                  className="flex-1 text-center rounded-lg border border-border py-3 text-sm">
                  Manage Transfer Fees
                </Link>
              )}
              <Link href="/dashboard" className="px-4 py-3 border border-border rounded-lg text-sm">Dashboard</Link>
            </div>
          ) : autoRedirectPaused && !result.authorityErrors?.length && (
            <div className="grid sm:grid-cols-3 gap-3">
              <Link href={`/dashboard/create-pool?token=${encodeURIComponent(result.mintAddress)}&mode=pool%2Bvolume`} className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors">
                Pool + Volume <ChevronRight className="w-4 h-4" />
              </Link>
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
