'use client'

/** Read-only recovery of a previously authorized AMM v4 pool + initial buys.
 * An HTTP timeout is never permission to submit a second creation or fee.
 * The stable request ID survives page reloads; every poll checks original
 * on-chain signatures and durable receipts without signing or broadcasting.
 */
import {useEffect,useRef} from 'react'
import {getLaunchStatus} from '@/lib/api-client'

export interface AmmV4RecoveryView {
  operation?:string
  platformFeeMode?:string
  state:string
  retryBlocked?:boolean
  mintAddress?:string
  poolId?:string
  bundleId?:string
  platformFeeStatus?:string
  platformFeeSignature?:string
  snipeCount?:number
  note?:string
  lpBurnStatus?:string
  lpBurnSignature?:string
  postLaunchErrors?:string[]
  snipeBundleStatus?:string
}

export function useAmmV4LaunchRecovery({
  recoveryId,enabled,onConfirmed,onRejected,onPending,
  expectedOperation='raydium-amm-v4',
}:{
  recoveryId:string
  enabled:boolean
  expectedOperation?:'raydium-amm-v4'|'pumpfun'
  onConfirmed:(attempt:AmmV4RecoveryView)=>void
  onRejected:()=>void
  onPending?:(attempt:AmmV4RecoveryView)=>void
}):void {
  const callbacks=useRef({onConfirmed,onRejected,onPending})
  callbacks.current={onConfirmed,onRejected,onPending}

  useEffect(()=>{
    if(!enabled||!recoveryId)return
    let cancelled=false
    let timer:ReturnType<typeof setTimeout>|undefined
    let reads=0
    const poll=async()=>{
      try{
        const result=await getLaunchStatus(recoveryId)
        if(cancelled)return
        const attempt=result.data as AmmV4RecoveryView|undefined
        // Recover only the explicitly requested venue. Legacy Pump.fun and
        // all other routes retain their existing independent behavior.
        if(attempt?.operation!==expectedOperation)return
        if(expectedOperation==='pumpfun'&&attempt.platformFeeMode!=='atomic-create')
          return
        if(attempt.state==='confirmed'&&attempt.mintAddress&&attempt.poolId&&
           attempt.platformFeeStatus==='confirmed'){
          callbacks.current.onConfirmed(attempt)
          return
        }
        if(attempt.state==='rejected_before_submission'&&attempt.retryBlocked===false){
          callbacks.current.onRejected()
          return
        }
        callbacks.current.onPending?.(attempt)
      }catch {
        // Network/RPC outage: do not show a customer error or issue a POST.
        // The original attempt and all signed receipts stay immutable.
      }
      if(cancelled)return
      reads++
      // Bounded polling avoids an RPC storm when a chain/Jito provider stalls.
      const nextDelay=Math.min(30_000,5_000+Math.floor(reads/4)*5_000)
      timer=setTimeout(poll,nextDelay)
    }
    timer=setTimeout(poll,500)
    return()=>{cancelled=true;if(timer)clearTimeout(timer)}
  },[recoveryId,enabled,expectedOperation])
}
