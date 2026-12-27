"use client"

import {readBudgetHandoff} from "@/lib/marketing/launch-budget"
import { launchPlatformFeeSol } from "@/src/launch/launchPricing"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { HelpTooltip, FIELD_HELP } from "@/lib/dashboard-help"
import * as api from "@/lib/api-client"
import {useAmmV4LaunchRecovery} from "@/lib/use-amm-v4-launch-recovery"
import {
  Rocket, Zap, AlertCircle, CheckCircle, ChevronRight, Loader2, Info,
  Upload, Globe, Twitter, MessageCircle, Eye, EyeOff, Copy, ExternalLink,
  ShieldCheck, Flame, ArrowRight, ToggleLeft, ToggleRight, Wallet, RefreshCw
} from "lucide-react"
import { Keypair } from "@solana/web3.js"
import bs58 from "bs58"

// ─── Types ────────────────────────────────────────────────────────────────────
type LaunchMode = "pumpfun" | "raydium" | "pumpswap" | "launchlab"

// ─── Sub-components ───────────────────────────────────────────────────────────
function Field({ label, tooltip, children, required }: {
  label: string; tooltip?: string; children: React.ReactNode; required?: boolean
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <label className="text-sm font-medium text-muted-foreground uppercase tracking-wide">{label}</label>
        {required && <span className="text-sm text-destructive">*</span>}
        {(tooltip || FIELD_HELP[label]) && <HelpTooltip label={label} text={tooltip || FIELD_HELP[label]} />}
      </div>
      {children}
    </div>
  )
}

