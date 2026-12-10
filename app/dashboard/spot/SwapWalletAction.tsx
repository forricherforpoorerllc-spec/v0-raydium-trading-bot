"use client"
import {useCallback,useEffect,useRef,useState} from "react"
import {VersionedTransaction} from "@solana/web3.js"
import bs58 from "bs58"
import {ArrowRight,CheckCircle2,Loader2,ShieldCheck,Wallet} from "lucide-react"

type Direction="buy"|"sell"
type Provider={
  publicKey?:{toBase58?:()=>string;toString:()=>string};
  connect:()=>Promise<{publicKey?:{toString:()=>string}}>;
  signTransaction:(tx:VersionedTransaction)=>Promise<VersionedTransaction>;
  isPhantom?:boolean;isSolflare?:boolean;
}
declare global {
  interface Window {solana?:Provider;solflare?:Provider}
}
type Saved={order:unknown;permit:string;signature:string;wallet:string;
  direction:Direction;tokenDecimals:number}
type Status={
  signature:string;state:string;reason:string;explorerUrl:string|null;
  finalizedSlot?:number|null;
  safeToResubmit:false;
  tokenDeltaBaseUnits?:string|null;
  netSolDebitLamports?:string|null;
  networkFeeLamports?:string|null;
  verifiedExactPreparedMessage?:boolean;
}
const PENDING_KEY="standalone-jupiter-pending-v2"
function walletProvider():Provider|null {
  const candidates=[window.solana,window.solflare]
  return candidates.find(p=>!!p&&typeof p.connect==="function"&&typeof p.signTransaction==="function")??null
}
async function jsonPost(url:string,payload:unknown){
  const response=await fetch(url,{method:"POST",credentials:"include",cache:"no-store",
    headers:{"Content-Type":"application/json",Accept:"application/json"},
    body:JSON.stringify(payload)})
  const body=await response.json()
  if(!response.ok||body.ok!==true){
    const error=new Error(typeof body.error==="string"?body.error:"Unable to verify swap request.")
    ;(error as Error & {httpStatus:number}).httpStatus=response.status
    throw error
  }
  return body.data
}
const fromBase64=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const toBase64=(b:Uint8Array)=>btoa(Array.from(b,x=>String.fromCharCode(x)).join(""))
function decimalUnits(raw:string,decimals:number):string {
  if(!/^-?[0-9]+$/.test(raw)||!Number.isInteger(decimals)||decimals<0||decimals>18)return "—";
  const n=BigInt(raw),negative=n<0n,abs=negative?-n:n;
  const unit=10n**BigInt(decimals);
  const whole=(abs/unit).toString();
  const fraction=(abs%unit).toString().padStart(decimals,"0").replace(/0+$/,"");
  return (negative?"−":"") + whole + (fraction?"."+fraction:"");
}
export default function SwapWalletAction({
  tokenMint,direction,amount,quoteReady,displayedOutputBaseUnits,
  displayedQuoteExpiresAt,tokenDecimals,
}:{
  tokenMint:string;direction:Direction;amount:string;quoteReady:boolean;
  displayedOutputBaseUnits:string;displayedQuoteExpiresAt:string;tokenDecimals:number;
}){
  const [enabled,setEnabled]=useState(false)
  const [pilotMode,setPilotMode]=useState(true)
  const [loadingCap,setLoadingCap]=useState(true)
  const [wallet,setWallet]=useState("")
  const [busy,setBusy]=useState(false)
  const [stage,setStage]=useState("")
  const [error,setError]=useState("")
  const [status,setStatus]=useState<Status|null>(null)
  const [pending,setPending]=useState<Saved|null>(null)
  const [lastTrade,setLastTrade]=useState<Pick<Saved,"direction"|"tokenDecimals">|null>(null)
  const [polling,setPolling]=useState(false)
  const alive=useRef(true)
  const inFlight=useRef(false)
  const settlementReadInFlight=useRef(false)
  useEffect(()=>{
    alive.current=true
    fetch("/api/spot/capabilities",{cache:"no-store",credentials:"include"})
      .then(x=>x.json()).then(j=>{if(alive.current){
        setEnabled(j.enabled===true);setPilotMode(j.pilotMode!==false)
      }})
      .catch(()=>{if(alive.current)setEnabled(false)})
      .finally(()=>{if(alive.current)setLoadingCap(false)})
    try {
      // localStorage persists across tab/browser closure; no secret key or
      // signed transaction bytes are stored, only the exact public order,
      // signature, and short-lived HMAC permit needed for read-only recovery.
      const saved=localStorage.getItem(PENDING_KEY)
      if(saved){
        const parsed=JSON.parse(saved) as Saved
        if(parsed&&typeof parsed.signature==="string"&&typeof parsed.permit==="string"&&
           parsed.order&&typeof parsed.wallet==="string"){
          setPending(parsed)
          setLastTrade({direction:parsed.direction,tokenDecimals:parsed.tokenDecimals})
          setPolling(true) // Recover the ORIGINAL signature on browser restart.
          setStage("Recovering the previous swap outcome. No new trade will be submitted.")
        }
      }
    }catch{}
    return ()=>{alive.current=false}
  },[])
  const inspect=useCallback(async(saved:Saved)=>{
    // Keep status reads serialized. Slow RPCs must not cause overlapping
    // reconciliation calls or out-of-order visual states.
    if(settlementReadInFlight.current)return
    settlementReadInFlight.current=true
    try{
      const result=await jsonPost("/api/spot/status",{
        order:saved.order,permit:saved.permit,signature:saved.signature,
      }) as Status
      if(!alive.current)return
      setStatus(result)
      if(result.state.startsWith("finalized-")){
        localStorage.removeItem(PENDING_KEY)
        setPending(null)
        setPolling(false)
      }else if(result.state==="not-submitted"){
        setPolling(false)
        setStage("The server has no recorded submission. No automatic retry was made.")
      }
    }catch{
      if(alive.current){
        setPolling(false) // Stop repeated requests on expired permit/RPC outage.
        setStage("Settlement remains unverified. Check the original signature manually; no automatic trade retry.")
      }
    }finally{
      settlementReadInFlight.current=false
    }
  },[])
  useEffect(()=>{
    if(!pending||!polling)return
    void inspect(pending)
    const timer=window.setInterval(()=>void inspect(pending),4000)
    return ()=>window.clearInterval(timer)
  },[pending,polling,inspect])
  const connect=async()=>{
    setError("")
    const p=walletProvider()
    if(!p){setError("Install or unlock a Solana wallet that supports transaction signing.");return}
    try{
      const connected=await p.connect()
      const address=connected.publicKey?.toString()??p.publicKey?.toString()
      if(!address)throw Error("Wallet did not provide a public address.")
      setWallet(address)
      setStage("Wallet connected. Each trade still requires your approval.")
    }catch(e){setError(e instanceof Error?e.message:"Wallet connection rejected.")}
  }
  const execute=async()=>{
    if(inFlight.current||!enabled||!quoteReady||pending)return
    inFlight.current=true;setBusy(true);setError("");setStatus(null)
    try{
      let provider=walletProvider()
      if(!provider)throw Error("Connect a Solana wallet to continue.")
      if(!wallet) {
        await connect()
        throw Error("Wallet connected. Review your amount and select Swap again.")
      }
      if(provider.publicKey?.toString()!==wallet)
        throw Error("Wallet changed. Reconnect before signing a swap.")
      setStage("Preparing and checking a current Jupiter route…")
      const data=await jsonPost("/api/spot/order",{
        tokenMint,direction,amount,taker:wallet,
        displayedOutputBaseUnits,displayedQuoteExpiresAt,
      }) as {order:{
        transactionBase64:string;taker:string;inputAmountBaseUnits:string;
        expectedOutputAmountBaseUnits:string;router:string;
      };permit:string;direction:Direction;minOutputBaseUnits:string}
      if(data.order.taker!==wallet||data.direction!==direction)
        throw Error("Prepared order no longer matches the selected wallet.")
      setStage("Review and authorize this transaction in your wallet.")
      const unsigned=VersionedTransaction.deserialize(fromBase64(data.order.transactionBase64))
      const signed=await provider.signTransaction(unsigned)
      if(!signed||!signed.signatures?.[0])
        throw Error("Wallet did not sign the transaction.")
      const signature=bs58.encode(signed.signatures[0])
      const record:Saved={order:data.order,permit:data.permit,signature,wallet,
        direction,tokenDecimals}
      // Persist the receipt identity BEFORE the POST: if the browser
      // disconnects, recovery checks this original signature only.
      localStorage.setItem(PENDING_KEY,JSON.stringify(record))
      setPending(record)
      setLastTrade({direction,tokenDecimals})
      setStage("Submitting once. Awaiting independent chain verification…")
      // Do not poll while /execute is still resolving. Otherwise a slower
      // pending status RPC can overwrite a faster finalized /execute result.
      // The original signature is already saved for crash recovery.
      try{
        const result=await jsonPost("/api/spot/execute",{
          order:data.order,permit:data.permit,
          signedTransactionBase64:toBase64(signed.serialize()),
        }) as Status
        if(alive.current){
          setStatus(result)
          if(result.state.startsWith("finalized-")){
            localStorage.removeItem(PENDING_KEY)
            setPending(null);setPolling(false)
          }else{
            setPolling(true)
          }
        }
      }catch(e){
        if(alive.current){
          const message=e instanceof Error?e.message:"Submission result unknown."
          const status=e instanceof Error?(e as Error & {httpStatus?:number}).httpStatus:undefined
          // Only a definite server-side pre-submission rejection can clear the
          // pending signature. 409 duplicate/unknown and network timeouts
          // keep the original receipt for reconciliation; NEVER auto-resubmit.
          const rejectedBeforeSend=status===400||
            (status===409&&message.startsWith("The signed transaction could not be safely simulated."))
          if(rejectedBeforeSend){
            localStorage.removeItem(PENDING_KEY)
            setPending(null);setPolling(false)
            setStage("This order was rejected before submission. Refresh the quote to trade again.")
            setError(message)
          }else{
            setPolling(true)
            setError(message+" Check the original signature before trading again.")
          }
        }
      }
    }catch(e){
      if(alive.current)setError(e instanceof Error?e.message:"Wallet authorization was unsuccessful.")
    }finally{inFlight.current=false;if(alive.current)setBusy(false)}
  }
  const short=(s:string)=>s.slice(0,5)+"…"+s.slice(-5)
  const terminal=!!status?.state.startsWith("finalized-")
  return <div className="space-y-3">
    <div className="rounded-xl border border-border bg-background p-4">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="h-4 w-4 text-primary"/>Independent wallet authorization
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Your wallet signs each swap. Private keys stay in your wallet.
        Routes are reviewed before submission and chain settlement is verified afterward.
      </p>
    </div>
    {!loadingCap&&!enabled&&
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
        Swap execution is not enabled on this deployment. Quotes are available.
      </div>}
    {enabled&&pilotMode&&
      <div className="rounded-lg border border-sky-500/25 bg-sky-500/10 p-3 text-xs text-sky-700 dark:text-sky-300">
        Small-trade proof mode: buys up to 0.005 SOL; sells with up to 0.01 SOL estimated output.
        Each swap still requires your wallet approval.
      </div>}
    {enabled&&!wallet&&
      <button type="button" onClick={connect}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3.5 text-sm font-semibold text-primary hover:bg-primary/15">
        <Wallet className="h-4 w-4"/>Connect Solana wallet
      </button>}
    {wallet&&<div className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">Connected wallet</span>
      <span className="font-mono font-semibold">{short(wallet)}</span>
    </div>}
    {enabled&&wallet&&<button type="button"
      disabled={!quoteReady||busy||!!pending} onClick={execute}
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3.5 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">
      {busy?<Loader2 className="h-4 w-4 animate-spin"/>:<ArrowRight className="h-4 w-4"/>}
      {busy?"Verifying and submitting…":pending?"Settlement check required":direction==="buy"?"Buy with automatic routing":"Sell with automatic routing"}
    </button>}
    {stage&&<p role="status" className="text-xs leading-relaxed text-muted-foreground">{stage}</p>}
    {error&&<p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-300">{error}</p>}
    {pending&&<button type="button" onClick={()=>void inspect(pending)}
      className="w-full rounded-lg border border-border px-3 py-2.5 text-sm font-medium hover:bg-accent">
      {polling?"Check settlement again":"Check original transaction status"}
    </button>}
    {status&&<div role="status" className="space-y-2 rounded-lg border border-border bg-background p-4 text-sm">
      <div className="flex items-center gap-2 font-semibold">
        {terminal&&status.state==="finalized-verified"?<CheckCircle2 className="h-4 w-4 text-emerald-500"/>:null}
        {status.state==="finalized-verified"?"Swap finalized and verified":
         status.state==="finalized-failed"?"Swap finalized with an execution error":
         status.state==="finalized-policy-violation"?"Settlement requires review":
         "Transaction outcome is not yet verified"}
      </div>
      {status.state==="finalized-verified"&&status.verifiedExactPreparedMessage===true&&
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-xs">
          <p className="mb-2 font-semibold text-emerald-600 dark:text-emerald-300">
            Verified on Solana · Slot {status.finalizedSlot ?? "—"}
          </p>
          {status.netSolDebitLamports!=null&&
            <p>SOL balance change: {decimalUnits((-BigInt(status.netSolDebitLamports)).toString(),9)} SOL</p>}
          {status.tokenDeltaBaseUnits!=null&&
            <p>Token balance change: {decimalUnits(status.tokenDeltaBaseUnits,lastTrade?.tokenDecimals??9)} tokens</p>}
          {status.networkFeeLamports!=null&&
            <p>Network fee: {decimalUnits(status.networkFeeLamports,9)} SOL</p>}
        </div>}
      <p className="text-muted-foreground">{status.reason}</p>
      {status.explorerUrl&&<a href={status.explorerUrl} target="_blank"
        rel="noopener noreferrer" className="block break-all font-mono text-xs text-primary underline">
        View transaction {short(status.signature)}
      </a>}
      {!terminal&&<p className="text-xs text-muted-foreground">
        Do not submit a replacement trade until the original signature is reconciled.
      </p>}
    </div>}
  </div>
}
