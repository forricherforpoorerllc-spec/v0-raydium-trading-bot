/**
 * Finalized settlement verifier for a standalone token -> SOL Jupiter sell.
 * Buy (SOL -> token) uses jupiterReceipt.ts unchanged.
 * Neither result authorizes retry. Only the original transaction message,
 * signer, owned token debit, and native-SOL credit can satisfy settlement.
 */
import {Connection,PublicKey,VersionedTransaction} from '@solana/web3.js';
import bs58 from 'bs58';
import type {JupiterPreparedSpotOrder} from './jupiterOrder';
import type {JupiterReceiptResult} from './jupiterReceipt';
import {JUPITER_SOL_MINT} from './jupiterQuote';
type Rpc=Pick<Connection,'getSignatureStatuses'|'getTransaction'>;
export interface SellSettlementPolicy{
  signature:string;
  maxInputTokenBaseUnits:string;
  minNetSolCreditLamports:string;
}
const U64=(1n<<64n)-1n;
function units(x:unknown,label:string,zero=false):bigint {
  if(typeof x!=='string'||!(zero?/^(0|[1-9][0-9]*)$/:/^[1-9][0-9]*$/).test(x))
    throw Error('JUPITER_SELL_INVALID_'+label);
  const n=BigInt(x);if(n>U64)throw Error('JUPITER_SELL_INVALID_'+label);
  return n;
}
function pending(signature:string,reason:string,slot:number|null=null):JupiterReceiptResult{
  return {kind:'pending-or-unknown',reason,signature,finalizedSlot:slot,
    tokenIncreaseBaseUnits:null,netSolDebitLamports:null,networkFeeLamports:null,
    safeToResubmit:false,verifiedExactPreparedMessage:false};
}
function ownedTokenTotal(rows:any[],owner:string,mint:string):{total:bigint;proved:boolean}{
  let total=0n,proved=false;
  const ids=new Set<number>();
  for(const row of rows){
    if(row.mint!==mint)continue;
    if(!Number.isSafeInteger(row.accountIndex)||row.accountIndex<0 ||
       (row.owner!==undefined&&typeof row.owner!=='string'))throw Error('BAD_ACCOUNT');
    if(row.owner==null)throw Error('UNKNOWN_OWNER');
    if(row.owner!==owner)continue;
    if(ids.has(row.accountIndex))throw Error('DUPLICATE_ACCOUNT');
    ids.add(row.accountIndex);proved=true;
    total+=units(row.uiTokenAmount?.amount,'TOKEN_AMOUNT',true);
  }
  return {total,proved};
}
export async function reconcileFinalizedJupiterSell(
  rpc:Rpc,order:JupiterPreparedSpotOrder,policy:SellSettlementPolicy,
):Promise<JupiterReceiptResult>{
  if(order.source!=='jupiter-v2-unexecuted-order'||
      order.readyForAutomaticExecution!==false||order.signed!==false||
      order.broadcast!==false||order.outputMint!==JUPITER_SOL_MINT||
      order.inputMint===order.outputMint||
      order.feePayer!==order.taker||order.requiredSigners.length!==1||
      order.requiredSigners[0]!==order.taker)throw Error('JUPITER_SELL_UNSUPPORTED_ORDER');
  const maximum=units(policy.maxInputTokenBaseUnits,'INPUT_CAP');
  const minimum=units(policy.minNetSolCreditLamports,'MIN_OUTPUT');
  if(units(order.inputAmountBaseUnits,'ORDER_INPUT')>maximum)
    throw Error('JUPITER_SELL_CAP_BELOW_QUOTED_INPUT');
  let sig:Uint8Array;
  try {sig=bs58.decode(policy.signature);}catch {throw Error('JUPITER_SELL_BAD_SIGNATURE');}
  if(sig.length!==64)throw Error('JUPITER_SELL_BAD_SIGNATURE');
  let original:VersionedTransaction;
  try {
    original=VersionedTransaction.deserialize(Buffer.from(order.transactionBase64,'base64'));
    if(original.version!==0)throw Error();
  } catch {throw Error('JUPITER_SELL_BAD_ORDER_TRANSACTION');}
  let statuses:Awaited<ReturnType<Connection['getSignatureStatuses']>>;
  try{statuses=await rpc.getSignatureStatuses([policy.signature],{searchTransactionHistory:true});}
  catch{throw Error('JUPITER_SELL_STATUS_RPC_UNAVAILABLE');}
  const state=statuses?.value?.[0];
  if(!state)return pending(policy.signature,'SIGNATURE_NOT_FOUND');
  if(state.confirmationStatus!=='finalized')return pending(policy.signature,'SIGNATURE_NOT_FINALIZED');
  if(!Number.isSafeInteger(state.slot)||state.slot<1)
    return pending(policy.signature,'INVALID_FINALIZED_SLOT');
  let rec:Awaited<ReturnType<Connection['getTransaction']>>;
  try{rec=await rpc.getTransaction(policy.signature,{commitment:'finalized',
    maxSupportedTransactionVersion:0});}
  catch{throw Error('JUPITER_SELL_TX_RPC_UNAVAILABLE');}
  if(!rec?.meta||!rec.transaction)
    return pending(policy.signature,'FINALIZED_META_UNAVAILABLE',state.slot);
  if(rec.version!==0||rec.slot!==state.slot||
      rec.transaction.signatures[0]!==policy.signature||
      rec.transaction.message.staticAccountKeys?.[0]?.toBase58()!==order.taker||
      !Buffer.from(rec.transaction.message.serialize())
        .equals(Buffer.from(original.message.serialize()))) {
    return pending(policy.signature,'FINALIZED_ORIGINAL_MESSAGE_MISMATCH',state.slot);
  }
  if(state.err||rec.meta.err)return {
    kind:'finalized-execution-failed',reason:'CHAIN_EXECUTION_FAILED',
    signature:policy.signature,finalizedSlot:state.slot,
    tokenIncreaseBaseUnits:null,netSolDebitLamports:null,
    networkFeeLamports:String(rec.meta.fee),safeToResubmit:false,
    verifiedExactPreparedMessage:true,
  };
  const meta=rec.meta;
  if(!Array.isArray(meta.preBalances)||!Array.isArray(meta.postBalances)||
      !Number.isSafeInteger(meta.preBalances[0])||!Number.isSafeInteger(meta.postBalances[0])||
      meta.preBalances[0]<0||meta.postBalances[0]<0||
      !Number.isSafeInteger(meta.fee)||meta.fee<0||
      !Array.isArray(meta.preTokenBalances)||!Array.isArray(meta.postTokenBalances)) {
    return pending(policy.signature,'FINALIZED_BALANCE_METADATA_MISSING',state.slot);
  }
  let pre,post;
  try {
    pre=ownedTokenTotal(meta.preTokenBalances,order.taker,order.inputMint);
    post=ownedTokenTotal(meta.postTokenBalances,order.taker,order.inputMint);
  }catch {return pending(policy.signature,'FINALIZED_TOKEN_METADATA_UNVERIFIABLE',state.slot);}
  if(!pre.proved && !post.proved)
    return pending(policy.signature,'INPUT_TOKEN_OWNER_NOT_PROVEN',state.slot);
  const tokenSpent=pre.total-post.total;
  const solGained=BigInt(meta.postBalances[0])-BigInt(meta.preBalances[0]);
  const verified={
    signature:policy.signature,finalizedSlot:state.slot,
    tokenIncreaseBaseUnits:(-tokenSpent).toString(),
    netSolDebitLamports:(-solGained).toString(),
    networkFeeLamports:String(meta.fee),safeToResubmit:false as const,
    verifiedExactPreparedMessage:true,
  };
  if(tokenSpent<=0n||tokenSpent>maximum)return {
    kind:'finalized-policy-violation',reason:'TOKEN_DEBIT_OUTSIDE_LIMIT',...verified};
  if(solGained<minimum)return {
    kind:'finalized-policy-violation',reason:'NET_SOL_CREDIT_BELOW_MINIMUM',...verified};
  return {kind:'finalized-verified',reason:'EXACT_MESSAGE_AND_SELL_BALANCES_RECONCILED',...verified};
}
