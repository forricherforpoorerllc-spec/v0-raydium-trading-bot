/** Durable 50-bps fee ACCRUAL for bot trading laps.
 *
 * A finalized buy or sell creates precisely one fee obligation keyed by its
 * original swap signature. There is NO extra fee transaction while trading.
 * When the lap returns SOL to the session administrator, the accumulated fee
 * and administrator proceeds settle in ONE atomic two-recipient transaction.
 * This journal is separate from the interactive spot-fee payment journal.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {Connection,PublicKey} from '@solana/web3.js'
import {quoteSpotTradeFee,grossSpotSellProceedsFromReceipt} from './spotTradeFeePolicy'
import {swapConfig} from './swapConfig'

const SESSION=/^[A-Za-z0-9_.-]{1,128}$/
const SIGNATURE=/^[1-9A-HJ-NP-Za-km-z]{60,100}$/
const PUBKEY=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const MAX_SAFE=BigInt(Number.MAX_SAFE_INTEGER)
export interface LapTradeFee {
  version:1;sessionId:string;owner:string;swapSignature:string;swapSlot:number
  direction:'buy'|'sell';notionalLamports:string;feeLamports:string;payee:string
  state:'accrued'|'paid';payoutSignature?:string;createdAt:string;paidAt?:string
}
export interface LapFeePayoutIntent {
  version:1;sessionId:string;wallet:string;administrator:string;payee:string
  feeLamports:string;recoverableLamports:string;swapSignatures:string[]
  operationId:string;state:'prepared'|'paid';signature?:string;createdAt:string
  paidAt?:string
}
export type LapSwapFeeInput={
  owner:string;swapSignature:string;swapSlot:number;direction:'buy'|'sell'
  inputAmountBaseUnits:string;netSolDeltaLamports:string;networkFeeLamports:number
}
function directory():string {
  const folder=process.env.LAP_TRADE_FEE_JOURNAL_DIR||
    path.join(process.env.SESSION_DIR||'', '.lap-trade-fees')
  if(!path.isAbsolute(folder)||folder.includes('..')||
      (!process.env.JEST_WORKER_ID &&
       (folder.startsWith('/tmp/')||folder.startsWith('/var/tmp/'))))
    throw Error('LAP_FEE_PERSISTENT_JOURNAL_REQUIRED')
  fs.mkdirSync(folder,{recursive:true,mode:0o700})
  return folder
}
function safeSession(id:string):string{
  if(!SESSION.test(id))throw Error('LAP_FEE_INVALID_SESSION')
  return id
}
function safePubkey(id:string):string{
  if(!PUBKEY.test(id)||new PublicKey(id).toBase58()!==id)
    throw Error('LAP_FEE_INVALID_WALLET')
  return id
}
function feeFile(signature:string):string{
  if(!SIGNATURE.test(signature))throw Error('LAP_FEE_INVALID_SIGNATURE')
  return path.join(directory(),createHash('sha256').update(signature).digest('hex')+'.json')
}
function payoutFile(sessionId:string,wallet:string):string{
  return path.join(directory(),'payout_'+createHash('sha256')
    .update(safeSession(sessionId)+'\0'+safePubkey(wallet)).digest('hex')+'.json')
}
function syncDir(filename:string):void{
  const fd=fs.openSync(path.dirname(filename),'r')
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function createExclusive(file:string,data:unknown):void{
  const fd=fs.openSync(file,'wx',0o600)
  try{fs.writeFileSync(fd,JSON.stringify(data));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  syncDir(file)
}
function replaceAtomic(file:string,data:unknown):void{
  const temp=file+'.'+randomBytes(8).toString('hex')+'.tmp'
  try{
    createExclusive(temp,data)
    fs.renameSync(temp,file)
    syncDir(file)
  }finally{try{fs.unlinkSync(temp)}catch{}}
}
function read<T>(file:string):T|null{
  try{return JSON.parse(fs.readFileSync(file,'utf8')) as T}
  catch(error:any){if(error.code==='ENOENT')return null;throw error}
}
function assertFee(x:LapTradeFee):LapTradeFee{
  if(x?.version!==1||!SESSION.test(x.sessionId)||!PUBKEY.test(x.owner)||
     !SIGNATURE.test(x.swapSignature)||!['buy','sell'].includes(x.direction)||
     !['accrued','paid'].includes(x.state)||!/^\d+$/.test(x.feeLamports)||
     !/^\d+$/.test(x.notionalLamports)||!Number.isSafeInteger(x.swapSlot)||
     x.swapSlot<1||!PUBKEY.test(x.payee))
    throw Error('LAP_FEE_JOURNAL_CORRUPT')
  return x
}
function assertPayout(x:LapFeePayoutIntent):LapFeePayoutIntent{
  if(x?.version!==1||!SESSION.test(x.sessionId)||!PUBKEY.test(x.wallet)||
     !PUBKEY.test(x.administrator)||!PUBKEY.test(x.payee)||
     !/^\d+$/.test(x.feeLamports)||!/^\d+$/.test(x.recoverableLamports)||
     !Array.isArray(x.swapSignatures)||!x.swapSignatures.every(s=>SIGNATURE.test(s))||
     !/^lapwallet_[0-9a-f]{40}$/.test(x.operationId)||
     !['prepared','paid'].includes(x.state))
    throw Error('LAP_FEE_PAYOUT_JOURNAL_CORRUPT')
  return x
}
export async function accrueFinalizedLapTradeFee(
  settled:LapSwapFeeInput,conn:Connection,sessionId:string,
):Promise<LapTradeFee>{
  safeSession(sessionId)
  if(!Number.isSafeInteger(settled.swapSlot)||settled.swapSlot<1||
     !Number.isSafeInteger(settled.networkFeeLamports)||
     settled.networkFeeLamports<0)
    throw Error('LAP_FEE_INVALID_SETTLED_TRADE')
  const owner=safePubkey(settled.owner),signature=settled.swapSignature
  const notional=settled.direction==='buy'?settled.inputAmountBaseUnits:
    grossSpotSellProceedsFromReceipt(
      settled.netSolDeltaLamports,String(settled.networkFeeLamports))
  const quote=quoteSpotTradeFee(settled.direction,notional)
  const payee=safePubkey(new PublicKey(swapConfig.PLATFORM_FEE_WALLET).toBase58())
  if(owner===payee)throw Error('LAP_FEE_SELF_COLLECTION_FORBIDDEN')
  const file=feeFile(signature)
  const expected:LapTradeFee={
    version:1,sessionId,owner,swapSignature:signature,
    swapSlot:settled.swapSlot,direction:settled.direction,
    notionalLamports:quote.notionalSolLamports,feeLamports:quote.feeLamports,
    payee,state:'accrued',createdAt:new Date().toISOString(),
  }
  const validate=(existing:LapTradeFee)=>{
    assertFee(existing)
    for(const k of ['sessionId','owner','swapSignature','swapSlot','direction',
      'notionalLamports','feeLamports','payee'] as const)
      if(existing[k]!==expected[k])throw Error('LAP_FEE_DUPLICATE_TRADE_CONFLICT')
    return existing
  }
  const prior=read<LapTradeFee>(file)
  if(prior)return validate(prior)
  // Finality must refer to the exact original trade, not a quote or broadcast.
  const statuses=await conn.getSignatureStatuses([signature],{searchTransactionHistory:true})
  const status=statuses.value?.[0]
  if(!status||status.confirmationStatus!=='finalized'||status.err!==null||
     status.slot!==settled.swapSlot)throw Error('LAP_FEE_SWAP_FINALITY_UNVERIFIED')
  try{createExclusive(file,expected)}
  catch(e:any){if(e?.code!=='EEXIST')throw e;return validate(assertFee(read<LapTradeFee>(file)!))}
  return expected
}
/** Every confirmed swap accrual, paid or outstanding, for restart-safe history.
 * This is the authoritative trade notional ledger, never a dashboard counter.
 */