function Section({ title, sub, icon: Icon, children }: {
  title: string; sub?: string; icon?: React.ElementType; children: React.ReactNode
}) {
  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="px-4 py-3 border-b border-border bg-secondary/20 flex items-center gap-2">
        {Icon && <Icon className="w-3.5 h-3.5 text-primary" />}
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
          {sub && <p className="text-sm text-muted-foreground mt-0.5">{sub}</p>}
        </div>
      </div>
      <div className="p-4 flex flex-col gap-4">{children}</div>
    </div>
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

// ─── Main component ───────────────────────────────────────────────────────────
export default function LaunchPage() {
  const pathname = usePathname()
  const initialMode: LaunchMode = pathname === "/dashboard/pumpswap" ? "pumpswap" : pathname === "/dashboard/launchlab" ? "launchlab" : "pumpfun"
  const [mode, setMode] = useState<LaunchMode>(initialMode)

  // Token metadata
  const [name, setName] = useState("")
  const [symbol, setSymbol] = useState("")
  const [description, setDescription] = useState("")
  const [imageUri, setImageUri] = useState("")
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [twitter, setTwitter] = useState("")
  const [telegram, setTelegram] = useState("")
  const [website, setWebsite] = useState("")

  // pump.fun options
  const [devBuySol, setDevBuySol] = useState("0")

  // Raydium options
  const [initialLiquiditySol, setInitialLiquiditySol] = useState("3")
  const [liquidityTokenPct, setLiquidityTokenPct] = useState("80")
  const [burnLp, setBurnLp] = useState(false)
  const [existingMintAddress,setExistingMintAddress]=useState("")
  const [poolIndex,setPoolIndex]=useState("0")
  const [raydiumAction, setRaydiumAction] = useState<"pool-only" | "pool-and-snipe">("pool-only")
  const raydiumExistingSnipe=mode==="raydium"&&raydiumAction==="pool-and-snipe"

  // Snipe config
  const [snipeCount, setSnipeCount] = useState(initialMode === "pumpfun" ? 2 : 0)
  const [snipeSolPerWallet, setSnipeSolPerWallet] = useState("0.5")

  // Existing maker/volume/holder engine, not a separate trading mode.
  const [autoTradeAfterLaunch,setAutoTradeAfterLaunch]=useState(false)
  const [tradingWalletCount,setTradingWalletCount]=useState('2')
  const [tradingSolToDistribute,setTradingSolToDistribute]=useState('1')
  const [tradingStrategy,setTradingStrategy]=useState<'INCREASE_MAKERS_VOLUME'|'INCREASE_VOLUME_ONLY'|'INCREASE_HOLDERS'>('INCREASE_MAKERS_VOLUME')

  // Post-launch actions
  const [revokeMint, setRevokeMint] = useState(initialMode === "pumpfun")
  const [revokeFreeze, setRevokeFreeze] = useState(initialMode === "pumpfun")

  // Jito
  const [jitoTip, setJitoTip] = useState("100000")

  // Dry run
  const [dryRun, setDryRun] = useState(false)

  // Admin key
  const [adminKeyMode, setAdminKeyMode] = useState<"generate" | "import">(initialMode === "pumpswap" ? "import" : "generate")
  const [temporaryRecoveryAccepted,setTemporaryRecoveryAccepted]=useState(false)
  const [genWalletProof,setGenWalletProof]=useState('')
  const [adminPrivateKey, setAdminPrivateKey] = useState("")
  const [showAdminKey, setShowAdminKey] = useState(false)
  const [genPubkey, setGenPubkey] = useState("")
  const [genPrivkey, setGenPrivkey] = useState("")
  const [keyCopied, setKeyCopied] = useState(false)
  const [addrCopied, setAddrCopied] = useState(false)
  const [keySaved, setKeySaved] = useState(false)

  const generateWallet = async () => {
    if(!temporaryRecoveryAccepted){setLaunchError('Authorize generated-wallet recovery before issuance');return}
    let wallet
    try{const response=await api.generatePlatformWallets('admin',1,true);wallet=response.data?.wallets?.[0]
      if(!wallet?.platformProof)throw Error('Platform wallet issuance proof missing')}
    catch(e:any){setLaunchError(e?.message||'Wallet generation failed');return}
    const pub=wallet.address,priv=wallet.privateKey
    setGenWalletProof(wallet.platformProof)
    setGenPubkey(pub)
    setGenPrivkey(priv)
    setAdminPrivateKey(priv)
    setKeySaved(false)
    setKeyCopied(false)
    setAddrCopied(false)
  }

  // Launch state
  const [launching, setLaunching] = useState(false)
  const [launchError, setLaunchError] = useState("")
  const [walletStatus, setWalletStatus] = useState<{
    address: string
    balanceSol: number
    requiredSol: number
    sufficient: boolean
    ammV4Budget?:Record<string,string>
  } | null>(null)
  const [walletStatusLoading, setWalletStatusLoading] = useState(false)
  const [result, setResult] = useState<{
    mintAddress: string; poolId?: string; bundleStatus: string; snipeCount: number; bundleId?: string; submissionTransport?:string; note?: string; graduation?: {phase:string;note:string;canonicalDestinationPool:string|null;destinationPoolProgramVerified:boolean;safeToAssumeTradableDestination:false}; graduationNote?:string; recoveryId?: string; lpBurnStatus?: string; lpBurnSignature?: string; platformFeeStatus?:string; platformFeeSignature?:string; postLaunchErrors?: string[]; postLaunchTxs?: string[];
    tradingSession?:{sessionId:string;status:'created'|'starting'};tradingNote?:string
  } | null>(null)

  const [errors, setErrors] = useState<string[]>([])
  const [launchRecoveryId, setLaunchRecoveryId] = useState("")
  const [checkingRecovery, setCheckingRecovery] = useState(false)
  const [recoveringAmmV4,setRecoveringAmmV4]=useState(false)
  const [recoveringNativePump,setRecoveringNativePump]=useState(false)
  useEffect(() => {
    try {
      const pending=sessionStorage.getItem("general-launch-current-id") || ""
      setLaunchRecoveryId(pending)
      setRecoveringAmmV4(sessionStorage.getItem("general-launch-current-ammv4")==="1")
      setRecoveringNativePump(sessionStorage.getItem("general-launch-current-nativepump")==="1")
      if(pending)return
      const params=new URLSearchParams(window.location.search)
      if(initialMode==="launchlab"||initialMode==="pumpswap"){
        const plan=readBudgetHandoff(params,initialMode)
        if(plan?.creatorBuy!==undefined)setDevBuySol(plan.creatorBuy)
        if(plan?.liquidity!==undefined)setInitialLiquiditySol(plan.liquidity)
      }
    } catch { /* Browser storage may be unavailable. */ }
  }, [])

  const checkOriginalLaunch = async () => {
    if (!launchRecoveryId) return
    setCheckingRecovery(true)
    try {
      const response = await api.getLaunchStatus(launchRecoveryId)
      const attempt = response.data
      if (attempt.state === 'confirmed' && attempt.mintAddress) {
        setResult({
          mintAddress:attempt.mintAddress,
          poolId:attempt.poolId,
          bundleId:attempt.bundleId,
          submissionTransport:attempt.bundleId?.startsWith('RPC_DIRECT_')?'rpc-direct':'jito',
          bundleStatus:'landed',
          snipeCount:attempt.snipeCount??0,
          recoveryId:launchRecoveryId,
          lpBurnStatus:attempt.lpBurnStatus,lpBurnSignature:attempt.lpBurnSignature,
          platformFeeStatus:attempt.platformFeeStatus,platformFeeSignature:attempt.platformFeeSignature,
          graduation:attempt.graduation,graduationNote:attempt.graduationNote,
          postLaunchErrors:attempt.postLaunchErrors,
          note:attempt.note || 'Original launch confirmed; no new transaction submitted.',
        })
        setLaunchError("")
        try { sessionStorage.removeItem("general-launch-current-id") } catch {}
      } else if(attempt.state==='rejected_before_submission'&&attempt.retryBlocked===false){
        if(sessionStorage.getItem("general-launch-current-id")===launchRecoveryId){
          sessionStorage.removeItem("general-launch-current-id")
          setLaunchRecoveryId("")
          setLaunchError("Original request was rejected before submission. No new transaction was sent. Review the budget before trying again.")
        }
      } else if(attempt.operation==="raydium-amm-v4"||
                (attempt.operation==="pumpfun"&&attempt.platformFeeMode==="atomic-create")){
        // Pending is not a failure requiring user intervention. GET polling
        // continues automatically; it does not resubmit the launch.
        setLaunchError("")
      } else {
        setLaunchError("Original launch status: " + (attempt.state || "unknown") +
          (attempt.chainCheck?.reason?". "+attempt.chainCheck.reason:"")+
          ". Keep the original recovery reference for the next receipt check.")
      }
    } catch (e: any) {
      if(recoveringAmmV4||recoveringNativePump)setLaunchError("")
      else setLaunchError(e?.message || "Could not retrieve the original launch status.")
    } finally { setCheckingRecovery(false) }
  }

  // Auto-resume read-only receipt verification after browser refresh,
  // a Jito timeout, RPC failover or a delayed confirmation.
  useAmmV4LaunchRecovery({
    recoveryId:launchRecoveryId,enabled:recoveringAmmV4&&!!launchRecoveryId,
    onPending:()=>{
      setMode("raydium")
      setRaydiumAction("pool-and-snipe")
      setLaunchError("")
    },
    onConfirmed:attempt=>{
      setMode("raydium")
      setRaydiumAction("pool-and-snipe")
      setResult({
        mintAddress:attempt.mintAddress!,poolId:attempt.poolId!,
        bundleStatus:"landed",snipeCount:attempt.snipeCount??0,
        bundleId:attempt.bundleId,submissionTransport:"jito",
        recoveryId:launchRecoveryId,
        platformFeeStatus:attempt.platformFeeStatus,
        platformFeeSignature:attempt.platformFeeSignature,
        lpBurnStatus:attempt.lpBurnStatus,
        lpBurnSignature:attempt.lpBurnSignature,
        note:attempt.note,
      })
      setLaunchError("")
      setLaunchRecoveryId("")
      setRecoveringAmmV4(false)
      try{
        sessionStorage.removeItem("general-launch-current-id")
        sessionStorage.removeItem("general-launch-current-ammv4")
      }catch{}
    },
    onRejected:()=>{
      setLaunchRecoveryId("")
      setRecoveringAmmV4(false)
      setLaunchError("No pool transaction was submitted. Review your launch settings before trying again.")
      try{
        sessionStorage.removeItem("general-launch-current-id")
        sessionStorage.removeItem("general-launch-current-ammv4")
      }catch{}
    },
  })

  // Recover native Pump CreateV2 and optional creator-first buy by checking
  // the SAME original signatures, never by resending an expired bundle.
  useAmmV4LaunchRecovery({
    expectedOperation:'pumpfun',recoveryId:launchRecoveryId,
    enabled:recoveringNativePump&&!!launchRecoveryId,
    onPending:()=>{
      setMode("pumpfun")
      setLaunchError("")
    },
    onConfirmed:attempt=>{
      setMode("pumpfun")
      setResult({
        mintAddress:attempt.mintAddress!,
        poolId:attempt.poolId!,
        bundleStatus:"landed",snipeCount:0,
        bundleId:attempt.bundleId,
        submissionTransport:attempt.bundleId?.startsWith("RPC_DIRECT_")
          ?"rpc-direct":"jito",
        recoveryId:launchRecoveryId,
        platformFeeStatus:attempt.platformFeeStatus,
        platformFeeSignature:attempt.platformFeeSignature,
        note:attempt.note,
      })
      setLaunchError("")
      setLaunchRecoveryId("")
      setRecoveringNativePump(false)
      try{
        sessionStorage.removeItem("general-launch-current-id")
        sessionStorage.removeItem("general-launch-current-nativepump")
      }catch{}
    },
    onRejected:()=>{
      setLaunchRecoveryId("")
      setRecoveringNativePump(false)
      setLaunchError("No token transaction was submitted. Review your launch settings before retrying.")
      try{
        sessionStorage.removeItem("general-launch-current-id")
        sessionStorage.removeItem("general-launch-current-nativepump")
      }catch{}
    },
  })

  const activeBuyerCount = mode === "pumpfun" || raydiumExistingSnipe ? snipeCount : 0
  const platformFeeSol = launchPlatformFeeSol(mode === "raydium" ? (raydiumExistingSnipe ? 'raydium-amm-v4' : 'raydium-cpmm') : mode, activeBuyerCount)
  const launchOnlyEstimatedSol = (() => {
    const jitoTipSol = (parseInt(jitoTip) || 100_000) / 1e9
    const pumpSnipeSol = (parseFloat(snipeSolPerWallet) || 0) * activeBuyerCount
    if (mode === "pumpfun") {
      return (parseFloat(devBuySol) || 0) + pumpSnipeSol + jitoTipSol + platformFeeSol + 0.09 + activeBuyerCount * 0.005
    }
    if(mode==="launchlab"){
      const buy=parseFloat(devBuySol)||0
      return buy+platformFeeSol+0.12
    }
    if(mode==="pumpswap"){
      const quote=parseFloat(initialLiquiditySol)||0
      return quote+platformFeeSol+0.2
    }
    const raydiumSnipeBufferSol = activeBuyerCount * 0.005
    const initialLiquidity = parseFloat(initialLiquiditySol) || 0
    const launchFeeSol = platformFeeSol
    const mintRentSol = raydiumExistingSnipe ? 0 : 0.0021
    const metadataRentSol = raydiumExistingSnipe ? 0 : 0.02
    const cpmmCreateSol = 0.15
    const cpmmPoolRentSol = 0.05
    const bufferSol = 0.03
    return initialLiquidity + launchFeeSol + mintRentSol +
      metadataRentSol + cpmmCreateSol + cpmmPoolRentSol +
      bufferSol + pumpSnipeSol + raydiumSnipeBufferSol
  })()

  const estimatedRequiredSol=launchOnlyEstimatedSol+
    ((mode==='launchlab'||mode==='pumpswap')&&autoTradeAfterLaunch?
      (Number(tradingSolToDistribute)||0)*1.015+0.02:0)

  useEffect(() => {
    if (dryRun || !adminPrivateKey.trim()) {
      setWalletStatus(null)
      setWalletStatusLoading(false)
      return
    }

    let cancelled = false
    if(raydiumExistingSnipe)setWalletStatus(null)
    setWalletStatusLoading(true)
    const timer = setTimeout(() => {
      api.walletPreflight(adminPrivateKey.trim(),raydiumExistingSnipe?{
        requiredSol:estimatedRequiredSol,ammV4Budget:{liquiditySol:parseFloat(initialLiquiditySol),
          buyerCount:snipeCount,buyerSol:parseFloat(snipeSolPerWallet),
          separateTransferLamports:parseInt(jitoTip)||100_000}
      }:estimatedRequiredSol)
        .then((res) => {
          if (!cancelled && res.data) {
            setWalletStatus(res.data)
          }
        })
        .catch(() => {
          if (!cancelled) setWalletStatus(null)
        })
        .finally(() => {
          if (!cancelled) setWalletStatusLoading(false)
        })
    }, 250)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [adminPrivateKey,dryRun,estimatedRequiredSol,raydiumExistingSnipe,initialLiquiditySol,snipeCount,snipeSolPerWallet,jitoTip])

  const validate = () => {
    const errs: string[] = []
    if (mode!=="pumpswap"&&!raydiumExistingSnipe&&!name.trim())   errs.push("Token name is required")
    if (mode!=="pumpswap"&&!raydiumExistingSnipe&&!symbol.trim()) errs.push("Token symbol is required")
    if (mode!=="pumpswap"&&!raydiumExistingSnipe&&!description.trim()) errs.push("Token description is required")
    if (!dryRun && !adminPrivateKey.trim()) errs.push("Admin wallet private key is required")
    if (snipeCount < 0 || snipeCount > 3) errs.push("Snipe wallet count must be 0–3")
    if (mode!=="pumpswap"&&!raydiumExistingSnipe&&!dryRun&&!imageUri.trim()&&!imageFile) errs.push("Token image or URL is required for new token minting")
    if(mode==="launchlab"){
      const creatorBuy=parseFloat(devBuySol)
      if(!Number.isFinite(creatorBuy)||creatorBuy<0||creatorBuy>10)errs.push("LaunchLab creator buy must be 0 to 10 SOL")
      if(dryRun)errs.push("LaunchLab standard requires real signed token creation; simulated success is disabled")
    }
    if((mode==='launchlab'||mode==='pumpswap')&&autoTradeAfterLaunch){
      const count=Number(tradingWalletCount),sol=Number(tradingSolToDistribute)
      if(!Number.isSafeInteger(count)||count<1||count>100)
        errs.push('Trading wallet count must be 1–100')
      if(!Number.isFinite(sol)||sol<=0||sol>500)
        errs.push('Trading distribution must be positive SOL within the supported limit')
      if(!temporaryRecoveryAccepted)
        errs.push('Automatic trading requires temporary generated-wallet recovery authorization')
    }
    if(mode==="pumpswap"){
      if(!existingMintAddress.trim())errs.push("Existing SPL mint address is required for PumpSwap")
      if(!(parseFloat(initialLiquiditySol)>0))errs.push("PumpSwap SOL liquidity must be positive")
      if(!(parseFloat(liquidityTokenPct)>0&&parseFloat(liquidityTokenPct)<=100))errs.push("PumpSwap token percentage must be from 1 to 100")
      if(!Number.isSafeInteger(Number(poolIndex))||Number(poolIndex)<0||Number(poolIndex)>65535)errs.push("PumpSwap pool index must be 0-65535")
    }
    if (mode === "raydium") {
      if (raydiumExistingSnipe) {
        if(!existingMintAddress.trim())errs.push("Existing classic SPL mint address is required for AMM v4.")
        if(!Number.isSafeInteger(snipeCount)||snipeCount<1||snipeCount>3)
          errs.push("Choose 1–3 initial buyer wallets.")
        const sol=Number(snipeSolPerWallet)
        if(!Number.isFinite(sol)||sol<=0)errs.push("Initial SOL per buyer must be positive.")
        if(burnLp||revokeMint||revokeFreeze)
          errs.push("LP burning and authority changes are not part of the AMM v4 atomic creation bundle.")
        if(dryRun)errs.push("The AMM v4 pool-and-buy route does not claim simulated launches are successful.")
      }
      const liq = parseFloat(initialLiquiditySol)
      if (isNaN(liq) || liq <= 0) errs.push("Initial liquidity SOL must be > 0")
    }
    setErrors(errs)
    return errs.length === 0
  }

  const handleLaunch = async () => {
    if (!validate()) return
    if(!dryRun && !temporaryRecoveryAccepted && (adminKeyMode==='generate'||snipeCount>0)){
      setLaunchError('Authorize temporary recovery for platform-generated wallets before launch');return
    }
    const nativePumpCreation=mode==="pumpfun"&&snipeCount===0&&
      !revokeMint&&!revokeFreeze&&!dryRun
    setLaunching(true)
    setLaunchError("")
    let stableRequestId: string | undefined
    let poolPostStarted=false
    if (!dryRun) {
      try {
        stableRequestId = sessionStorage.getItem("general-launch-current-id") || crypto.randomUUID()
        sessionStorage.setItem("general-launch-current-id", stableRequestId)
        setLaunchRecoveryId(stableRequestId)
      } catch {
        setLaunchError("Cannot retain the launch recovery ID in this browser. Enable session storage before submitting.")
        setLaunching(false)
        return
      }
    }
    try {
      // Preflight balance check — block early with a useful message instead of a raw API error
      if (!dryRun && adminPrivateKey.trim()) {
        const estSol = estimatedRequiredSol
        try {
          const pre = await api.walletPreflight(adminPrivateKey.trim(),raydiumExistingSnipe?{
            requiredSol:estSol,ammV4Budget:{liquiditySol:parseFloat(initialLiquiditySol),
              buyerCount:snipeCount,buyerSol:parseFloat(snipeSolPerWallet),
              separateTransferLamports:parseInt(jitoTip)||100_000}
          }:estSol)
          if (!pre.data?.sufficient) {
            setLaunchError(
              `Wallet has ${pre.data?.balanceSol?.toFixed(4) ?? "0"} SOL — needs ${(pre.data?.requiredSol??estSol).toFixed(4)} SOL ` +
              `(${mode === "pumpfun" ? "dev buy + snipes" : "liquidity + snipes"} + fees). Fund the wallet and try again.`
            )
            if(raydiumExistingSnipe){
              try{sessionStorage.removeItem("general-launch-current-id")}catch{}
              setLaunchRecoveryId("")
            }
            setLaunching(false)
            return
          }
        } catch(e:any) {
          if(raydiumExistingSnipe){
            try{sessionStorage.removeItem("general-launch-current-id")}catch{}
            setLaunchRecoveryId("")
            setLaunchError(e?.message||"Current funding quote unavailable")
            return
          }
          // Preserve the pre-existing behavior for other routes.
        }
      }
      // Reuse the existing verified upload endpoint. It supplies the image
      // data URI consumed by the shared Pinata metadata pipeline.
      let finalImageUri = imageUri.trim()
      if (mode!=="pumpswap"&&!raydiumExistingSnipe&&imageFile) {
        const uploaded = await api.uploadImage(imageFile)
        finalImageUri = uploaded.uri
      }
      if(raydiumExistingSnipe&&!dryRun){
        try{sessionStorage.setItem("general-launch-current-ammv4","1")}catch{}
        setRecoveringAmmV4(true)
      }
      if(nativePumpCreation){
        try{sessionStorage.setItem("general-launch-current-nativepump","1")}catch{}
        setRecoveringNativePump(true)
      }
      poolPostStarted=true
      const res = await api.launchToken({
        mode,
        existingMintAddress:mode==="pumpswap"||raydiumExistingSnipe?existingMintAddress.trim():undefined,
        poolIndex:mode==="pumpswap"?Number(poolIndex):undefined,
        tokenStandard:mode==="pumpswap"||raydiumExistingSnipe?"spl":undefined,
        requestId:stableRequestId,
        adminPrivateKey: adminPrivateKey.trim(),
        adminWalletProof:adminKeyMode==='generate'?genWalletProof:undefined,
        temporaryRecoveryAccepted,
        startTrading:(mode==='launchlab'||mode==='pumpswap')&&autoTradeAfterLaunch,
        tradingWalletCount:Number(tradingWalletCount),
        tradingSolToDistribute:Number(tradingSolToDistribute),
        tradingStrategy,
        name: name.trim(),
        symbol: symbol.trim(),
        description: description.trim(),
        imageUri: finalImageUri || undefined,
        twitter: twitter.trim() || undefined,
        telegram: telegram.trim() || undefined,
        website: website.trim() || undefined,
        devBuySol: mode === "pumpfun" || mode==="launchlab" ? parseFloat(devBuySol) || 0 : undefined,
        snipeCount:mode==="pumpswap"||mode==="launchlab"?0:mode==="raydium"&&raydiumAction==="pool-only"?0:snipeCount,
        snipeSolPerWallet: parseFloat(snipeSolPerWallet) || 0.1,
        initialLiquiditySol: mode !== "pumpfun" ? parseFloat(initialLiquiditySol) : undefined,
        liquidityTokenPct: mode !== "pumpfun" ? parseFloat(liquidityTokenPct) : undefined,
        burnLp:mode === "raydium" && !raydiumExistingSnipe ? burnLp : false,
        revokeMint:mode==="launchlab"||raydiumExistingSnipe?false:revokeMint,
        revokeFreeze:mode==="launchlab"||raydiumExistingSnipe?false:revokeFreeze,
        jitoTipLamports: parseInt(jitoTip) || 100_000,
        dryRun,
      })
      if((raydiumExistingSnipe||nativePumpCreation)&&
         (res as {pending?:boolean}).pending===true){
        // One signed launch is already being verified. Never treat this as
        // success, show a technical Jito error, or POST a second launch.
        setLaunchError("")
        return
      }
      const d = res.data
      setResult({
        mintAddress: d.mintAddress,
        poolId: d.poolId,
        bundleStatus: d.bundleStatus || 'unknown',
        snipeCount: d.snipeCount ?? snipeCount,
        bundleId: d.bundleId,
        submissionTransport:d.submissionTransport,
        note: d.note,
        recoveryId:d.recoveryId || stableRequestId,
        lpBurnStatus:d.lpBurnStatus,
        lpBurnSignature:d.lpBurnSignature,
        platformFeeStatus:d.platformFeeStatus,
        platformFeeSignature:d.platformFeeSignature,
        postLaunchErrors:d.postLaunchErrors,
        postLaunchTxs:d.postLaunchTxs,
        tradingSession:d.tradingSession,
        tradingNote:d.tradingNote,
      })
      if (!dryRun && d.bundleStatus === 'landed') {
        try {
          sessionStorage.removeItem("general-launch-current-id")
          if(raydiumExistingSnipe)sessionStorage.removeItem("general-launch-current-ammv4")
          if(nativePumpCreation)sessionStorage.removeItem("general-launch-current-nativepump")
        }catch{}
        if(raydiumExistingSnipe||nativePumpCreation){
          if(raydiumExistingSnipe)setRecoveringAmmV4(false)
          if(nativePumpCreation)setRecoveringNativePump(false)
          setLaunchRecoveryId("")
        }
      }
    } catch (e: any) {
      const knownNoSend=(raydiumExistingSnipe||nativePumpCreation)&&
        stableRequestId&&
        (!poolPostStarted||e?.retryBlocked===false||
         ((e?.httpStatus===400||e?.httpStatus===422)&&!e?.recordedRecoveryId))
      if(knownNoSend){
        try{
          sessionStorage.removeItem("general-launch-current-id")
          sessionStorage.removeItem("general-launch-current-ammv4")
          sessionStorage.removeItem("general-launch-current-nativepump")
        }catch{}
        setLaunchRecoveryId("")
        setRecoveringAmmV4(false)
        setRecoveringNativePump(false)
        setLaunchError("No pool transaction was submitted. Review the settings before trying again.")
      }else if((raydiumExistingSnipe||nativePumpCreation)&&stableRequestId&&
              (!e?.httpStatus||e?.retryBlocked===true)){
        setLaunchError("")
      }else setLaunchError((e?.message || "Launch response unavailable") +
        (stableRequestId ? " Original recovery reference: " + stableRequestId +
          ". Check its status before another launch." : ""))
    } finally {
      setLaunching(false)
    }
  }

  return (
    <div className="p-4 sm:p-6 max-w-2xl flex flex-col gap-6">
      {/* Header */}
      <div>
        <h2 className="text-lg font-semibold">{pathname === "/dashboard/launch" ? "Launch Token" : mode === "pumpswap" ? "Create a PumpSwap Pool" : mode === "launchlab" ? "Launch on Raydium LaunchLab" : mode === "raydium" ? "Create a Raydium Pool" : "Launch on Pump.fun"}</h2>
        <p className="text-sm text-muted-foreground">
          {pathname === "/dashboard/launch" ? "Select the platform for your token or liquidity pool." : mode === "pumpswap" ? "Add liquidity to a classic Solana token you already own." : mode === "launchlab" ? "Create a new token on Raydium’s bonding curve." : "Review your selected launch details before submitting."}
        </p>
      </div>

      {launchRecoveryId && !dryRun && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
          <span>{recoveringAmmV4?"Finalizing pool and initial buys; checking automatically.":recoveringNativePump?"Finalizing your Pump.fun token and creator purchase; checking automatically.":"Original launch reference:"} <code className="break-all">{launchRecoveryId}</code></span>
          <button type="button" onClick={checkOriginalLaunch} disabled={checkingRecovery}
            className="rounded border border-border px-3 py-1 hover:bg-secondary">
            {checkingRecovery ? "Checking..." : "Check original launch status"}
          </button>
        </div>
      )}

      {/* Mode selector */}
      {pathname === "/dashboard/launch" && <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {(["pumpfun", "launchlab", "raydium", "pumpswap"] as const).map((m) => (
          <button
            key={m}
            onClick={() => { setMode(m); if(m === "pumpfun") setSnipeCount(2); else {setRaydiumAction("pool-only"); setSnipeCount(0)}; if(m === "pumpswap"||m==="launchlab"){setRevokeMint(false);setRevokeFreeze(false);setBurnLp(false);setDryRun(false)} if(m==="pumpswap")setAdminKeyMode("import") }}
            className={`p-4 rounded-lg border text-left transition-colors ${
              mode === m ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/20"
            }`}
          >
            <div className="flex items-center gap-2 mb-2">
              <div className={`w-7 h-7 rounded flex items-center justify-center ${mode === m ? "bg-primary/20" : "bg-secondary"}`}>
                {m === "pumpfun" ? <Flame className={`w-3.5 h-3.5 ${mode === m ? "text-primary" : "text-muted-foreground"}`} /> : <Rocket className={`w-3.5 h-3.5 ${mode === m ? "text-primary" : "text-muted-foreground"}`} />}
              </div>
              <span className="text-sm font-semibold">{m === "pumpfun" ? "pump.fun" : m==="raydium"?"Raydium Pools":m==="launchlab"?"Raydium LaunchLab":"PumpSwap"}</span>
              {mode === m && <div className="w-2 h-2 rounded-full bg-primary ml-auto" />}
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {m === "pumpfun"
                ? "Launch on Pump.fun's bonding curve; when it graduates, liquidity moves to PumpSwap."
                : m==="raydium"?"Create a CPMM pool or an AMM v4 pool with 1–3 initial buys.":m==="launchlab"?"Create a new token on LaunchLab bonding curve with optional creator purchase in the same transaction.":"Create a PumpSwap pool for a classic SPL mint you already own; SOL wraps automatically."}
            </p>
          </button>
        ))}
      </div>}

      {/* Token metadata — not required for an existing PumpSwap token */}
      {mode!=="pumpswap"&&!raydiumExistingSnipe && <Section title="Token Metadata" icon={Rocket} sub="These fields are uploaded to pump.fun IPFS or set on-chain">
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Token Name" required tooltip="Full token name, e.g. 'Bonk Inu'. Max 32 chars for pump.fun.">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32}
              className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors"
              placeholder="My Token" />
          </Field>
          <Field label="Symbol" required tooltip="Ticker symbol. Max 10 chars. No $ prefix needed.">
            <input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} maxLength={10}
              className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors"
              placeholder="MYTKN" />
          </Field>
        </div>
        <Field label="Description" required tooltip="Token description shown on pump.fun and Dexscreener. Max 500 chars.">
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3}
            className="bg-input border border-border rounded-md px-3 py-2 text-sm placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors resize-none"
            placeholder="A brief description of what makes this token special..." />
          <span className="text-sm text-muted-foreground text-right">{description.length}/500</span>
        </Field>
        <Field label="Token Image" tooltip="Upload PNG/JPG/GIF/WebP (up to 5MB), or provide a direct image URL. Metadata is uploaded through the configured Pinata service.">
          <div className="flex gap-2">
            <input value={imageUri} onChange={(e) => setImageUri(e.target.value)}
              className="flex-1 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors"
              placeholder="https://..." />
            <button
              onClick={() => navigator.clipboard.readText().then(t => { if (t.startsWith("http")) setImageUri(t) }).catch(() => {})}
              title="Paste from clipboard"
              className="shrink-0 px-3 border border-border rounded-md bg-secondary text-muted-foreground hover:text-foreground transition-colors">
              <Upload className="w-4 h-4" />
            </button>
          </div>
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp"
            onChange={(e) => setImageFile(e.target.files?.[0] || null)}
            className="text-sm text-muted-foreground file:mr-3 file:rounded file:border file:border-border file:bg-secondary file:px-3 file:py-1 file:text-foreground" />
          {imageFile && <p className="text-xs text-muted-foreground">Selected image: {imageFile.name}</p>}
        </Field>
      </Section>}

      {/* Social links */}
      {mode!=="pumpswap"&&!raydiumExistingSnipe && <Section title="Social Links" icon={Globe} sub="Optional — appear on Dexscreener and pump.fun token page">
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="Twitter">
            <div className="flex items-center gap-2 bg-input border border-border rounded-md px-3 py-2">
              <Twitter className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <input value={twitter} onChange={(e) => setTwitter(e.target.value)}
                className="flex-1 text-sm bg-transparent placeholder:text-muted-foreground focus:outline-none"
                placeholder="@handle" />
            </div>
          </Field>
          <Field label="Telegram">
            <div className="flex items-center gap-2 bg-input border border-border rounded-md px-3 py-2">
              <MessageCircle className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <input value={telegram} onChange={(e) => setTelegram(e.target.value)}
                className="flex-1 text-sm bg-transparent placeholder:text-muted-foreground focus:outline-none"
                placeholder="t.me/..." />
            </div>
          </Field>
          <Field label="Website">
            <div className="flex items-center gap-2 bg-input border border-border rounded-md px-3 py-2">
              <Globe className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <input value={website} onChange={(e) => setWebsite(e.target.value)}
                className="flex-1 text-sm bg-transparent placeholder:text-muted-foreground focus:outline-none"
                placeholder="https://..." />
            </div>
          </Field>
        </div>
      </Section>}

      {/* Mode-specific options */}
      {mode === "pumpfun" ? (
        <Section title="pump.fun Options" icon={Flame} sub="Bonding curve launch via pumpportal.fun API">
          <Field label="Dev Buy SOL" tooltip="SOL amount for the dev wallet to buy at launch (via pumpportal). Set to 0 to skip. Included in the Jito bundle with the create tx.">
            <div className="flex items-center gap-3">
              <input type="number" min={0} step={0.01} value={devBuySol}
                onChange={(e) => setDevBuySol(e.target.value)}
                className="w-36 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
              <span className="text-sm text-muted-foreground">SOL</span>
            </div>
          </Field>
          <div className="flex items-start gap-2 p-3 rounded-md bg-primary/5 border border-primary/15 text-sm text-muted-foreground">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-primary" />
            Token decimals: 6 (pump.fun standard). Supply: 1,000,000,000. When the bonding curve completes, trading migrates to PumpSwap automatically.
          </div>
        </Section>
      ) : mode==="launchlab" ? (
        <Section title="Raydium LaunchLab Standard Bonding Curve" icon={Rocket}
          sub="Creates a new classic SPL token and LaunchLab curve; optional creator buy occurs in the same signed transaction.">
          <Field label="Creator Purchase (SOL)" tooltip="This is your own initial purchase built inside the same creation transaction. Set 0 to create only.">
            <div className="flex items-center gap-2">
              <input type="number" aria-label="Initial creator purchase SOL" min={0} max={10} step={0.01} value={devBuySol}
                onChange={(e)=>setDevBuySol(e.target.value)}
                className="w-40 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" />
              <span className="text-sm text-muted-foreground">SOL</span>
            </div>
          </Field>
          <p className="text-sm text-muted-foreground">
            Standard LaunchLab curve uses 6 decimals, SOL quote and a Raydium CPMM graduation setting. This route creates the token and optional creator purchase together; automatic graduation and custom bonding-curve settings remain separate acceptance gates.
          </p>
        </Section>
      ) : mode==="pumpswap" ? (
        <Section title="PumpSwap Direct Pool" icon={Rocket}
          sub="For an existing classic SPL mint. Atomic WSOL wrapping, pool creation and launch fee; no Jito tip.">
          <Field label="Existing SPL Mint Address" required tooltip="Provide the address of an already created classic SPL token. Your launch wallet must hold enough of that token for the pool.">
            <input value={existingMintAddress} onChange={(e)=>setExistingMintAddress(e.target.value.trim())}
              placeholder="Token mint public address"
              className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary" />
          </Field>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Quote Liquidity SOL" required>
              <input type="number" aria-label="SOL liquidity" min={0.001} step={0.01} value={initialLiquiditySol}
                onChange={(e)=>setInitialLiquiditySol(e.target.value)}
                className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" />
            </Field>
            <Field label="Token % of Supply">
              <input type="number" min={1} max={100} step={1} value={liquidityTokenPct}
                onChange={(e)=>setLiquidityTokenPct(e.target.value)}
                className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" />
            </Field>
          </div>
          <Field label="Pool Index" tooltip="Use 0 for the first pool on this mint. Different indices yield different pool addresses.">
            <input type="number" min={0} max={65535} step={1} value={poolIndex}
              onChange={(e)=>setPoolIndex(e.target.value)}
              className="w-32 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" />
          </Field>
          <p className="text-sm text-muted-foreground">
            Requires classic SPL tokens already held by this launch wallet. Your SOL is wrapped inside the pool-creation transaction. You may revoke mint or freeze authority after your pool and its service-fee receipt are confirmed.
          </p>
        </Section>
      ) : (
        <Section title={raydiumExistingSnipe?"Raydium AMM v4 Pool & Initial Buys":"Raydium CPMM Options"}
          icon={Rocket} sub={raydiumExistingSnipe
            ?"Existing SPL mint + native SOL-funded buyer wallets in one ordered Jito bundle; no manual WSOL."
            :"Raydium CPMM token mint and pool creation; no initial buys."}>
          <div className="grid sm:grid-cols-2 gap-3 mb-4">
            <button type="button" onClick={() => {setRaydiumAction("pool-only");setSnipeCount(0)}}
              className={`p-3 text-left text-sm border rounded-lg ${raydiumAction === "pool-only" ? "border-primary bg-primary/5" : "border-border"}`}>
              <strong className="block">Create Pool</strong>
              <span className="text-xs text-muted-foreground">No launch purchases.</span>
            </button>
            <button type="button" onClick={() => {setRaydiumAction("pool-and-snipe");setSnipeCount(1);setBurnLp(false);setRevokeMint(false);setRevokeFreeze(false);setDryRun(false)}}
              className={`p-3 text-left text-sm border rounded-lg ${raydiumAction === "pool-and-snipe" ? "border-amber-400 bg-amber-400/5" : "border-border"}`}>
              <strong className="block">Create Pool &amp; Snipe</strong>
              <span className="text-xs text-muted-foreground">Existing SPL mint → AMM v4 create + 1–3 initial buys in one Jito bundle.</span>
            </button>
          </div>
          {raydiumExistingSnipe && <Field label="Existing SPL Mint Address" required tooltip="Token must already exist and this wallet must own sufficient base tokens for the new AMM v4 pool.">
            <input value={existingMintAddress} onChange={(e)=>setExistingMintAddress(e.target.value.trim())}
              placeholder="Existing token mint public address"
              className="w-full bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary" />
          </Field>}
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Initial Liquidity (SOL)" required tooltip="SOL deposited as quote liquidity. The admin wallet supplies native SOL.">
              <input type="number" min={0.1} step={0.1} value={initialLiquiditySol}
                onChange={(e) => setInitialLiquiditySol(e.target.value)}
                className="bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
            </Field>
            <Field label="Token % to Pool" tooltip="Percentage of total supply deposited as base-side liquidity. Remaining tokens stay in admin wallet.">
              <div className="flex items-center gap-2">
                <input type="number" min={1} max={100} value={liquidityTokenPct}
                  onChange={(e) => setLiquidityTokenPct(e.target.value)}
                  className="flex-1 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
                <span className="text-sm text-muted-foreground shrink-0">% of supply</span>
              </div>
            </Field>
          </div>
         </Section>
      )}

      {/* Sniper wallets */}
{(mode === "pumpfun" || (mode === "raydium" && raydiumAction === "pool-and-snipe")) ? (
      <Section
        title="Snipe Configuration"
        icon={Zap}
        sub={mode === "pumpfun"
          ? "Fresh wallets that buy immediately after launch in the same Jito bundle (max 3)"
          : "AMM v4 pool creation funds the new buyer wallets with native SOL in the same signed transaction; a Jito bundle must finalize all buys together."}
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Snipe Wallet Count" tooltip="Requested initial purchase wallets. For Raydium they must be in the same ordered Jito bundle as pool initialization.">
            <div className="flex gap-2">
              {(raydiumExistingSnipe?[1,2,3]:[0,1,2,3]).map((n) => (
                <button key={n} onClick={() => setSnipeCount(n)}
                  className={`px-3.5 py-2 rounded-md text-sm font-mono font-semibold border transition-colors ${
                    snipeCount === n ? "bg-primary/10 border-primary text-primary" : "bg-card border-border text-muted-foreground hover:text-foreground"
                  }`}>
                  {n}
                </button>
              ))}
            </div>
          </Field>
          <Field label="SOL per Snipe Wallet"
            tooltip={raydiumExistingSnipe
              ?"Pool creation funds each new buyer with native SOL for its purchase, token accounts and rent. Residual SOL remains in the recoverable buyer wallet; no automatic sweep is claimed."
              :"Each wallet purchases with this amount of SOL. Wallet recovery and any residual-fund settlement are separate operations."}>
            <div className="flex items-center gap-3">
              <input type="number" min={0.01} step={0.1} value={snipeSolPerWallet}
                onChange={(e) => setSnipeSolPerWallet(e.target.value)}
                className="w-36 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
              <span className="text-sm text-muted-foreground">SOL each</span>
            </div>
          </Field>
        </div>
        {snipeCount > 0 && (
          <div className="flex items-center gap-2 p-3 rounded-md bg-background border border-border text-sm text-muted-foreground">
            <Zap className="w-4 h-4 text-primary shrink-0" />
            Total snipe cost: <span className="font-mono text-foreground ml-1">{(parseFloat(snipeSolPerWallet) * snipeCount || 0).toFixed(3)} SOL</span>
            <span className="ml-1">+ Jito tip + tx fees</span>
          </div>
        )}
      </Section>
      ) : (
      <div className="flex items-start gap-2 p-3 rounded-md border border-amber/20 bg-amber/5 text-sm text-amber">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        {mode === "raydium" ? "Pool-only CPMM selected. Choose Create Pool & Snipe above for the separate AMM v4 atomic bundle route." : "Sniper wallets are currently unavailable for this launch mode."}
      </div>
      )}

      {/* Post-launch actions */}
      {mode!=="launchlab"&&!raydiumExistingSnipe&&<Section title="Post-Launch Actions" icon={ShieldCheck} sub="Run only after original launch confirmation">
        <Toggle checked={revokeMint} onChange={setRevokeMint}
          label="Revoke Mint Authority"
          sub="setAuthority(mintAddress, null) — prevents anyone from minting new tokens" />
        <Toggle checked={revokeFreeze} onChange={setRevokeFreeze}
          label="Revoke Freeze Authority"
          sub="setAuthority(mintAddress, null) — prevents freeze/thaw of token accounts" />
        {mode === "raydium" && (
          <div className="pt-1 border-t border-border">
            <Toggle checked={burnLp} onChange={setBurnLp}
              label="Burn LP Tokens (Raydium only)"
              sub="burnLPTokens() — permanently locks liquidity by burning all LP mint tokens" />
          </div>
        )}
      </Section>}

      {(mode==='launchlab'||mode==='pumpswap')&&(
        <Section title="Trading After Launch" icon={Zap}
          sub="Starts the existing wallet trading engine after the pool and its original launch-fee transaction have finalized.">
          <Toggle checked={autoTradeAfterLaunch} onChange={setAutoTradeAfterLaunch}
            label="Start trading automatically"
            sub="Uses your regular session, wallet rotation, fee ledger and owner recovery." />
          {autoTradeAfterLaunch&&(
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Trading wallets">
                <input type="number" min={1} max={100} step={1}
                  value={tradingWalletCount} onChange={e=>setTradingWalletCount(e.target.value)}
                  className="bg-input border border-border rounded-md px-3 py-2 text-sm" />
              </Field>
              <Field label="Total SOL to distribute">
                <input type="number" min={0.01} step={0.01}
                  value={tradingSolToDistribute} onChange={e=>setTradingSolToDistribute(e.target.value)}
                  className="bg-input border border-border rounded-md px-3 py-2 text-sm" />
              </Field>
              <Field label="Existing trading strategy">
                <select value={tradingStrategy}
                  onChange={e=>setTradingStrategy(e.target.value as typeof tradingStrategy)}
                  className="bg-input border border-border rounded-md px-3 py-2 text-sm">
                  <option value="INCREASE_MAKERS_VOLUME">Makers + Volume</option>
                  <option value="INCREASE_VOLUME_ONLY">Volume Only</option>
                  <option value="INCREASE_HOLDERS">Holders</option>
                </select>
              </Field>
              <div className="text-xs text-muted-foreground self-center">
                Funding includes the existing 1.5% distribution fee; finalized trades accrue 0.5%.
              </div>
            </div>
          )}
        </Section>
      )}

      {/* Temporary custody scope applies to generated admin and initial-buy wallets only. */}
      <label className="flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={temporaryRecoveryAccepted} onChange={e=>setTemporaryRecoveryAccepted(e.target.checked)} className="mt-0.5 accent-primary" /><span>I authorize recovery of remaining assets from platform-generated temporary wallets after their 12-hour expiry to the designated recovery custody wallet. Imported wallets are excluded; recovered funds remain mine to claim.</span></label>
      {/* Admin wallet */}
      <Section title="Admin Wallet" icon={Wallet} sub={mode==="pumpswap"?"Import the wallet that owns this SPL mint and funds quote SOL, rent and fees.":"Signs all transactions and pays launch costs"}>

        {/* Generate / Import toggle */}
        <div className="flex gap-2">
          {(mode==="pumpswap"?["import"] as const:["generate","import"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setAdminKeyMode(m)}
              className={`px-3.5 py-2 rounded-md text-sm font-semibold border transition-colors ${adminKeyMode === m ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>
              {m === "generate" ? "Generate New Wallet" : "Import Existing Wallet"}
            </button>
          ))}
        </div>

        {/* ── GENERATE flow ── */}
        {adminKeyMode === "generate" && (
          <div className="flex flex-col gap-3">
            {!genPubkey ? (
              <>
                <div className="p-4 rounded-lg border border-border bg-background flex flex-col gap-2">
                  <p className="text-sm font-semibold">What is an admin wallet?</p>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    This is a fresh Solana wallet used only for this launch. It pays for the token creation, liquidity pool, and Jito bundle fees. You fund it with SOL from your main wallet (Phantom, etc.) then paste the private key here to authorize the launch.
                  </p>
                  <div className="mt-1 flex flex-col gap-1.5 text-sm text-muted-foreground">
                    <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">1.</span> Click Generate — issues a platform-backed temporary wallet</div>
                    <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">2.</span> Copy the address and send SOL to it from Phantom</div>
                    <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">3.</span> Save the private key somewhere safe — it controls those funds</div>
                    <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">4.</span> Click Launch — the bot signs your transaction</div>
                  </div>
                </div>
                <button type="button" onClick={generateWallet}
                  className="flex items-center gap-2 w-fit px-4 py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
                  <RefreshCw className="w-4 h-4" /> Generate New Wallet
                </button>
              </>
            ) : (
              <div className="flex flex-col gap-3">
                {/* Address */}
                <div className="rounded-lg border border-border bg-background p-4 flex flex-col gap-2">
                  <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Wallet Address — send SOL here</p>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-mono break-all flex-1 text-foreground">{genPubkey}</span>
                    <button type="button" onClick={() => { navigator.clipboard.writeText(genPubkey); setAddrCopied(true); setTimeout(() => setAddrCopied(false), 2000) }}
                      className="shrink-0 text-muted-foreground hover:text-primary transition-colors" title="Copy address">
                      {addrCopied ? <CheckCircle className="w-4 h-4 text-buy" /> : <Copy className="w-4 h-4" />}
                    </button>
                    <a href={`https://solscan.io/account/${genPubkey}`} target="_blank" rel="noopener noreferrer"
                      className="shrink-0 text-muted-foreground hover:text-primary transition-colors" title="View on Solscan">
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                  <p className="text-sm text-amber font-medium">⚠ Send SOL to this address from Phantom before clicking Launch</p>
                </div>

                {/* Private key */}
                <div className="rounded-lg border border-border bg-background p-4 flex flex-col gap-2">
                  <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Private Key — save before launching</p>
                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-mono break-all flex-1 ${showAdminKey ? "text-foreground" : "blur-sm select-none"}`}>{genPrivkey}</span>
                    <button type="button" onClick={() => setShowAdminKey(!showAdminKey)}
                      className="shrink-0 text-muted-foreground hover:text-foreground transition-colors">
                      {showAdminKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                    <button type="button" onClick={() => { navigator.clipboard.writeText(genPrivkey); setKeyCopied(true); setTimeout(() => setKeyCopied(false), 2000) }}
                      className="shrink-0 text-muted-foreground hover:text-primary transition-colors" title="Copy private key">
                      {keyCopied ? <CheckCircle className="w-4 h-4 text-buy" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer mt-1">
                    <input type="checkbox" checked={keySaved} onChange={(e) => setKeySaved(e.target.checked)} className="accent-primary w-4 h-4" />
                    <span className="text-sm font-medium">I have saved my private key somewhere safe</span>
                  </label>
                  {!keySaved && <p className="text-sm text-destructive">You must confirm you saved the key — it cannot be recovered later.</p>}
                </div>

                <button type="button" onClick={generateWallet}
                  className="flex items-center gap-1.5 w-fit text-sm text-muted-foreground hover:text-foreground transition-colors">
                  <RefreshCw className="w-3.5 h-3.5" /> Generate a different wallet
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── IMPORT flow ── */}
        {adminKeyMode === "import" && (
          <div className="flex flex-col gap-3">
            <div className="p-4 rounded-lg border border-amber/20 bg-amber/5 flex flex-col gap-2">
              <p className="text-sm font-semibold">How to export your private key from Phantom</p>
              <div className="flex flex-col gap-1 text-sm text-muted-foreground">
                <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">1.</span> Open Phantom → click your wallet name at the top</div>
                <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">2.</span> Click the <span className="font-mono text-foreground">⋮</span> menu next to the wallet you want</div>
                <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">3.</span> Select <span className="font-semibold text-foreground">Show Private Key</span></div>
                <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">4.</span> Enter your password → copy the base58 string below</div>
              </div>
              <p className="text-sm text-amber font-medium mt-1">⚠ Only use a dedicated launch wallet — never your main wallet</p>
            </div>
            <Field label="Private Key (base58)" required tooltip="Dedicated admin wallet key used by the launch server to sign your requested transaction.">
              <div className="relative">
                <input
                  type={showAdminKey ? "text" : "password"}
                  value={adminPrivateKey}
                  onChange={(e) => setAdminPrivateKey(e.target.value)}
                  className="w-full bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors pr-9"
                  placeholder="Base58 private key..."
                />
                <button type="button" onClick={() => setShowAdminKey(!showAdminKey)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showAdminKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </Field>
          </div>
        )}

        <div className="rounded-lg border border-border bg-background p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Launch Funding Check</p>
            {walletStatusLoading ? (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking
              </span>
            ) : walletStatus ? (
              <span className={`text-xs font-semibold ${walletStatus.sufficient ? "text-buy" : "text-destructive"}`}>
                {walletStatus.sufficient ? "Funded" : "Underfunded"}
              </span>
            ) : null}
          </div>
          <div className="grid sm:grid-cols-2 gap-3 text-sm">
            <div className="p-3 rounded-md bg-card border border-border">
              <p className="text-muted-foreground mb-1">{raydiumExistingSnipe&&walletStatus?.ammV4Budget?"RPC-quoted native SOL required":"Estimated Required"}</p>
              <p className="font-mono text-foreground">{(raydiumExistingSnipe&&walletStatus?.ammV4Budget?walletStatus.requiredSol:estimatedRequiredSol).toFixed(4)} SOL</p>
            </div>
            <div className="p-3 rounded-md bg-card border border-border">
              <p className="text-muted-foreground mb-1">Current Wallet Balance</p>
              <p className="font-mono text-foreground">
                {walletStatus ? `${walletStatus.balanceSol.toFixed(4)} SOL` : adminPrivateKey.trim() ? "Checking..." : "Enter wallet key"}
              </p>
            </div>
          </div>
          <div className="text-xs text-muted-foreground">
            {mode === "pumpfun"
              ? `Estimate includes dev buy, ${snipeCount} snipe wallet(s), Jito tip, and launch buffer.`
              :mode==="launchlab"?"Estimate includes optional creator buy, standard LaunchLab token/curve rent and the platform fee. No Jito tip."
              :mode==="pumpswap"?"Estimate includes quote SOL, the platform fee and pool rent. No Jito tip or separate WSOL payment."
              :raydiumExistingSnipe?"Funding includes the current protocol fee, native liquidity top-up, account rents, wallet funding and network fees. Existing WSOL offsets native SOL needed; actual prepared-message fees are rechecked before submission."
              :"Estimate includes initial liquidity, Raydium CPMM creation, platform fee, rent and buffer. Pool-only uses direct RPC."}
          </div>
          {walletStatus && !walletStatus.sufficient && (
            <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              <AlertCircle className="w-4 h-4 shrink-0" />
              Wallet is short {(walletStatus.requiredSol - walletStatus.balanceSol).toFixed(4)} SOL.
            </div>
          )}
        </div>
      </Section>

      <div className="rounded-lg border border-border bg-card p-3 flex justify-between text-sm">
        <span>Platform service fee (excludes protocol/network fees)</span>
        <strong className="font-mono">{platformFeeSol.toFixed(3)} SOL</strong>
      </div>
      {/* Jito bundle */}
      <Section title={mode==="pumpfun"||raydiumExistingSnipe?"Jito Bundle":"Direct Launch Submission"} icon={Zap}
        sub={mode==="pumpfun"?"An atomic Jito bundle contains create and requested purchases."
          :raydiumExistingSnipe?"One ordered AMM v4 create, 1–3 initial buys, and a tip; same-slot landing is required, not guaranteed."
          :mode==="launchlab"?"Standard bonding curve and optional creator purchase are one signed Solana transaction; no Jito tip."
          :"Pool-only creation uses one signed Solana transaction; no Jito tip."}>
        {(mode==="pumpfun"||raydiumExistingSnipe)&&<Field label="Jito Tip (lamports)" tooltip="Pump.fun bundle tip; default 100000 lamports">
          <div className="flex items-center gap-3">
            <input type="number" min={1000} step={10000} value={jitoTip}
              onChange={(e) => setJitoTip(e.target.value)}
              className="w-40 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
            <span className="text-sm text-muted-foreground">
              = {(parseInt(jitoTip) / 1e9).toFixed(6) || "0"} SOL
            </span>
          </div>
        </Field>}
        {mode!=="launchlab"&&mode!=="pumpswap"&&!raydiumExistingSnipe&&<Toggle checked={dryRun} onChange={setDryRun}
          label="Dry Run Mode"
          sub="DRY_RUN=true — simulates the full launch without sending any real transactions" />}
      </Section>

      {/* Validation errors */}
      {errors.length > 0 && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 flex flex-col gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-destructive">
            <AlertCircle className="w-4 h-4" /> Fix these errors before launching
          </div>
          {errors.map((e) => (
            <p key={e} className="text-sm text-destructive/80 pl-5">• {e}</p>
          ))}
        </div>
      )}

      {/* Launch API error */}
      {launchError && (
        <div className="flex items-center gap-2 p-3 rounded-lg border border-destructive/30 bg-destructive/5 text-sm text-destructive">
          <AlertCircle className="w-4 h-4 shrink-0" />{launchError}
        </div>
      )}

      {/* Result */}
      {result && (
        <div className="rounded-lg border border-buy/30 bg-buy/5 p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-buy">
            <CheckCircle className="w-4 h-4" />
            {dryRun ? "Dry Run Complete" : result.bundleStatus === "landed" ? "Launch Confirmed" : "Launch Requires Review"}
          </div>
          <div className="grid sm:grid-cols-2 gap-3 text-sm">
            <div className="p-3 rounded-md bg-background border border-border">
              <p className="text-muted-foreground mb-1">Mint Address</p>
              <p className="font-mono text-foreground break-all">{result.mintAddress}</p>
            </div>
            {result.poolId && (
              <div className="p-3 rounded-md bg-background border border-border">
                <p className="text-muted-foreground mb-1">Pool ID</p>
                <p className="font-mono text-foreground break-all">{result.poolId}</p>
              </div>
            )}
            <div className="p-3 rounded-md bg-background border border-border">
              <p className="text-muted-foreground mb-1">{result.submissionTransport === 'rpc-direct' ? 'Pool Transaction Status (direct RPC)' : 'Jito Bundle Status'}</p>
              <p className="font-mono text-foreground">{result.bundleStatus}</p>
            </div>
            <div className="p-3 rounded-md bg-background border border-border">
              <p className="text-muted-foreground mb-1">Snipe Wallets</p>
              <p className="font-mono text-foreground">{result.snipeCount} wallets requested</p>
            </div>
            {result.graduation && (
              <div className="p-3 rounded-md bg-background border border-border col-span-full">
                <p className="text-muted-foreground mb-1">Bonding curve / graduation state (read-only)</p>
                <p className="font-mono text-foreground">{result.graduation.phase.replaceAll('-', ' ')}</p>
                <p className="text-xs text-muted-foreground mt-1">{result.graduation.note}</p>
                {result.graduation.canonicalDestinationPool && (
                  <p className="text-xs font-mono break-all mt-1">Destination candidate: {result.graduation.canonicalDestinationPool}</p>
                )}
                <p className="text-xs text-amber-500 mt-1">Trading is not automatically routed to a new pool until liquidity and swap readiness are independently verified.</p>
              </div>
            )}
            {result.graduationNote && !result.graduation && (
              <div className="p-3 rounded-md bg-background border border-border col-span-full text-xs text-muted-foreground">
                Graduation status unavailable: {result.graduationNote}
              </div>
            )}
            {result.recoveryId && (
              <div className="p-3 rounded-md bg-background border border-border col-span-full">
                <p className="text-muted-foreground mb-1">Recovery Reference</p>
                <p className="font-mono text-foreground break-all">{result.recoveryId}</p>
              </div>
            )}
            {result.tradingSession && (
              <div className="p-3 rounded-md bg-background border border-border col-span-full">
                <p className="text-muted-foreground mb-1">Trading session</p>
                <p className="font-mono break-all">{result.tradingSession.sessionId}</p>
                <p className="text-sm">Status: {result.tradingSession.status}</p>
                <Link href={`/dashboard/volume?token=${encodeURIComponent(result.mintAddress)}`}
                  className="text-primary underline text-sm">Open existing trading dashboard</Link>
              </div>
            )}
            {result.tradingNote&&(
              <div className="p-3 rounded-md bg-background border border-border col-span-full text-sm text-amber-500">
                {result.tradingNote}
              </div>
            )}
            {(result.postLaunchTxs?.length||result.postLaunchErrors?.length) ? (
              <div className="p-3 rounded-md bg-background border border-border col-span-full text-sm">
                <p className="font-semibold mb-1">Requested token authority updates</p>
                {result.postLaunchTxs?.map((sig,i)=>(
                  <a key={sig} className="block text-primary underline break-all"
                    href={`https://solscan.io/tx/${sig}`}
                    target="_blank" rel="noopener noreferrer">
                    Verified authority transaction {i+1}
                  </a>
                ))}
                {result.postLaunchErrors?.map((message,i)=>(
                  <div key={i} role="alert"
                    className="mt-2 flex items-start gap-2 rounded-md border border-amber-400/30 bg-amber-400/5 p-2 text-amber-500">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>{message}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {result.platformFeeStatus && result.platformFeeStatus!=='not-charged' && (
              <div className="p-3 rounded-md bg-background border border-border col-span-full">
                <p className="text-muted-foreground mb-1">Launch platform fee</p>
                <p className="font-mono text-foreground">{result.platformFeeStatus}</p>
                {result.platformFeeSignature && <a className="underline text-primary break-all"
                  href={`https://solscan.io/tx/${result.platformFeeSignature}`}
                  target="_blank" rel="noopener noreferrer">View fee receipt</a>}
              </div>
            )}
            {result.lpBurnStatus && result.lpBurnStatus !== 'not-requested' && (
              <div className="p-3 rounded-md bg-background border border-border col-span-full">
                <p className="text-muted-foreground mb-1">Raydium LP burn</p>
                <p className="font-mono text-foreground">{result.lpBurnStatus}</p>
                {result.lpBurnSignature && <a className="underline text-primary break-all"
                  href={`https://solscan.io/tx/${result.lpBurnSignature}`}
                  target="_blank" rel="noopener noreferrer">View burn receipt</a>}
              </div>
            )}
            {result.bundleId && (
              <div className="p-3 rounded-md bg-background border border-border col-span-full">
                <p className="text-muted-foreground mb-1">Bundle ID</p>
                <p className="font-mono text-foreground break-all">{result.bundleId}</p>
              </div>
            )}
            {result.note && (
              <div className="p-3 rounded-md bg-primary/5 border border-primary/20 col-span-full">
                <p className="text-muted-foreground mb-1">Note</p>
                <p className="font-mono text-sm text-foreground break-all">{result.note}</p>
              </div>
            )}
          </div>
          <div className="flex items-start gap-2 p-3 rounded-md bg-yellow-400/5 border border-yellow-400/20 text-sm text-yellow-400">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            Keep your admin-wallet private key backed up. Your mint address and launch status are available through the recovery reference.
          </div>
          <div className="grid sm:grid-cols-2 gap-3 pt-1">
            <Link href={`/dashboard/volume?token=${encodeURIComponent(result.mintAddress)}`}
              className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition-colors">
              Push Volume <ChevronRight className="w-4 h-4" />
            </Link>
            <Link href={`/dashboard/freeze?token=${encodeURIComponent(result.mintAddress)}`}
              className="flex items-center justify-center gap-2 py-2.5 rounded-lg border border-border text-sm hover:bg-secondary transition-colors">
              Manage Freeze Authority
            </Link>
          </div>
        </div>
      )}

      {/* Launch button */}
      {!result && (
        <div className="flex items-center justify-between pt-2">
          <p className="text-sm text-muted-foreground">
            {dryRun ? (
              <span className="text-amber">Dry run — no real transactions will be sent</span>
            ) : (
              <>Admin wallet must hold enough SOL for liquidity + snipe + fees + Jito tip</>
            )}
          </p>
          <button
            onClick={handleLaunch}
            disabled={launching || ((recoveringAmmV4||recoveringNativePump)&&!!launchRecoveryId) || (!dryRun && walletStatus?.sufficient === false) || (adminKeyMode === "generate" && !!genPrivkey && !keySaved)}
            className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-md text-sm font-bold hover:bg-primary/90 transition-colors glow-cyan-sm disabled:opacity-50 shrink-0"
          >
            {launching || ((recoveringAmmV4||recoveringNativePump)&&!!launchRecoveryId) ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> {(recoveringAmmV4||recoveringNativePump)&&!!launchRecoveryId?"Finalizing original launch...":"Launching..."}</>
            ) : (
              <><Rocket className="w-4 h-4" /> {dryRun ? "Simulate Launch" : `Launch on ${mode === "pumpfun" ? "pump.fun" : mode==="pumpswap"?"PumpSwap":mode==="launchlab"?"LaunchLab":"Raydium"}`}</>
            )}
          </button>
        </div>
      )}
    </div>
  )
}
