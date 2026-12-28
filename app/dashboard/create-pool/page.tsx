"use client"

import {readBudgetHandoff} from "@/lib/marketing/launch-budget"
import { launchPlatformFeeSol } from "@/src/launch/launchPricing"

import { Suspense, useEffect, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import {
  AlertCircle,
  BarChart3,
  CheckCircle,
  ChevronRight,
  Droplets,
  ExternalLink,
  Info,
  Loader2,
  Snowflake,
  TrendingUp,
  Zap,
} from "lucide-react"
import { HelpTooltip } from "@/lib/dashboard-help"
import * as api from "@/lib/api-client"
import {useAmmV4LaunchRecovery} from "@/lib/use-amm-v4-launch-recovery"

/* ── Shared helpers ───────────────────────────────────────────────────────── */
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

type FlowMode = "pool" | "pool+snipe" | "pool+volume"

const STEP_MAP: Record<FlowMode, string[]> = {
  "pool":        ["Token", "Pool Config", "Review", "Done"],
  "pool+snipe":  ["Token", "Atomic Pool + Snipe", "Review", "Done"],
  "pool+volume": ["Token", "Pool Config", "Volume Config", "Review", "Live"],
}

function StepIndicator({ step, mode }: { step: number; mode: FlowMode }) {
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

/* ── Main component ───────────────────────────────────────────────────────── */
function CreatePoolInner() {
  const searchParams = useSearchParams()
  const prefilledToken = searchParams.get("token") || ""
  const prefilledMode = searchParams.get("mode") as FlowMode | null

  // Flow mode: chosen before wizard starts
  const [mode, setMode] = useState<FlowMode | null>(prefilledMode === "pool+volume" || prefilledMode === "pool" || prefilledMode === "pool+snipe" ? prefilledMode : null)
  const [step, setStep] = useState(prefilledMode ? 1 : 0) // 0 = mode picker

  // Step 1 — Token
  const [tokenAddress, setTokenAddress] = useState(prefilledToken)
  const [tokenLoading, setTokenLoading] = useState(false)
  const [tokenError, setTokenError] = useState("")
  const [tokenCard, setTokenCard] = useState<any | null>(null)
  const [poolCapabilities, setPoolCapabilities] = useState<{
    ammV4PoolAndBuysReady:boolean
    cpmmPoolOnlyReady:boolean
  } | null>(null)
  useEffect(() => {
    let live=true
    api.getLaunchCapabilities().then(res=>{
      if(live) setPoolCapabilities(res.data)
    }).catch(()=>{
      // An unavailable capability check is not proof a launch was sent or failed.
      if(live) setPoolCapabilities(null)
    })
    return ()=>{live=false}
  }, [])

  // Step 2 — Pool Config
  const [initialLiquiditySol, setInitialLiquiditySol] = useState("5")
  const [burnLp, setBurnLp] = useState(false)
  const [liquidityTokenPct, setLiquidityTokenPct] = useState("20")
  const [raydiumSnipeCount, setRaydiumSnipeCount] = useState(prefilledMode === 'pool+snipe' ? 1 : 0)
  const [raydiumSnipeSolPerWallet, setRaydiumSnipeSolPerWallet] = useState("0.1")
  const [adminPrivateKey, setAdminPrivateKey] = useState("")
  const [sourceLaunchRecoveryId,setSourceLaunchRecoveryId]=useState('')
  const [temporaryRecoveryAccepted,setTemporaryRecoveryAccepted]=useState(false)

  // Step 3 (pool+volume only) — Volume Config
  const [tradingStrategy, setTradingStrategy] = useState<"INCREASE_MAKERS_VOLUME" | "INCREASE_VOLUME_ONLY">("INCREASE_MAKERS_VOLUME")
  const [tradingWalletCount, setTradingWalletCount] = useState(20)
  const [tradingSol, setTradingSol] = useState("1")

  // Deploy
  const [deploying, setDeploying] = useState(false)
  const [deployError, setDeployError] = useState("")
  const [deployRecoveryId, setDeployRecoveryId] = useState("")
  const [checkingDeployRecovery, setCheckingDeployRecovery] = useState(false)
  useEffect(() => {
    try {
      const pending=sessionStorage.getItem("raydium-pool-current-id") || ""
      setDeployRecoveryId(pending)
      if(pending)return
      const params=new URLSearchParams(window.location.search)
      const action=prefilledMode==="pool+snipe"?"raydium-amm-v4":prefilledMode==="pool"?"raydium-cpmm":null
      const plan=action?readBudgetHandoff(params,action):undefined
      if(plan?.liquidity!==undefined)setInitialLiquiditySol(plan.liquidity)
      if(plan?.buyers!==undefined)setRaydiumSnipeCount(plan.buyers)
      if(plan?.buyerSol!==undefined)setRaydiumSnipeSolPerWallet(plan.buyerSol)
    }
    catch { /* optional browser storage */ }
  }, [])
  const [result, setResult] = useState<{
    mintAddress: string
    poolId: string
    snipeCount?: number
    bundleStatus?: string
    recoveryId?: string
    lpBurnStatus?: string
    lpBurnSignature?: string
    platformFeeStatus?: string
    platformFeeSignature?: string
    postLaunchErrors?: string[]
    snipeBundleStatus?: string
    tradingSession?: { sessionId: string; status?: 'created' | 'starting' | 'recorded' }
    note?: string
  } | null>(null)
  const [fromPipeline, setFromPipeline] = useState(false)

  // Admin wallet resolution — derives address + live balance from the private key in real time
  const [adminWalletAddress, setAdminWalletAddress] = useState("")
  const [adminWalletBalance, setAdminWalletBalance] = useState<number | null>(null)
  const [adminWalletBalanceLoading, setAdminWalletBalanceLoading] = useState(false)
  const [adminWalletBudget,setAdminWalletBudget]=useState<{requiredSol:number;details:Record<string,string>}|null>(null)
  const [adminAddrCopied, setAdminAddrCopied] = useState(false)

  useEffect(() => {
    const key = adminPrivateKey.trim()
    setAdminWalletBudget(null)
    if (key.length < 32) { setAdminWalletAddress(""); setAdminWalletBalance(null); setAdminWalletBalanceLoading(false); return }
    let cancelled=false
    setAdminWalletBalanceLoading(true)
    const timer=setTimeout(()=>{
      const isAmmV4=mode==="pool+snipe"&&Number(initialLiquiditySol)>0&&
        raydiumSnipeCount>0&&Number(raydiumSnipeSolPerWallet)>0
      api.walletPreflight(key,isAmmV4?{
        requiredSol:0,ammV4Budget:{liquiditySol:Number(initialLiquiditySol),
          buyerCount:raydiumSnipeCount,buyerSol:Number(raydiumSnipeSolPerWallet),
          separateTransferLamports:100_000}
      }:0).then(res=>{
        if(cancelled)return
        setAdminWalletAddress(res.data?.address||"")
        setAdminWalletBalance(res.data?.balanceSol??0)
        if(res.data?.ammV4Budget)setAdminWalletBudget({requiredSol:res.data.requiredSol,details:res.data.ammV4Budget})
      }).catch(()=>{if(!cancelled){setAdminWalletAddress("");setAdminWalletBalance(null)}})
        .finally(()=>{if(!cancelled)setAdminWalletBalanceLoading(false)})
    },250)
    return()=>{cancelled=true;clearTimeout(timer)}
  }, [adminPrivateKey,mode,initialLiquiditySol,raydiumSnipeCount,raydiumSnipeSolPerWallet])

  // Read pipeline context from sessionStorage (set by create-token page).
  // We defer removal until AFTER the key is confirmed in React state so that
  // a crash or refresh between read and state-set doesn't lose the key.
  const pipelineConsumed = useState(false)
  useEffect(() => {
    try {
      // A public planning link must not import a prior token-mint wallet.
      const source=new URLSearchParams(window.location.search).get("source")
      if(source==="cost-calculator"||source==="free-tool")return
      const raw = sessionStorage.getItem("pipeline")
      if (!raw) return
      const ctx = JSON.parse(raw)
      if (ctx.adminPrivateKey) {
        setAdminPrivateKey(ctx.adminPrivateKey)
        setSourceLaunchRecoveryId(typeof ctx.sourceLaunchRecoveryId==='string'?ctx.sourceLaunchRecoveryId:'')
        setFromPipeline(true)
        pipelineConsumed[1](true)
      }
    } catch { /* sessionStorage may not be available */ }
  }, [])

  // Only clear pipeline from sessionStorage once the key is safely in state
  // AND the user has progressed past the pool-config step (step >= 3).
  useEffect(() => {
    if (!pipelineConsumed[0] || !adminPrivateKey || step < 3) return
    try { sessionStorage.removeItem("pipeline") } catch { /* ignored */ }
  }, [pipelineConsumed[0], adminPrivateKey, step])

  useEffect(() => {
    if (prefilledToken) lookupToken(prefilledToken)
  }, [prefilledToken])

  const lookupToken = async (address: string) => {
    if (!address || address.length < 32) return
    setTokenLoading(true); setTokenError("")
    try {
      const res = await api.lookupToken(address)
      setTokenCard(res.data)
      return res.data
    } catch (e: any) {
      setTokenError(e.message || "We couldn't verify this token. Check its mint address and try again."); setTokenCard(null)
      return null
    } finally { setTokenLoading(false) }
  }

  const validateToken = async () => {
    const address=tokenAddress.trim()
    if (!address) { setTokenError("Enter your token mint address to continue."); return }
    if (mode==="pool+snipe" && poolCapabilities?.ammV4PoolAndBuysReady===false) {
      setTokenError("Create Pool & Snipe is temporarily unavailable. No transaction has been submitted. You can choose Create Pool Only.")
      return
    }
    if (mode!=="pool+snipe" && poolCapabilities?.cpmmPoolOnlyReady===false) {
      setTokenError("Pool creation is temporarily unavailable. No transaction has been submitted. Please try again later.")
      return
    }
    // Verify the mint's actual on-chain program before showing funding steps.
    // A market listing alone does not establish SPL/Token-2022 compatibility.
    const verified=tokenCard?.token?.address===address ? tokenCard : await lookupToken(address)
    if (!verified) return
    const standard=verified.token?.standard
    if (standard!=="spl" && standard!=="token2022") {
      setTokenError("We could not verify this mint's token program on Solana. Please try again before funding a pool.")
      return
    }
    if (standard==="token2022" && mode==="pool+snipe") {
      setTokenError("Raydium AMM v4 cannot pool Token-2022 mints. Its CPMM route supports pool creation, but CPMM cannot execute buys in the creation slot. Choose Create Pool Only for this mint.")
      return
    }
    setTokenError("")
    setStep(2)
  }
  const validatePool = () => {
    if (!adminPrivateKey.trim()) { setDeployError("Admin private key is required"); return false }
    const liq = Number(initialLiquiditySol)
    if (!Number.isFinite(liq) || liq <= 0) { setDeployError("SOL liquidity must be > 0"); return false }
    if (mode === "pool+snipe") {
      const amount=Number(raydiumSnipeSolPerWallet)
      if (!Number.isSafeInteger(raydiumSnipeCount)||raydiumSnipeCount<1||raydiumSnipeCount>3) {
        setDeployError("Choose 1–3 initial buyer wallets."); return false
      }
      if (!Number.isFinite(amount)||amount<=0) {
        setDeployError("Each initial buyer needs a positive SOL amount."); return false
      }
      if (burnLp) {
        setDeployError("LP burning is not available in the atomic AMM v4 pool-and-buy flow."); return false
      }
    }
    setDeployError(""); return true
  }

  const startTrading = mode === "pool+volume"
  const reviewStep = mode === "pool+volume" ? 4 : 3
  const successStep = mode === "pool+volume" ? 5 : 4
  const totalVolumeSol = tradingWalletCount * (parseFloat(tradingSol) || 0)
  const snipeSolPerWalletNum = parseFloat(raydiumSnipeSolPerWallet) || 0
  const activeBuyerCount = mode === "pool+snipe" ? raydiumSnipeCount : 0
  const totalSnipeSol = activeBuyerCount * snipeSolPerWalletNum
  const snipeFeeBufferSol = activeBuyerCount * 0.005
  const platformFeeSol = mode === "pool+snipe" ? launchPlatformFeeSol('raydium-amm-v4',activeBuyerCount) : launchPlatformFeeSol('raydium-cpmm')
  const estimatedRequiredSol =
    Number(initialLiquiditySol) +
    platformFeeSol +
    0.15 + 0.05 + // Raydium mainnet CPMM create fee and pool/vault rent
    0.03 +
    totalSnipeSol +
    snipeFeeBufferSol +
    (startTrading ? totalVolumeSol + (totalVolumeSol * 0.015) + 0.02 : 0)

  const liveBudget=mode==="pool+snipe"?adminWalletBudget:null
  const displayedRequiredSol=liveBudget?.requiredSol??estimatedRequiredSol

  const checkExistingPool = async () => {
    if (!deployRecoveryId) return
    setCheckingDeployRecovery(true)
    try {
      const response=await api.getLaunchStatus(deployRecoveryId)
      const attempt=response.data
      if (attempt.state==='confirmed' && attempt.poolId && attempt.mintAddress) {
        setMode((attempt.snipeCount||0)>0 ? "pool+snipe" : "pool")
        setResult({
          mintAddress:attempt.mintAddress,poolId:attempt.poolId,
          bundleStatus:"landed",recoveryId:deployRecoveryId,note:attempt.note,
          lpBurnStatus:attempt.lpBurnStatus,lpBurnSignature:attempt.lpBurnSignature,
          platformFeeStatus:attempt.platformFeeStatus,platformFeeSignature:attempt.platformFeeSignature,
          postLaunchErrors:attempt.postLaunchErrors,
          snipeBundleStatus:attempt.snipeBundleStatus,
          snipeCount:attempt.snipeCount,
          tradingSession:attempt.tradingSessionId?{sessionId:attempt.tradingSessionId,status:'recorded'}:undefined,
        })
        setStep(4)
        setDeployError("")
        try { sessionStorage.removeItem("raydium-pool-current-id") } catch {}
      } else if(attempt.state==='rejected_before_submission'&&attempt.retryBlocked===false){
        if(sessionStorage.getItem("raydium-pool-current-id")===deployRecoveryId){
          sessionStorage.removeItem("raydium-pool-current-id")
          setDeployRecoveryId("")
          setDeployError("Original request was rejected before submission. No new transaction was sent. Review the budget before trying again.")
        }
      } else if(attempt.operation==="raydium-amm-v4"){
        setMode("pool+snipe")
        setDeployError("")
      } else {
        setDeployError("Original pool attempt: "+attempt.state+
          (attempt.chainCheck?.reason?". "+attempt.chainCheck.reason:"")+
          ". Preserve this recovery reference before any further deployment.")
      }
    } catch (error:any) {
      // Automatic AMM v4 status polling survives temporary RPC outages.
      // Never turn an unavailable status read into a visible launch failure.
      if(mode==="pool+snipe")setDeployError("")
      else setDeployError(error?.message || "Could not inspect original pool creation")
    }
    finally { setCheckingDeployRecovery(false) }
  }

  // Automatically reconcile the ORIGINAL signed bundle on timeout, restart,
  // or delayed Jito finality. This hook performs GET only; it never resends.
  useAmmV4LaunchRecovery({
    recoveryId:deployRecoveryId,enabled:!!deployRecoveryId,
    onPending:()=>{
      setMode("pool+snipe")
      setDeployError("")
    },
    onConfirmed:attempt=>{
      setMode("pool+snipe")
      setResult({
        mintAddress:attempt.mintAddress!,poolId:attempt.poolId!,
        bundleStatus:"landed",recoveryId:deployRecoveryId,
        platformFeeStatus:attempt.platformFeeStatus,
        platformFeeSignature:attempt.platformFeeSignature,
        snipeCount:attempt.snipeCount,note:attempt.note,
      })
      setStep(4)
      setDeployError("")
      setDeployRecoveryId("")
      try{sessionStorage.removeItem("raydium-pool-current-id")}catch{}
    },
    onRejected:()=>{
      setDeployRecoveryId("")
      setDeployError("No pool transaction was submitted. Review the launch settings before retrying.")
      try{sessionStorage.removeItem("raydium-pool-current-id")}catch{}
    },
  })

  const handleDeploy = async () => {
    if((mode==='pool+snipe'||mode==='pool+volume')&&!temporaryRecoveryAccepted){setDeployError('Authorize temporary recovery for generated wallets before pool creation');return}
    setDeploying(true); setDeployError("")
    let stablePoolRequestId=""
    try {
      const liq = Number(initialLiquiditySol)
      const pct = Number(liquidityTokenPct)
      const name = tokenCard?.token?.name || "Token"
      const symbol = tokenCard?.token?.symbol || "TOKEN"
      const totalTradingSol = totalVolumeSol
      const requiredDeploySol = estimatedRequiredSol

      const pre = await api.walletPreflight(adminPrivateKey.trim(),mode==="pool+snipe"?{
        requiredSol:requiredDeploySol,ammV4Budget:{liquiditySol:liq,buyerCount:raydiumSnipeCount,
          buyerSol:snipeSolPerWalletNum,separateTransferLamports:100_000}
      }:requiredDeploySol)
      if (!pre.data?.sufficient) {
        setDeployError(
          `Admin wallet has ${pre.data?.balanceSol?.toFixed(4) ?? "0"} SOL — needs ${(pre.data?.requiredSol??requiredDeploySol).toFixed(4)} SOL for pool deploy${startTrading ? " + auto-trading" : ""}.`
        )
        setDeploying(false)
        return
      }

      try {
        stablePoolRequestId=sessionStorage.getItem("raydium-pool-current-id") || crypto.randomUUID()
        sessionStorage.setItem("raydium-pool-current-id",stablePoolRequestId)
        setDeployRecoveryId(stablePoolRequestId)
      } catch { throw Error("Cannot retain the pool recovery reference. Enable session storage before deployment.") }

      const json = await api.launchToken({
        mode: "raydium",
        requestId:stablePoolRequestId,
        temporaryRecoveryAccepted,
        sourceLaunchRecoveryId:sourceLaunchRecoveryId||undefined,
        createPool: true,
        existingMintAddress: tokenAddress.trim(),
        adminPrivateKey: adminPrivateKey.trim(),
        name, symbol,
        description: `${name} Raydium pool launch`,
        initialLiquiditySol: liq,
        liquidityTokenPct: pct,
        burnLp:mode==="pool+snipe"?false:burnLp,
        snipeCount:mode==="pool+snipe"?raydiumSnipeCount:0,
        snipeSolPerWallet:mode==="pool+snipe"?snipeSolPerWalletNum:0.1,
        jitoTipLamports:mode==="pool+snipe"?100_000:undefined,
        revokeMint:false,revokeFreeze:false,
        tokenStandard:tokenCard?.token?.standard==="token2022"?"token2022":"spl",
        startTrading,
        tradingStrategy: startTrading ? tradingStrategy : undefined,
        tradingWalletCount: startTrading ? tradingWalletCount : undefined,
        tradingSolToDistribute: startTrading ? totalTradingSol : undefined,
      })
      // HTTP 202 means the signed creation remains under read-only recovery;
      // never render a success screen or re-POST a second launch.
      if(mode==="pool+snipe"&&(json as {pending?:boolean}).pending===true){
        setDeployError("")
        return
      }
      setResult({
        mintAddress: json.data?.mintAddress || tokenAddress.trim(),
        poolId: json.data?.poolId || "",
        recoveryId:json.data?.recoveryId || stablePoolRequestId,
        bundleStatus:json.data?.bundleStatus,
        lpBurnStatus:json.data?.lpBurnStatus,
        lpBurnSignature:json.data?.lpBurnSignature,
        platformFeeStatus:json.data?.platformFeeStatus,
        platformFeeSignature:json.data?.platformFeeSignature,
        postLaunchErrors:json.data?.postLaunchErrors,
        snipeCount: json.data?.snipeCount,
        snipeBundleStatus: json.data?.snipeBundleStatus,
        tradingSession: json.data?.tradingSession,
        note: json.data?.note,
      })
      if(json.data?.bundleStatus==='landed') {
        try { sessionStorage.removeItem("raydium-pool-current-id") } catch {}
      }
      setStep(successStep)
    } catch (e: any) {
      const knownNoSend=mode==="pool+snipe"&&stablePoolRequestId&&
        (e?.retryBlocked===false ||
         ((e?.httpStatus===400||e?.httpStatus===422)&&!e?.recordedRecoveryId))
      if(knownNoSend){
        // Only the server can certify a no-send result. Clear the abandoned
        // browser ID so a corrected submission gets its own stable UUID.
        try{sessionStorage.removeItem("raydium-pool-current-id")}catch{}
        setDeployRecoveryId("")
        setDeployError("No pool transaction was submitted. Review the launch details and try again.")
      }else if(mode==="pool+snipe"&&stablePoolRequestId&&
         (!e?.httpStatus||e?.retryBlocked===true)){
        // Timeout or ambiguous transport: keep the ID and poll original
        // signatures without another transaction or a technical error.
        setDeployError("")
      }else setDeployError((e.message || "Pool deployment response unavailable") +
        (stablePoolRequestId ? " Original recovery reference: "+stablePoolRequestId+
          ". Check its status before another pool creation." : ""))
    } finally { setDeploying(false) }
  }
  const tokenPreview = tokenCard?.token || null
  const priceHint = tokenCard?.pool?.priceUsd

  return (
    <div className="p-4 sm:p-6 max-w-2xl">
      {deployRecoveryId && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
          <span>{mode==="pool+snipe"?"Finalizing your pool and initial buys. Confirmation updates automatically.":"Pool recovery reference:"} <code className="break-all">{deployRecoveryId}</code></span>
          <button type="button" disabled={checkingDeployRecovery} onClick={checkExistingPool}
            className="rounded border border-border px-3 py-1 hover:bg-secondary">
            {checkingDeployRecovery ? "Checking..." : "Check pool status"}
          </button>
        </div>
      )}
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <Droplets className="w-4 h-4 text-primary" />
          <h1 className="text-sm font-semibold">
{mode === "pool+volume" ? "Create Pool + Volume" : mode === "pool+snipe" ? "Create Pool & Snipe" : mode === "pool" ? "Create Liquidity Pool" : "Raydium Pool Creator"}
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          {mode === "pool+volume"
            ? "Deploy pool and immediately start volume trading — all in one flow."
            : mode === "pool+snipe"
            ? "Creates an AMM v4 pool and 1–3 initial buys in one Jito bundle. A pending or unverified bundle is never reported as a successful launch."
            : mode === "pool"
            ? "Deploy a Raydium CPMM pool for an eligible SPL or Token-2022 mint."
            : "Choose your flow below, or "}
          {!mode && <Link href="/dashboard/create-token" className="text-primary hover:underline">create a token first</Link>}
        </p>
      </div>

      {/* ── Step 0: Mode Picker ──────────────────────────────────────────── */}
      {step === 0 && (
        <div className="flex flex-col gap-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide font-semibold">What do you want to do?</p>

          <button
            onClick={() => { setMode("pool+volume"); setRaydiumSnipeCount(0); setStep(1) }}
            disabled={poolCapabilities?.cpmmPoolOnlyReady===false}
            className="group relative text-left rounded-xl border-2 border-buy/30 bg-buy/5 hover:border-buy/60 p-5 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <div className="absolute top-3 right-3">
              <span className="px-2 py-0.5 rounded-full bg-buy/15 text-buy text-[10px] font-bold uppercase tracking-wide">Recommended</span>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-buy/10 flex items-center justify-center shrink-0">
                <Zap className="w-5 h-5 text-buy" />
              </div>
              <div>
                <p className="font-semibold text-sm mb-1">Create Pool + Volume</p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Deploy liquidity pool and immediately start volume trading. One flow, fully automated. Most users choose this.
                </p>
              </div>
            </div>
          </button>

          <button
            onClick={() => { setMode("pool"); setRaydiumSnipeCount(0); setStep(1) }}
            disabled={poolCapabilities?.cpmmPoolOnlyReady===false}
            className="group text-left rounded-xl border border-border hover:border-primary/40 p-5 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-secondary flex items-center justify-center shrink-0">
                <Droplets className="w-5 h-5 text-muted-foreground" />
              </div>
              <div>
                <p className="font-semibold text-sm mb-1">Create Pool Only</p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Deploy a Raydium CPMM liquidity pool for an eligible classic SPL or Token-2022 token.
                </p>
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => { setMode("pool+snipe"); setBurnLp(false); setRaydiumSnipeCount(1); setStep(1) }}
            disabled={poolCapabilities?.ammV4PoolAndBuysReady===false}
            className="group text-left rounded-xl border border-amber-400/40 bg-amber-400/5 hover:border-amber-400/60 p-5 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <div className="flex items-start gap-3">
              <Zap className="w-5 h-5 text-amber-400 shrink-0 mt-1" />
              <div>
                <p className="font-semibold text-sm mb-1">Create Pool &amp; Snipe</p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Existing SPL token → AMM v4 pool + 1–3 initial buys, with native SOL wrapped automatically.
                  Requires all transactions to finalize together in a Jito bundle; no sequential fallback or first-fill guarantee.
                </p>
                {poolCapabilities?.ammV4PoolAndBuysReady===false && (
                  <p role="status" className="mt-2 text-xs font-medium text-amber-400">
                    Temporarily unavailable on this deployment. You can use Create Pool Only while this route is being verified.
                  </p>
                )}
              </div>
            </div>
          </button>
        </div>
      )}

      {/* Step indicator (only after mode is chosen) */}
      {step >= 1 && mode && <StepIndicator step={step} mode={mode} />}

      {/* ── Step 1: Token Address ─────────────────────────────────────────── */}
      {step === 1 && (
        <div className="flex flex-col gap-5">
          <Field label="Token Address" required tip="Paste a Solana mint address. Metadata is auto-fetched.">
            <div className="flex gap-2">
              <input value={tokenAddress} onChange={(e) => { setTokenAddress(e.target.value); setTokenCard(null); setTokenError("") }} className={INPUT_CLS} placeholder="Token mint address" />
              <button type="button" onClick={() => lookupToken(tokenAddress.trim())} disabled={tokenLoading}
                className="shrink-0 px-3 py-2 rounded-md border border-border text-xs hover:bg-secondary transition-colors disabled:opacity-50">
                {tokenLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Lookup"}
              </button>
            </div>
          </Field>

          {tokenError && <p className="flex items-center gap-1.5 text-xs text-destructive"><AlertCircle className="w-3 h-3" />{tokenError}</p>}

          <div className="rounded-lg border border-border bg-card p-4">
            {tokenPreview ? (
              <div className="flex items-center gap-3">
                {tokenPreview.logoUrl && <img src={tokenPreview.logoUrl} alt={tokenPreview.symbol} className="w-10 h-10 rounded-full border border-border" />}
                <div>
                  <p className="font-semibold">{tokenPreview.name} <span className="text-primary font-mono text-sm">${tokenPreview.symbol}</span></p>
                  <p className="text-xs text-muted-foreground font-mono">{tokenPreview.address || tokenAddress}</p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Enter a mint address and press Next. We'll check that the token is compatible before asking you to fund a pool.</p>
            )}
          </div>

          <div className="flex gap-3">
            <button onClick={() => { setStep(0); setMode(null) }} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">← Back</button>
            <button onClick={() => { void validateToken() }} disabled={tokenLoading} className="ml-auto flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50">
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── Step 2: Pool Config ───────────────────────────────────────────── */}
      {step === 2 && (
        <div className="flex flex-col gap-5">
          <Field label="SOL Liquidity" required tip="Initial SOL to seed the CPMM pool.">
            <div className="flex items-center gap-2">
              <input type="number" aria-label="SOL liquidity" min={0.1} step={0.1} value={initialLiquiditySol} onChange={(e) => setInitialLiquiditySol(e.target.value)}
                className="w-40 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono" />
              <span className="text-sm text-muted-foreground">SOL</span>
            </div>
          </Field>

          {mode !== "pool+snipe" && <Field label="Burn LP" tip="Burn LP tokens after launch so liquidity cannot be removed.">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={burnLp} onChange={(e) => setBurnLp(e.target.checked)} className="accent-primary" />
              Burn LP tokens after pool creation
            </label>
          </Field>}

          <Field label="Liquidity Token %" tip="Percent of token supply allocated to initial pool liquidity.">
            <input type="number" min={1} max={100} value={liquidityTokenPct} onChange={(e) => setLiquidityTokenPct(e.target.value)}
              className="w-40 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono" />
          </Field>

          {mode === "pool+snipe" && <Field label="Snipe Wallets" tip="Number of initial purchases to include after pool creation in ONE atomic Jito bundle.">
            <div className="flex gap-2">
              {[1, 2, 3].map((n) => (
                <button key={n} type="button" onClick={() => setRaydiumSnipeCount(n)} aria-pressed={raydiumSnipeCount===n}
                  className={`px-3.5 py-2 rounded-md text-sm font-mono font-semibold border transition-colors ${
                    raydiumSnipeCount === n ? "bg-primary/10 border-primary text-primary" : "bg-card border-border text-muted-foreground hover:text-foreground"
                  }`}>
                  {n}
                </button>
              ))}
            </div>
          </Field>}

          {mode === "pool+snipe" && raydiumSnipeCount > 0 && (
            <Field label="SOL per Snipe Wallet" tip="Each snipe wallet buys with this SOL amount; a small fee buffer is added automatically.">
              <div className="flex items-center gap-2">
                <input type="number" aria-label="SOL per initial buyer" min={0.01} step={0.1} value={raydiumSnipeSolPerWallet} onChange={(e) => setRaydiumSnipeSolPerWallet(e.target.value)}
                  className="w-40 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono" />
                <span className="text-sm text-muted-foreground">SOL each</span>
              </div>
              <p className="text-[10px] text-muted-foreground mt-1">
                Total snipe capital {totalSnipeSol.toFixed(2)} SOL + {snipeFeeBufferSol.toFixed(3)} SOL fee buffer.
              </p>
            </Field>
          )}

          {(mode==='pool+snipe'||mode==='pool+volume') && (
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={temporaryRecoveryAccepted}
                onChange={e=>setTemporaryRecoveryAccepted(e.target.checked)}
                className="mt-0.5 accent-primary" />
              <span>I authorize recovery of remaining assets from platform-generated temporary wallets after their 12-hour expiry to the designated recovery custody wallet. Imported wallets are excluded; recovered funds remain mine to claim.</span>
            </label>
          )}
          <Field label="Admin Private Key" required tip="This wallet signs pool deployment and must hold SOL + tokens.">
            <input type="password" value={adminPrivateKey} onChange={(e) => setAdminPrivateKey(e.target.value)} className={INPUT_CLS} placeholder="Base58 private key" />
            {adminPrivateKey.trim().length >= 32 && (
              <div className="rounded-lg border border-border bg-background p-3 flex flex-col gap-2 mt-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono break-all flex-1 text-foreground">{adminWalletAddress || "Resolving…"}</span>
                  {adminWalletAddress && (
                    <>
                      <button type="button" onClick={() => { navigator.clipboard.writeText(adminWalletAddress); setAdminAddrCopied(true); setTimeout(() => setAdminAddrCopied(false), 2000) }}
                        className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                        {adminAddrCopied ? <CheckCircle className="w-4 h-4 text-buy" /> : <ExternalLink className="w-3.5 h-3.5" />}
                      </button>
                      <a href={`https://solscan.io/account/${adminWalletAddress}`} target="_blank" rel="noopener noreferrer"
                        className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-2 pt-1 border-t border-border mt-1">
                  {adminWalletBalanceLoading ? (
                    <><Loader2 className="w-3 h-3 animate-spin text-muted-foreground" /><span className="text-xs text-muted-foreground">Checking balance...</span></>
                  ) : adminWalletBalance !== null ? (
                    <>
                      <span className={`text-xs font-mono font-bold ${adminWalletBalance >= displayedRequiredSol ? "text-buy" : "text-destructive"}`}>
                        {adminWalletBalance.toFixed(4)} SOL
                      </span>
                      <span className="text-xs text-muted-foreground">/ {displayedRequiredSol.toFixed(4)} SOL {liveBudget?"quoted":"estimated"}</span>
                      {adminWalletBalance < displayedRequiredSol && (
                        <span className="text-xs text-destructive ml-1">— insufficient funds</span>
                      )}
                    </>
                  ) : null}
                </div>
              </div>
            )}
          </Field>

          {fromPipeline && (
            <div className="flex items-center gap-2 p-3 rounded-md bg-primary/5 border border-primary/15 text-xs text-muted-foreground">
              <CheckCircle className="w-3.5 h-3.5 text-primary shrink-0" />
              Admin wallet carried over from token mint.
            </div>
          )}

          {deployError && (
            <div className="flex items-center gap-2 p-3 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />{deployError}
            </div>
          )}

          <div className="flex gap-3">
            <button onClick={() => setStep(1)} className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">← Back</button>
            <button onClick={() => { if (validatePool()) setStep(mode === "pool+volume" ? 3 : 3) }}
              className="ml-auto flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
              {mode === "pool+volume" ? "Volume Config" : "Review"} <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── Step 3 (pool+volume only): Volume Config ─────────────────────── */}
      {step === 3 && mode === "pool+volume" && (
        <div className="flex flex-col gap-5">
          <div className="rounded-lg border border-buy/20 bg-buy/5 p-3 flex items-start gap-2">
            <TrendingUp className="w-4 h-4 text-buy mt-0.5 shrink-0" />
            <p className="text-xs text-muted-foreground">
              After your pool deploys, these wallets will immediately start generating volume on your token.
            </p>
          </div>

          <Field label="Strategy" tip="Makers+Volume creates unique wallet signatures. Volume Only maximizes raw volume.">
            <div className="flex gap-2">
              {(["INCREASE_MAKERS_VOLUME", "INCREASE_VOLUME_ONLY"] as const).map((s) => (
                <button key={s} type="button" onClick={() => setTradingStrategy(s)}
                  className={`flex-1 px-4 py-3 rounded-lg text-sm font-medium border-2 transition-all ${
                    tradingStrategy === s
                      ? "border-buy bg-buy/10 text-buy"
                      : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-primary/30"
                  }`}>
                  <span className="block font-semibold text-xs">{s === "INCREASE_MAKERS_VOLUME" ? "Makers + Volume" : "Volume Only"}</span>
                  <span className="block text-[10px] mt-0.5 opacity-70">
                    {s === "INCREASE_MAKERS_VOLUME" ? "More unique wallets on chart" : "Max raw volume, fewer makers"}
                  </span>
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

          {/* Total preview */}
          <div className="rounded-lg border border-border bg-card p-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Total volume capital</span>
              <span className="font-mono font-semibold">{totalVolumeSol.toFixed(2)} SOL</span>
            </div>
            <p className="text-[10px] text-muted-foreground mt-1">
              {tradingWalletCount} wallets × {tradingSol || "0"} SOL each. Admin wallet must hold this + pool liquidity.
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

      {/* ── Review Step ───────────────────────────────────────────────────── */}
      {step === reviewStep && (
        <div className="flex flex-col gap-5">
          {/* Pool summary */}
          <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
              <Droplets className="w-3 h-3" /> Pool Parameters
            </p>
            <p className="text-sm">Mint: <span className="font-mono text-xs break-all">{tokenAddress}</span></p>
            <p className="text-sm">SOL liquidity: <span className="font-mono">{initialLiquiditySol} SOL</span></p>
            <p className="text-sm">Token allocation: <span className="font-mono">{liquidityTokenPct}%</span></p>
            {mode !== "pool+snipe" && <p className="text-sm">Burn LP: <span className="font-mono">{burnLp ? "Yes" : "No"}</span></p>}
            <p className="text-sm">Launch mode: <span className="font-mono">{mode === "pool+snipe" ? "Pool + initial buys (one Jito bundle required)" : "Pool only"}</span></p>
            {mode === "pool+snipe" && <p className="text-sm">Purchases: <span className="font-mono">{raydiumSnipeCount} × {snipeSolPerWalletNum.toFixed(2)} SOL (native SOL automatically wrapped)</span></p>}
            {priceHint && <p className="text-xs text-muted-foreground">Price ref: ${Number(priceHint).toFixed(6)}</p>}
          </div>

          {/* Volume summary (pool+volume only) */}
          {mode === "pool+volume" && (
            <div className="rounded-lg border border-buy/20 bg-buy/5 p-4 flex flex-col gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-buy flex items-center gap-1.5">
                <TrendingUp className="w-3 h-3" /> Volume Bot — starts automatically
              </p>
              <p className="text-sm">Strategy: <span className="font-mono">{tradingStrategy === "INCREASE_MAKERS_VOLUME" ? "Makers + Volume" : "Volume Only"}</span></p>
              <p className="text-sm">Wallets: <span className="font-mono">{tradingWalletCount}</span></p>
              <p className="text-sm">SOL per wallet: <span className="font-mono">{tradingSol} SOL</span></p>
              <p className="text-sm">Total capital: <span className="font-mono">{totalVolumeSol.toFixed(2)} SOL</span></p>
            </div>
          )}

          {/* Cost summary */}
          {liveBudget?<div className="rounded-lg border border-border bg-secondary/20 p-3">
            <p className="text-xs font-semibold text-muted-foreground mb-2">Current RPC-quoted native SOL budget</p>
            <div className="flex flex-col gap-1 text-sm">
              {([["Native liquidity top-up","liquidityTopUpLamports"],["Raydium creation fee","protocolFeeLamports"],
                ["Pool and WSOL account rent","poolAccountRentLamports"],["Owner WSOL account rent","ownerWsolRentLamports"],
                ["Reserved initial wallet funding","buyerFundingTotalLamports"],["Platform fee","platformFeeLamports"],
                ["Owner network fees","networkFeesLamports"],["Separate transfer reserve","separateTransferLamports"],
                ["Retained owner balance","retainedOwnerRentLamports"]] as const).map(([label,key])=>
                  <div key={key} className="flex justify-between gap-2"><span className="text-muted-foreground">{label==="Pool and WSOL account rent"?"Pool account rent":label}</span>
                    <span className="font-mono">{(Number(liveBudget.details[key])/1e9).toFixed(6)} SOL</span></div>)}
              <div className="flex justify-between border-t border-border pt-1 mt-1 font-semibold">
                <span>Total native SOL required</span><span className="font-mono text-primary">{liveBudget.requiredSol.toFixed(6)} SOL</span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-2">Existing WSOL offsets the native liquidity top-up. Fresh account rents and network fees are rechecked before submission.</p>
          </div>:<div className="rounded-lg border border-border bg-secondary/20 p-3">
            <p className="text-xs font-semibold text-muted-foreground mb-2">Estimated SOL Required</p>
            <div className="flex flex-col gap-1 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Pool liquidity</span>
                <span className="font-mono">{initialLiquiditySol} SOL</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{mode === "pool+snipe" ? "AMM v4 creation reserve" : "Raydium CPMM creation fee"}</span>
                <span className="font-mono">0.15 SOL</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Pool/vault rent reserve</span>
                <span className="font-mono">~0.05 SOL</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Platform fee</span>
                <span className="font-mono">{platformFeeSol.toFixed(3)} SOL</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Network / safety reserve</span>
                <span className="font-mono">~0.03 SOL</span>
              </div>
              {activeBuyerCount > 0 && (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Initial purchase capital</span>
                    <span className="font-mono">{totalSnipeSol.toFixed(2)} SOL</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Snipe fee buffer</span>
                    <span className="font-mono">~{snipeFeeBufferSol.toFixed(3)} SOL</span>
                  </div>
                </>
              )}
              {mode === "pool+volume" && (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Volume capital</span>
                    <span className="font-mono">{totalVolumeSol.toFixed(2)} SOL</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Volume fee + gas reserve</span>
                    <span className="font-mono">~{((totalVolumeSol * 0.015) + 0.02).toFixed(2)} SOL</span>
                  </div>
                </>
              )}
              <div className="flex justify-between border-t border-border pt-1 mt-1 font-semibold">
                <span>Total</span>
                <span className="font-mono text-primary">
                  ~{estimatedRequiredSol.toFixed(2)} SOL
                </span>
              </div>
            </div>
          </div>}

          {deployError && (
            <div className="flex items-center gap-2 p-3 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />{deployError}
            </div>
          )}

          <div className="flex gap-3">
            <button onClick={() => setStep(mode === "pool+volume" ? 3 : 2)}
              className="px-4 py-2 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">← Back</button>
            <button onClick={handleDeploy} disabled={deploying || (mode==="pool+snipe"&&!!deployRecoveryId)}
              className="flex-1 flex items-center justify-center gap-2 py-3 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:pointer-events-none">
              {deploying || (mode==="pool+snipe"&&!!deployRecoveryId) ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> {mode === "pool+volume" ? "Deploying + Starting Bot..." : mode==="pool+snipe"&&!!deployRecoveryId ? "Finalizing original launch..." : "Deploying..."}</>
              ) : (
                <><Zap className="w-4 h-4" /> {mode === "pool+volume" ? "Deploy Pool & Start Volume" : mode === "pool+snipe" ? "Create Pool & Buy (Jito)" : "Deploy Pool"}</>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ── Success Step ──────────────────────────────────────────────────── */}
      {step === successStep && result && (
        <div className="flex flex-col gap-5">
          <div className="text-center p-6 rounded-lg border border-buy/20 bg-buy/5">
            <CheckCircle className="w-10 h-10 text-buy mx-auto mb-3" />
            <p className="text-lg font-bold">
              {result.bundleStatus !== "landed" ? "Pool Deployment Needs Review" :
                result.tradingSession ? "Pool Live + Session Started" : "Pool Deployed"}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {result.bundleStatus !== "landed"
                ? "Pool creation has not been verified. Check the original recovery reference."
                : result.tradingSession
                  ? "The Raydium pool was confirmed and its trading session started."
                  : mode==="pool+snipe" ? "Your AMM v4 pool and initial buys were confirmed on Solana." : "Your Raydium CPMM pool is live on Solana."}
            </p>
            {typeof result.snipeCount === "number" && result.snipeCount > 0 && (
              <p className="text-xs text-muted-foreground mt-1">
                Launch snipe requested: {result.snipeCount} wallet{result.snipeCount !== 1 ? "s" : ""}
                {result.snipeBundleStatus ? ` (${result.snipeBundleStatus})` : ""}
              </p>
            )}
          </div>

          {result.recoveryId && (
            <p className="text-xs text-muted-foreground">Recovery reference: <code className="break-all">{result.recoveryId}</code></p>
          )}
          {result.platformFeeStatus && result.platformFeeStatus !== 'not-charged' && (
            <div className="rounded-lg border border-border p-3 text-sm">
              Platform fee: <strong>{result.platformFeeStatus}</strong>
              {result.platformFeeSignature && <a className="ml-2 text-primary underline"
                target="_blank" rel="noopener noreferrer"
                href={`https://solscan.io/tx/${result.platformFeeSignature}`}>View fee receipt</a>}
            </div>
          )}
          {result.lpBurnStatus && result.lpBurnStatus !== 'not-requested' && (
            <div className="rounded-lg border border-border p-3 text-sm">
              LP burn result: <strong>{result.lpBurnStatus}</strong>
              {result.lpBurnSignature && <a className="ml-2 text-primary underline"
                target="_blank" rel="noopener noreferrer"
                href={`https://solscan.io/tx/${result.lpBurnSignature}`}>View burn transaction</a>}
            </div>
          )}
          {result.note && (
            <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-4">
              <div className="flex items-center gap-2 mb-2">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <p className="text-sm font-semibold text-amber-400">Launch operation needs attention</p>
              </div>
              <p className="text-xs text-muted-foreground">{result.note}</p>
            </div>
          )}

          {/* DexScreener preview only after confirmed pool creation. */}
          {result.bundleStatus === "landed" && (
          <div className="rounded-lg border border-border overflow-hidden">
            <div className="px-3 py-2 border-b border-border bg-secondary/20 flex items-center gap-2">
              <span className="text-xs font-semibold">DexScreener</span>
              <a href={`https://dexscreener.com/solana/${result.poolId || result.mintAddress}`} target="_blank" rel="noopener noreferrer"
                className="ml-auto text-xs text-primary hover:underline flex items-center gap-1">
                Open full <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <iframe
              src={`https://dexscreener.com/solana/${result.poolId || result.mintAddress}?embed=1&theme=dark&trades=1&info=0`}
              className="w-full border-0" style={{ height: 340 }} title="DexScreener" />
          </div>
          )}

          {/* Live session card (pool+volume) */}
          {result.tradingSession && (
            <div className="rounded-lg border border-buy/20 bg-buy/5 p-4">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-2 h-2 rounded-full bg-primary" />
                <span className="text-sm font-semibold text-buy">{result.tradingSession.status === 'starting' ? 'Trading Session Starting' : 'Trading Session Saved'}</span>
              </div>
              <p className="text-xs text-muted-foreground mb-3">
                {tradingWalletCount} wallets × {tradingSol} SOL each — {tradingStrategy === "INCREASE_MAKERS_VOLUME" ? "Makers + Volume" : "Volume Only"} strategy
              </p>
              <Link href="/dashboard/sessions"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-buy text-white font-semibold text-sm hover:bg-buy/90 transition-colors">
                <BarChart3 className="w-4 h-4" /> View Session →
              </Link>
            </div>
          )}

          {/* CTAs */}
          <div className={`grid gap-3 ${result.tradingSession ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
            {!result.tradingSession && (
              <Link href={`/dashboard/volume?token=${encodeURIComponent(result.mintAddress)}`}
                className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors">
                <TrendingUp className="w-4 h-4" /> Start Volume Bot
              </Link>
            )}
            <Link href={`/dashboard/freeze?token=${encodeURIComponent(result.mintAddress)}`}
              className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-border text-sm hover:bg-secondary transition-colors">
              <Snowflake className="w-4 h-4" /> Freeze Authority
            </Link>
            <button onClick={() => { setStep(0); setMode(null); setResult(null); setDeployError("") }}
              className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-border text-sm hover:bg-secondary transition-colors">
              Launch Another
            </button>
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
