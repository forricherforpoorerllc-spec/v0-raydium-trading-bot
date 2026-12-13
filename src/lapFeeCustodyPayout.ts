/** Shared 0.5% per-trade fee settlement at the end of a trading wallet's lap.
 * This does not execute a swap, add a page or create an independent fee payment.
 * The fee and administrator return are TWO instructions in ONE signed transaction.
 */
import {Connection,Keypair,PublicKey} from '@solana/web3.js'
import {swapConfig} from './swapConfig'
import {
  readLapFeePayout,listOutstandingLapFees,prepareLapFeePayout,
  markLapFeePayoutPaid,
} from './lapTradeFeeLedger'
import {planAtomicCustodySplit,AtomicCustodySplitReceipt} from './atomicCustodySplit'
import {submitOrReconcileAtomicCustodyOperation} from './atomicCustodyReconciliation'

export async function settleAccruedLapFeeOnReturn(
  conn:Connection,sessionId:string,source:Keypair,administrator:Keypair,
  recoverableLamports:number,
):Promise<AtomicCustodySplitReceipt|null>{
  if(!Number.isSafeInteger(recoverableLamports)||recoverableLamports<0)
    throw Error('LAP_FEE_RETURN_INVALID_AMOUNT')
  const wallet=source.publicKey.toBase58()
  const admin=administrator.publicKey.toBase58()
  const payee=new PublicKey(swapConfig.PLATFORM_FEE_WALLET)
  const saved=readLapFeePayout(sessionId,wallet)
  const due=listOutstandingLapFees(sessionId,wallet)
  if(!saved&&!due.length)return null
  if(saved?.state==='paid'){
    if(!saved.signature)throw Error('LAP_FEE_PAID_SIGNATURE_MISSING')
    // Repair a crash after marking the combined payment confirmed but before
    // marking every individual original swap. Never create another payout.
    markLapFeePayoutPaid(saved,saved.signature)
    if(recoverableLamports>0)
      throw Error('LAP_FEE_REUSE_OR_UNEXPECTED_RESIDUAL_AFTER_PAYMENT')
    return null
  }
  if(saved){
    const originals=new Set(saved.swapSignatures)
    if(due.length!==originals.size ||
       due.some(entry=>!originals.has(entry.swapSignature)))
      throw Error('LAP_FEE_PAYOUT_TRADE_SET_CHANGED')
  }
  const intent=saved??prepareLapFeePayout({
    sessionId,wallet,administrator:admin,payee:payee.toBase58(),
    recoverableLamports:String(recoverableLamports),
  })
  if(intent.administrator!==admin || intent.payee!==payee.toBase58() ||
     intent.wallet!==wallet)
    throw Error('LAP_FEE_PAYOUT_DESTINATION_MISMATCH')
  const plan=planAtomicCustodySplit({
    source:source.publicKey,administrator:administrator.publicKey,
    platform:payee,recoverableLamports:intent.recoverableLamports,
    accruedFeeLamports:intent.feeLamports,
  })
  const receipt=await submitOrReconcileAtomicCustodyOperation(
    conn,plan,administrator,source,sessionId,intent.operationId,
  )
  markLapFeePayoutPaid(intent,receipt.signature)
  return receipt
}
