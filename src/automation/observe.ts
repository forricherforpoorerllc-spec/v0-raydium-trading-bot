/** Bounded, key-free observation entrypoint for live and archived QA. */
import {Connection} from '@solana/web3.js';
import {classifyCopySignal} from './copySignal';
import {watchWalletSwaps,watchNewCpmmPools} from './watchers';
import {prepareCpmmExit} from './sniperPlan';

async function main(){
  const args=process.argv.slice(2);
  const value=(name:string)=>args[args.indexOf(name)+1];
  const mode=value('--mode');
  const rpc=process.env.RPC_URL;
  if(!rpc||new URL(rpc).protocol!=='https:')throw Error('READONLY_RPC_REQUIRED');
  const conn=new Connection(rpc,{commitment:'confirmed',disableRetryOnRateLimit:true});
  // Enforce no-send even if a future dependency accidentally calls a sender.
  for(const method of ['sendRawTransaction','sendTransaction','sendEncodedTransaction'] as const)
    (conn as any)[method]=()=>{throw Error('AUTOMATION_OBSERVER_NO_BROADCAST')};
  if(mode==='copy-replay'){
    const signature=value('--signature'),source=value('--source');
    if(!signature||!source)throw Error('COPY_REPLAY_ARGUMENTS_REQUIRED');
    const tx=await conn.getParsedTransaction(signature,{
      commitment:'finalized',maxSupportedTransactionVersion:0});
    const signal=classifyCopySignal(tx,source);
    console.log('COPY_REPLAY_RESULT='+JSON.stringify({matched:!!signal,
      ...(signal?{direction:signal.direction,mint:signal.mint,slot:signal.slot,
        sourceTokenDelta:signal.sourceTokenDelta}:{}),noTransactionSubmitted:true}));
    if(!signal)process.exitCode=2;
    return;
  }
  if(mode==='sniper-exit-replay'){
    const pool=value('--pool'),mint=value('--mint'),owner=value('--owner');
    const amount=value('--amount');
    if(!pool||!mint||!owner||!amount)throw Error('SNIPER_REPLAY_ARGUMENTS_REQUIRED');
    const plan=await prepareCpmmExit(conn,pool,mint,owner,amount);
    console.log('SNIPER_EXIT_REPLAY_RESULT='+JSON.stringify({
      pool,venue:plan.selectedVenue,direction:plan.request.direction,
      mint:plan.request.tokenMint,decimals:plan.request.tokenDecimals,
      noTransactionSubmitted:true}));
    return;
  }
  const seconds=Number(value('--seconds'));
  if(!Number.isSafeInteger(seconds)||seconds<1||seconds>300)
    throw Error('OBSERVER_DURATION_OUT_OF_RANGE');
  let matched=0,refused=0;
  let slotEvents=0;
  const onError=(e:unknown)=>{
    refused++;
    console.log('SIGNAL_REFUSED='+JSON.stringify({reason:e instanceof Error?e.message.slice(0,100):'unknown'}));
  };
  const watcher=mode==='copy-live'
    ?watchWalletSwaps(conn,value('--source'),signal=>{
      matched++;console.log('COPY_SIGNAL='+JSON.stringify({signature:signal.signature,
        direction:signal.direction,mint:signal.mint,slot:signal.slot}));
    },onError)
    :mode==='sniper-cpmm-live'
      ?watchNewCpmmPools(conn,signal=>{
        matched++;console.log('FRESH_CPMM_SIGNAL='+JSON.stringify(signal));
      },onError)
      :null;
  if(!watcher)throw Error('OBSERVER_MODE_UNSUPPORTED');
  const heartbeat=conn.onSlotChange(()=>{slotEvents++});
  try{await new Promise(resolve=>setTimeout(resolve,seconds*1000))}
  finally{await watcher.stop();await conn.removeSlotChangeListener(heartbeat)}
  console.log('OBSERVER_RESULT='+JSON.stringify({mode,seconds,matched,refused,slotEvents,
    noTransactionSubmitted:true}));
  if(slotEvents===0)process.exitCode=2;
}
main().catch(e=>{console.error('OBSERVER_FAILED '+(e instanceof Error?e.message:'unknown'));
  process.exitCode=2});
