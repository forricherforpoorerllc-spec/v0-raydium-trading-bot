/**
 * Durable per-swap SOL platform fee collection for independently authorized
 * owner spot orders. Never used as a transaction builder or route optimizer.
 *
 * A fee is NOT atomically committed with a Jupiter/DEX swap. A successful swap
 * followed by a failed/unknown fee transfer is reported as FEE_UNRESOLVED.
 * Exactly one collection attempt per finalized swap signature. On uncertainty
 * only reconcile the ORIGINAL custody signature; NEVER retry the transfer.
 */
import * as fs from 'fs';
import * as path from 'path';
import {createHash,randomBytes} from 'crypto';
import {Connection,Keypair,PublicKey,SystemProgram,Transaction} from '@solana/web3.js';
import {submitCustodyTransfer} from './custodySettlement';
import {listCustodyJournal} from './custodyJournal';
import {swapConfig} from './swapConfig';
import {quoteSpotTradeFee,grossSpotSellProceedsFromReceipt} from './spotTradeFeePolicy';

const SAFE_ID=/^[A-Za-z0-9_.-]{1,128}$/;
const MAX_SAFE=BigInt(Number.MAX_SAFE_INTEGER);
const FEE_NETWORK_RESERVE_LAMPORTS=30000n;
type FeeState='reserved'|'verified'|'unknown';
export interface SpotFeeRecord{
  version:1;swapSignature:string;owner:string;recipient:string;
  direction:'buy'|'sell';swapSlot:number;feeLamports:string;
  sessionId:string;purpose:string;state:FeeState;
  feeSignature?:string;createdAt:string;updatedAt:string;
}
export interface SettledSpotSwap{
  owner:string;direction:'buy'|'sell';swapSignature:string;swapSlot:number;
  inputAmountBaseUnits:string;netSolDeltaLamports:string;networkFeeLamports:number;
}
export interface SpotFeeCollectorDeps{
  submit?:typeof submitCustodyTransfer;
  readFeeTx?:typeof Connection.prototype.getParsedTransaction;
  getSolBalance?:typeof Connection.prototype.getBalance;
  getSwapStatus?:typeof Connection.prototype.getSignatureStatuses;
}
function storeDir():string{
  const dir=process.env.SPOT_TRADE_FEE_JOURNAL_DIR||
    path.join(process.env.SESSION_DIR||'', '.spot-trade-fees');
  if(!path.isAbsolute(dir)||dir.includes('..')||
     (!process.env.JEST_WORKER_ID&&(dir.startsWith('/tmp/')||
      dir.startsWith('/var/tmp/'))))
    throw Error('SPOT_FEE_PERSISTENT_ABSOLUTE_JOURNAL_REQUIRED');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  return dir;
}
function syncDir(dir:string):void{
  const fd=fs.openSync(dir,'r');
  try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
function filename(swapSignature:string):string{
  if(!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(swapSignature))
    throw Error('SPOT_FEE_INVALID_SWAP_SIGNATURE');
  return path.join(storeDir(),createHash('sha256').update(swapSignature).digest('hex')+'.json');
}
function existing(file:string):SpotFeeRecord{
  const r=JSON.parse(fs.readFileSync(file,'utf8')) as SpotFeeRecord;
  if(r.version!==1||r.swapSignature===undefined||
     !['reserved','verified','unknown'].includes(r.state)||
     !SAFE_ID.test(r.sessionId)||typeof r.purpose!=='string')
    throw Error('SPOT_FEE_LEDGER_INVALID');
  return r;
}
function update(file:string,record:SpotFeeRecord):void{
  const tmp=file+'.'+process.pid+'.'+randomBytes(6).toString('hex')+'.tmp';
  let fd:number|undefined;
  try{
    fd=fs.openSync(tmp,'wx',0o600);
    fs.writeFileSync(fd,JSON.stringify(record),'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);fd=undefined;
    fs.renameSync(tmp,file);
    syncDir(path.dirname(file));
  }finally{
    if(fd!==undefined)fs.closeSync(fd);
    try{fs.unlinkSync(tmp);}catch{}
  }
}
function reserve(file:string,record:SpotFeeRecord):void{
  const fd=fs.openSync(file,'wx',0o600);
  try{fs.writeFileSync(fd,JSON.stringify(record),'utf8');fs.fsyncSync(fd);}
  finally{fs.closeSync(fd);}
  syncDir(path.dirname(file));
}
function expectedIntent(x:SettledSpotSwap,signer:Keypair,sessionId:string):SpotFeeRecord{
  if(!x||x.owner!==signer.publicKey.toBase58()||!SAFE_ID.test(sessionId)||
     !Number.isSafeInteger(x.swapSlot)||x.swapSlot<=0||
     !Number.isSafeInteger(x.networkFeeLamports)||x.networkFeeLamports<0||
     (x.direction!=='buy'&&x.direction!=='sell'))
    throw Error('SPOT_FEE_INVALID_SETTLED_SWAP');
  const gross=x.direction==='buy'?x.inputAmountBaseUnits:
    grossSpotSellProceedsFromReceipt(
      x.netSolDeltaLamports,String(x.networkFeeLamports));
  const fee=quoteSpotTradeFee(x.direction,gross).feeLamports;
  if(BigInt(fee)>MAX_SAFE)throw Error('SPOT_FEE_EXCEEDS_SAFE_TRANSFER_AMOUNT');
  const recipient=new PublicKey(swapConfig.PLATFORM_FEE_WALLET).toBase58();
  if(recipient===x.owner)throw Error('SPOT_FEE_SELF_COLLECTION_FORBIDDEN');
  const purpose='spotfee_'+createHash('sha256').update(x.swapSignature).digest('hex').slice(0,32);
  const now=new Date().toISOString();
  return {version:1,swapSignature:x.swapSignature,owner:x.owner,recipient,
    direction:x.direction,swapSlot:x.swapSlot,feeLamports:fee,
    sessionId,purpose,state:'reserved',createdAt:now,updatedAt:now};
}
async function verifyFeeTransfer(
  conn:Connection,record:SpotFeeRecord,feeSignature:string,
  deps:SpotFeeCollectorDeps,
):Promise<boolean>{
  const read=deps.readFeeTx??conn.getParsedTransaction.bind(conn);
  const tx=await read(feeSignature,{commitment:'finalized',
    maxSupportedTransactionVersion:0});
  if(!tx||!tx.meta||tx.meta.err!==null||
     tx.transaction.signatures[0]!==feeSignature||
     !Number.isSafeInteger(tx.slot)||tx.slot<record.swapSlot)
    return false;
  // Our signed custody transaction contains exactly one native SOL transfer.
  // Reject additional instructions or a payer who is not the intended owner;
  // an unrelated transaction is never evidence the spot fee was collected.
  const message=tx.transaction.message;
  const payer=message.accountKeys[0];
  if(!payer||!payer.signer||payer.pubkey.toBase58()!==record.owner||
     message.instructions.length!==1)
    return false;
  const transfer=message.instructions[0];
  if(!('parsed' in transfer)||transfer.program!=='system'||
     (transfer.parsed as any)?.type!=='transfer')return false;
  const info=(transfer.parsed as any).info;
  return info?.source===record.owner&&info?.destination===record.recipient&&
    String(info?.lamports)===record.feeLamports;
}
function assertIdentity(a:SpotFeeRecord,b:SpotFeeRecord):void{
  if(a.version!==b.version||a.swapSignature!==b.swapSignature||
     a.owner!==b.owner||a.recipient!==b.recipient||
     a.direction!==b.direction||a.swapSlot!==b.swapSlot||
     a.feeLamports!==b.feeLamports||a.sessionId!==b.sessionId||
     a.purpose!==b.purpose)
    throw Error('SPOT_FEE_LEDGER_TRADE_IDENTITY_CONFLICT');
}
async function resolveOriginal(
  file:string,record:SpotFeeRecord,conn:Connection,
  deps:SpotFeeCollectorDeps,
):Promise<SpotFeeRecord>{
  const hits=listCustodyJournal(record.sessionId).filter(
    x=>x.purpose===record.purpose&&x.payer===record.owner);
  if(hits.length>1)throw Error('SPOT_FEE_MULTIPLE_CUSTODY_SIGNATURES');
  const signature=record.feeSignature||hits[0]?.signature;
  if(!signature)throw Error('SPOT_FEE_ORIGINAL_SIGNATURE_NOT_FOUND_NO_RETRY');
  if(!await verifyFeeTransfer(conn,record,signature,deps))
    throw Error('SPOT_FEE_ORIGINAL_RECEIPT_NOT_VERIFIED_NO_RETRY');
  const complete={...record,feeSignature:signature,state:'verified' as const,
    updatedAt:new Date().toISOString()};
  update(file,complete);
  return complete;
}
/**
 * A prior swap can be finalized while the subsequent fee transfer remains
 * unknown. Block NEW swaps from that wallet until the ORIGINAL receipt has
 * been reconciled. Never charge a second fee to cover an earlier unpaid one.
 */
export function assertNoPendingSpotFees(owner:string):void{
  if(new PublicKey(owner).toBase58()!==owner)
    throw Error('SPOT_FEE_INVALID_OWNER');
  const root=storeDir();
  for(const name of fs.readdirSync(root)){
    if(!name.endsWith('.json'))continue;
    const entry=existing(path.join(root,name));
    if(entry.owner===owner&&entry.state!=='verified')
      throw Error('SPOT_FEE_PREVIOUS_SWAP_UNRECONCILED_'+entry.swapSignature);
  }
}
/**
 * Read-only recovery gate. Before allowing a fresh authorized order, resolve
 * any prior pending fee by inspecting the original custody signature. The
 * collector NEVER prepares or broadcasts a second fee transfer here.
 */
export async function reconcilePendingSpotFeesForOwner(
  owner:string,conn:Connection,deps:SpotFeeCollectorDeps={},
):Promise<void>{
  if(new PublicKey(owner).toBase58()!==owner)
    throw Error('SPOT_FEE_INVALID_OWNER');
  const root=storeDir();
  for(const name of fs.readdirSync(root)){
    if(!name.endsWith('.json'))continue;
    const file=path.join(root,name),entry=existing(file);
    if(entry.owner!==owner||entry.state==='verified')continue;
    try{await resolveOriginal(file,entry,conn,deps);}
    catch{throw Error('SPOT_FEE_PREVIOUS_SWAP_UNRECONCILED_'+entry.swapSignature);}
  }
}
/** Never rebroadcast. Reconcile by the exact original signature only. */
export async function reconcileSpotTradeFee(
  swapSignature:string,conn:Connection,
  deps:SpotFeeCollectorDeps={},
):Promise<SpotFeeRecord>{
  const file=filename(swapSignature);
  const record=existing(file);
  if(record.state==='verified')return record;
  return resolveOriginal(file,record,conn,deps);
}
/** The caller must independently approve the fixed 50bps charge before
 * execution, and invoke this ONLY after a verified finalized swap receipt.
 */
export async function collectSpotTradeFee(
  settled:SettledSpotSwap,signer:Keypair,conn:Connection,
  sessionId:string,approvedFeeBps:50,
  deps:SpotFeeCollectorDeps={},
):Promise<SpotFeeRecord>{
  if(approvedFeeBps!==50)throw Error('SPOT_FEE_EXPLICIT_50_BPS_APPROVAL_REQUIRED');
  if(process.env.DRY_RUN==='true'||swapConfig.DRY_RUN)
    throw Error('SPOT_FEE_LIVE_COLLECTION_DISABLED_IN_DRY_RUN');
  const expected=expectedIntent(settled,signer,sessionId);
  const file=filename(settled.swapSignature);
  if(fs.existsSync(file)){
    const old=existing(file);
    assertIdentity(old,expected);
    if(old.state==='verified')return old;
    // An unknown transfer cannot be safely recreated, even after timeout.
    return resolveOriginal(file,old,conn,deps);
  }
  // Finality verification is read-only and cannot send funds.
  // Do not strand a never-submitted fee reservation when a stale RPC reports
  // an unfinalized or mismatched swap. The signed swap's own durable trade
  // journal remains authoritative while its outcome is investigated.
  const statusFn=deps.getSwapStatus??conn.getSignatureStatuses.bind(conn);
  const statuses=await statusFn([settled.swapSignature],{
    searchTransactionHistory:true,
  });
  const status=statuses.value[0];
  if(!status||status.confirmationStatus!=='finalized'||
     status.err!==null||status.slot!==settled.swapSlot)
    throw Error('SPOT_FEE_SWAP_FINALITY_NOT_VERIFIED');
  // Reservation still precedes ALL fee signing/broadcast; after reservation
  // every ambiguous outcome remains durable and must be reconciled.
  reserve(file,expected);
  try{
    const balanceFn=deps.getSolBalance??conn.getBalance.bind(conn);
    const balance=BigInt(await balanceFn(signer.publicKey,'finalized'));
    if(balance<BigInt(expected.feeLamports)+FEE_NETWORK_RESERVE_LAMPORTS)
      throw Error('SPOT_FEE_POST_SWAP_SOL_INSUFFICIENT_RECONCILE');
    const tx=new Transaction().add(SystemProgram.transfer({
      fromPubkey:signer.publicKey,toPubkey:new PublicKey(expected.recipient),
      lamports:Number(expected.feeLamports),
    }));
    const submitted=await (deps.submit??submitCustodyTransfer)(
      conn,tx,signer,[],{
        sessionId:expected.sessionId,purpose:expected.purpose,
        timeoutMs:60000,
      });
    const pending={...expected,state:'unknown' as const,
      feeSignature:submitted,updatedAt:new Date().toISOString()};
    update(file,pending);
    if(!await verifyFeeTransfer(conn,pending,submitted,deps))
      throw Error('SPOT_FEE_FINALIZED_TRANSFER_DETAILS_UNVERIFIED');
    const final={...pending,state:'verified' as const,updatedAt:new Date().toISOString()};
    update(file,final);
    return final;
  }catch(error){
    // If the custody transfer was signed/broadcast and RPC timed out, the
    // exact original signature is in the durable custody journal. NEVER retry.
    const current=existing(file);
    if(current.state!=='verified')update(file,{...current,state:'unknown',
      updatedAt:new Date().toISOString()});
    throw Error('SPOT_FEE_UNRESOLVED_NO_RESUBMISSION_SWAP_'+
      settled.swapSignature+': '+(error instanceof Error?error.message:String(error))
        .replace(/https?:\/\/\S+/g,'[RPC URL hidden]').slice(0,200));
  }
}
