/** Pay a retired wallet's already-accrued 0.5% trade fee during the
 * autonomous 12-hour archive rescue when its normal lap return never finished.
 * One signed SOL transaction pays both the separately designated customer
 * recovery custodian and the earned platform fee. The source funds network
 * fees; neither custody recipient needs to expose a private key.
 *
 * The immutable signed custody operation is never replaced after RPC timeout.
 */
import {Connection,Keypair,PublicKey,Transaction,SystemProgram} from '@solana/web3.js'
import {swapConfig} from './swapConfig'
import {planAtomicCustodySplit} from './atomicCustodySplit'
import {atomicCustodyPurpose} from './atomicCustodyReconciliation'
import {
  findCustodyAtomicOperation,markCustodyJournal,
} from './custodyJournal'
import {submitCustodyTransfer} from './custodySettlement'
import {
  prepareCustodyIntent,confirmCustodyIntent,readCustodyIntent,
} from '../lib/residual-custody-ledger'
import {
  listOutstandingLapFees,readLapFeePayout,prepareLapFeePayout,
  markLapFeePayoutPaid,
} from './lapTradeFeeLedger'

type ArchivedFeePayout={signature:string;custodyLamports:number;feeLamports:number}
const assertSafe=(n:number):number=>{
  if(!Number.isSafeInteger(n)||n<0)throw Error('ARCHIVE_LAP_FEE_INVALID_LAMPORTS')
  return n
}
async function verifyOriginal(
  conn:Connection,signature:string,source:PublicKey,custody:PublicKey,
  platform:PublicKey,custodyLamports:string,feeLamports:string,
):Promise<void>{
  let result:Awaited<ReturnType<Connection['getParsedTransaction']>>=null
  for(let i=0;i<4;i++){
    try{
      result=await conn.getParsedTransaction(signature,{
        commitment:'finalized',maxSupportedTransactionVersion:0,
      })
      if(result)break
    }catch{}
    if(i<3)await new Promise(resolve=>setTimeout(resolve,(i+1)*150))
  }
  if(!result||result.meta?.err!==null||
     result.transaction.signatures[0]!==signature||
     !Number.isSafeInteger(result.slot)||result.slot<1)
    throw Error('ARCHIVE_LAP_FEE_ORIGINAL_FINALITY_UNVERIFIED')
  const msg=result.transaction.message
  if(!msg.accountKeys?.[0]?.signer||
     !msg.accountKeys[0].pubkey.equals(source)||msg.instructions.length!==2)
    throw Error('ARCHIVE_LAP_FEE_SOURCE_SIGNATURE_MISMATCH')
  const expected=[
    {destination:custody.toBase58(),amount:custodyLamports},
    {destination:platform.toBase58(),amount:feeLamports},
  ]
  for(let i=0;i<2;i++){
    const instruction=msg.instructions[i]
    if(!('parsed' in instruction)||instruction.program!=='system'||
       (instruction.parsed as any)?.type!=='transfer')
      throw Error('ARCHIVE_LAP_FEE_UNEXPECTED_INSTRUCTION')
    const info=(instruction.parsed as any).info
    if(info?.source!==source.toBase58()||
       info?.destination!==expected[i].destination||
       String(info?.lamports)!==expected[i].amount)
      throw Error('ARCHIVE_LAP_FEE_TRANSFER_DETAILS_MISMATCH')
  }
}
export async function settleArchivedLapFeeOnRecovery(
  conn:Connection,sessionId:string,source:Keypair,
  custody:PublicKey,observedBalanceLamports:number,
):Promise<ArchivedFeePayout|null>{
  assertSafe(observedBalanceLamports)
  const wallet=source.publicKey.toBase58()
  const payee=new PublicKey(swapConfig.PLATFORM_FEE_WALLET)
  if(custody.equals(payee)||source.publicKey.equals(custody)||
     source.publicKey.equals(payee))
    throw Error('ARCHIVE_LAP_FEE_DESTINATIONS_MUST_DIFFER')
  const saved=readLapFeePayout(sessionId,wallet)
  const due=listOutstandingLapFees(sessionId,wallet)
  if(saved?.state==='paid'){
    if(!saved.signature)throw Error('ARCHIVE_LAP_FEE_PAID_SIGNATURE_MISSING')
    // A crash between verified fee settlement and customer-liability
    // confirmation must not silently omit the residual custody claim.
    const prior=readCustodyIntent(sessionId,wallet)
    const net=BigInt(saved.recoverableLamports)-BigInt(saved.feeLamports)
    if(!prior || prior.custodyPayee!==custody.toBase58() ||
       prior.lamports.toString()!==net.toString())
      throw Error('ARCHIVE_LAP_FEE_CUSTOMER_CUSTODY_LEDGER_MISSING')
    const feePayee=new PublicKey(saved.payee)
    await verifyOriginal(conn,saved.signature,source.publicKey,custody,
      feePayee,net.toString(),saved.feeLamports)
    confirmCustodyIntent(sessionId,wallet,saved.signature)
    markLapFeePayoutPaid(saved,saved.signature)
    return null // New residual rent/dust can be collected without another fee.
  }
  if(!saved&&!due.length)return null
  if(saved&&saved.administrator!==custody.toBase58())
    throw Error('ARCHIVE_LAP_FEE_PRIOR_ADMIN_PAYOUT_MUST_RECONCILE')
  if(saved){
    const recorded=new Set(saved.swapSignatures)
    if(due.length!==recorded.size||
       due.some(item=>!recorded.has(item.swapSignature)))
      throw Error('ARCHIVE_LAP_FEE_TRADE_SET_CHANGED')
  }
  let recoverable:number
  if(saved){
    recoverable=Number(saved.recoverableLamports)
  }else{
    const provisional=new Transaction().add(
      SystemProgram.transfer({
        fromPubkey:source.publicKey,toPubkey:custody,lamports:1,
      }),
      SystemProgram.transfer({
        fromPubkey:source.publicKey,toPubkey:payee,lamports:1,
      }),
    )
    provisional.feePayer=source.publicKey
    provisional.recentBlockhash=(await conn.getLatestBlockhash('confirmed')).blockhash
    const fee=(await conn.getFeeForMessage(provisional.compileMessage(),'confirmed')).value
    if(fee===null||!Number.isSafeInteger(fee)||fee<0)
      throw Error('ARCHIVE_LAP_FEE_NETWORK_FEE_UNVERIFIED')
    recoverable=assertSafe(observedBalanceLamports-fee)
  }
  const intent=saved??prepareLapFeePayout({
    sessionId,wallet,administrator:custody.toBase58(),
    payee:payee.toBase58(),recoverableLamports:String(recoverable),
  })
  if(intent.administrator!==custody.toBase58()||
     intent.payee!==payee.toBase58())
    throw Error('ARCHIVE_LAP_FEE_PAYOUT_IDENTITY_MISMATCH')
  const plan=planAtomicCustodySplit({
    source:source.publicKey,administrator:custody,platform:payee,
    recoverableLamports:intent.recoverableLamports,
    accruedFeeLamports:intent.feeLamports,
  })
  // Preserve customer ownership separately from earned platform revenue,
  // durably BEFORE a signed transfer can touch the blockchain. The same
  // source wallet is never credited to the platform fee ledger as principal.
  const customerIntent=prepareCustodyIntent(
    sessionId,wallet,custody.toBase58(),
    Number(plan.administratorLamports),
  )
  if(customerIntent.accounting!=='customer_funds_held' ||
     customerIntent.lamports!==Number(plan.administratorLamports))
    throw Error('ARCHIVE_LAP_FEE_CUSTOMER_LIABILITY_MISMATCH')
  const purpose=atomicCustodyPurpose(sessionId,intent.operationId)
  const previous=findCustodyAtomicOperation(sessionId,purpose)
  let signature:string
  if(previous){
    if(previous.state==='failed')throw Error('ARCHIVE_LAP_FEE_PREVIOUS_TRANSFER_FAILED')
    signature=previous.signature
  }else{
    try{
      signature=await submitCustodyTransfer(
        conn,plan.transaction,source,[],{sessionId,purpose},
      )
    }catch(error){
      const signed=findCustodyAtomicOperation(sessionId,purpose)
      if(!signed)throw error
      signature=signed.signature
    }
  }
  await verifyOriginal(conn,signature,source.publicKey,custody,payee,
    plan.administratorLamports,plan.platformLamports)
  if(previous?.state!=='confirmed')
    markCustodyJournal(signature,'confirmed','Archived 12h lap fee and custody verified',sessionId)
  // Both ledgers point to the SAME verified on-chain transaction, but
  // classify different legs as customer custody vs earned platform fees.
  confirmCustodyIntent(sessionId,wallet,signature)
  markLapFeePayoutPaid(intent,signature)
  return {
    signature,custodyLamports:Number(plan.administratorLamports),
    feeLamports:Number(plan.platformLamports),
  }
}