export function listSessionLapTradeFees(sessionId:string):LapTradeFee[]{
  safeSession(sessionId)
  const entries:LapTradeFee[]=[]
  for(const name of fs.readdirSync(directory())){
    if(!/^[0-9a-f]{64}\\.json$/.test(name))continue
    const item=assertFee(read<LapTradeFee>(path.join(directory(),name))!)
    if(item.sessionId===sessionId)entries.push(item)
  }
  return entries.sort((a,b)=>a.swapSlot-b.swapSlot)
}
export function listOutstandingLapFees(
  sessionId:string,wallet:string,
):LapTradeFee[]{
  safeSession(sessionId);safePubkey(wallet)
  const entries:LapTradeFee[]=[]
  for(const name of fs.readdirSync(directory())){
    if(!/^[0-9a-f]{64}\.json$/.test(name))continue
    const item=assertFee(read<LapTradeFee>(path.join(directory(),name))!)
    if(item.sessionId===sessionId&&item.owner===wallet&&item.state==='accrued')
      entries.push(item)
  }
  entries.sort((a,b)=>a.swapSignature.localeCompare(b.swapSignature))
  return entries
}
export function sumOutstandingLapFees(sessionId:string,wallet:string):bigint{
  return listOutstandingLapFees(sessionId,wallet).reduce(
    (sum,item)=>sum+BigInt(item.feeLamports),0n)
}
export function readLapFeePayout(sessionId:string,wallet:string):LapFeePayoutIntent|null{
  const value=read<LapFeePayoutIntent>(payoutFile(sessionId,wallet))
  return value?assertPayout(value):null
}
export function prepareLapFeePayout(input:{
  sessionId:string;wallet:string;administrator:string;payee:string
  recoverableLamports:string
}):LapFeePayoutIntent{
  const sessionId=safeSession(input.sessionId)
  const wallet=safePubkey(input.wallet)
  safePubkey(input.administrator);safePubkey(input.payee)
  const file=payoutFile(sessionId,wallet)
  const old=readLapFeePayout(sessionId,wallet)
  if(old)return old
  const dues=listOutstandingLapFees(sessionId,wallet)
  if(!dues.length)throw Error('LAP_FEE_NO_UNPAID_TRADE')
  if(dues.some(x=>x.payee!==input.payee))throw Error('LAP_FEE_PAYEE_CHANGED')
  const amount=dues.reduce((s,x)=>s+BigInt(x.feeLamports),0n)
  const recoverable=BigInt(input.recoverableLamports)
  if(recoverable>MAX_SAFE||amount>MAX_SAFE||amount<=0n||amount>=recoverable)
    throw Error('LAP_FEE_INSUFFICIENT_RECOVERABLE_SOL')
  const signatures=dues.map(x=>x.swapSignature).sort()
  const operationId='lapwallet_'+createHash('sha256')
    .update(sessionId+'\0'+wallet+'\0'+signatures.join(',')).digest('hex').slice(0,40)
  const value:LapFeePayoutIntent={
    version:1,sessionId,wallet,administrator:input.administrator,
    payee:input.payee,feeLamports:amount.toString(),
    recoverableLamports:recoverable.toString(),
    swapSignatures:signatures,operationId,state:'prepared',
    createdAt:new Date().toISOString(),
  }
  try{createExclusive(file,value)}
  catch(e:any){if(e?.code!=='EEXIST')throw e;return assertPayout(read<LapFeePayoutIntent>(file)!)}
  return value
}
/** Caller verifies both instructions in original finalized atomic payout first. */
export function markLapFeePayoutPaid(intent:LapFeePayoutIntent,signature:string):void{
  if(!SIGNATURE.test(signature))throw Error('LAP_FEE_INVALID_PAYOUT_SIGNATURE')
  const file=payoutFile(intent.sessionId,intent.wallet)
  const saved=readLapFeePayout(intent.sessionId,intent.wallet)
  if(!saved||saved.operationId!==intent.operationId||
     saved.feeLamports!==intent.feeLamports||
     saved.recoverableLamports!==intent.recoverableLamports)
    throw Error('LAP_FEE_PAYOUT_IDENTITY_CHANGED')
  if(saved.state==='paid'&&saved.signature!==signature)
    throw Error('LAP_FEE_PAYOUT_SIGNATURE_CHANGED')
  const trades=saved.swapSignatures.map(swapSignature=>{
    const trade=assertFee(read<LapTradeFee>(feeFile(swapSignature))!)
    if(trade.sessionId!==saved.sessionId||trade.owner!==saved.wallet||
       trade.payee!==saved.payee ||
       (trade.state==='paid'&&trade.payoutSignature!==signature))
      throw Error('LAP_FEE_PAYOUT_TRADE_IDENTITY_CHANGED')
    return trade
  })
  const total=trades.reduce((s,t)=>s+BigInt(t.feeLamports),0n)
  if(total.toString()!==saved.feeLamports)
    throw Error('LAP_FEE_PAYOUT_TOTAL_MISMATCH')
  if(saved.state!=='paid')replaceAtomic(file,{
    ...saved,state:'paid',signature,paidAt:new Date().toISOString(),
  })
  // Crash-safe resume: once payout confirmation is durable, unfinished per-swap
  // marks may be repaired without a second transaction or second fee.
  for(const trade of trades){
    if(trade.state!=='paid')replaceAtomic(feeFile(trade.swapSignature),{
      ...trade,state:'paid',payoutSignature:signature,paidAt:new Date().toISOString(),
    })
  }
}
