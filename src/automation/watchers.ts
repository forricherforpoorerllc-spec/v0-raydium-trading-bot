/** Live signal intake. It has no key, signer, quote or transaction transport. */
import {Connection,PublicKey} from '@solana/web3.js';
import {CpmmPoolInfoLayout,CREATE_CPMM_POOL_PROGRAM} from '@raydium-io/raydium-sdk-v2';
import {classifyCopySignal,CopySignal} from './copySignal';
import {verifyFreshCpmmSignal,FreshCpmmSignal} from './cpmmSignal';

export interface SignalWatcher<T>{subscriptionId:number;stop:()=>Promise<void>;}
const MAX_SEEN=512;
function remember(seen:Set<string>,key:string):boolean{
  if(seen.has(key))return false;
  seen.add(key);
  if(seen.size>MAX_SEEN)seen.delete(seen.values().next().value!);
  return true;
}

export function watchWalletSwaps(
  conn:Connection,source:string,onSignal:(signal:CopySignal)=>Promise<void>|void,
  onError:(error:unknown)=>void,
):SignalWatcher<CopySignal>{
  const owner=new PublicKey(source);
  if(owner.toBase58()!==source)throw Error('COPY_WATCH_NONCANONICAL_WALLET');
  let stopped=false;
  const seen=new Set<string>();
  const subscriptionId=conn.onLogs(owner,(event)=>{
    if(stopped||event.err||!remember(seen,event.signature))return;
    void (async()=>{
      const tx=await conn.getParsedTransaction(event.signature,{
        commitment:'finalized',maxSupportedTransactionVersion:0,
      });
      if(stopped)return;
      const signal=classifyCopySignal(tx,source);
      if(signal)await onSignal(signal);
    })().catch(onError);
  },'finalized');
  return {subscriptionId,stop:async()=>{
    if(stopped)return;stopped=true;await conn.removeOnLogsListener(subscriptionId);
  }};
}

export function watchNewCpmmPools(
  conn:Connection,onSignal:(signal:FreshCpmmSignal)=>Promise<void>|void,
  onError:(error:unknown)=>void,
):SignalWatcher<FreshCpmmSignal>{
  let stopped=false;
  const seen=new Set<string>();
  const subscriptionId=conn.onProgramAccountChange(CREATE_CPMM_POOL_PROGRAM,
    (event,context)=>{
      if(stopped||!remember(seen,event.accountId.toBase58()))return;
      void (async()=>{
        const proof=await verifyFreshCpmmSignal(
          conn,event.accountId.toBase58(),context.slot);
        if(!stopped)await onSignal(proof);
      })().catch(onError);
    },'confirmed',[{dataSize:CpmmPoolInfoLayout.span}]);
  return {subscriptionId,stop:async()=>{
    if(stopped)return;stopped=true;
    await conn.removeProgramAccountChangeListener(subscriptionId);
  }};
}
