/** Dedicated process; a web request never holds open while a trade is running. */
import * as path from 'path';
import * as fs from 'fs';
import {Connection} from '@solana/web3.js';
import {watchWalletSwaps,watchNewCpmmPools,SignalWatcher} from './watchers';
import {executeCopySignal} from './copyExecution';
import {executeSniperCycle} from './sniperExecution';
import {assertRecoveryPersistentMount} from '../../lib/recovery-storage';
import {automationSigner,listAutomationSessions,readAutomationSession,
  updateAutomationSession,AutomationSession} from './sessionStore';

async function main(){
  if(process.env.AUTOMATION_LIVE_ENABLED!=='true'||process.env.DRY_RUN==='true')
    throw Error('AUTOMATION_WORKER_DISABLED');
  assertRecoveryPersistentMount();
  if(!process.env.SESSION_DIR||!process.env.RPC_URL||
     new URL(process.env.RPC_URL).protocol!=='https:')
    throw Error('AUTOMATION_WORKER_CONFIGURATION_INVALID');
  process.env.AUTOMATION_JOURNAL_DIR=path.join(process.env.SESSION_DIR,
    '.automation-journal');
  const conn=new Connection(process.env.RPC_URL,'confirmed');
  type Running={watcher:SignalWatcher<any>;busy:boolean};
  const active=new Map<string,Running>();
  let lastSlot=Date.now();
  const heartbeat=conn.onSlotChange(()=>{lastSlot=Date.now()});
  function blocked(id:string){
    updateAutomationSession(id,'blocked','Manual receipt reconciliation required');
    const current=active.get(id);
    if(current){active.delete(id);void current.watcher.stop().catch(()=>{})}
  }
  function launch(s:AutomationSession){
    const signer=automationSigner(s);
    let busy=false;
    const failed=(error:unknown)=>{
      if(error&&typeof error==='object'&&
         (error as {noBroadcastProven?:unknown}).noBroadcastProven===true){
        updateAutomationSession(s.id,'active','Signal skipped before broadcast');
      }else blocked(s.id);
    };
    const watcher=s.mode==='copy'
      ?watchWalletSwaps(conn,s.source!,async signal=>{
        if(busy||readAutomationSession(s.id).status!=='active')return;
        busy=true;
        try{
          const result=await executeCopySignal(signal,{
            owner:s.owner,source:s.source!,sessionId:s.id,
            ownerConsent:true,approvedFeeBps:50,
            maxBuyLamports:s.maxBuyLamports,
            maxTotalPrincipalLamports:s.maxTotalPrincipalLamports,
            maxBuys:s.maxBuys,expiresAt:s.expiresAt},signer,conn);
          updateAutomationSession(s.id,'active','Finalized '+result.signature);
        }catch(error){failed(error)}finally{busy=false}
      },failed)
      :watchNewCpmmPools(conn,async signal=>{
        if(busy||readAutomationSession(s.id).status!=='active')return;
        busy=true;
        if(updateAutomationSession(s.id,'executing',
          'Buy and timed exit in progress').status!=='executing'){
          busy=false;return;
        }
        try{
          const result=await executeSniperCycle(signal,{
            owner:s.owner,sessionId:s.id,ownerConsent:true,
            approvedFeeBps:50,buyLamports:s.maxBuyLamports,
            holdMs:s.holdMs,expiresAt:s.expiresAt},signer,conn);
          updateAutomationSession(s.id,'completed','Finalized '+result.exitSignature);
        }catch(error){blocked(s.id)}finally{busy=false}
      },failed);
    active.set(s.id,{watcher,get busy(){return busy}});
  }
  async function scan(){
    if(Date.now()-lastSlot>30_000){
      for(const id of active.keys())blocked(id);
      return;
    }
    for(const s of listAutomationSessions()){
      if(s.expiresAt<=Date.now()&&s.status==='active'){
        updateAutomationSession(s.id,'stopping','Authorization expired');
      }
      const current=readAutomationSession(s.id);
      if(current.status==='stopping'){
        const item=active.get(s.id);
        if(item&&!item.busy){active.delete(s.id);await item.watcher.stop()}
        if(!item||!item.busy)updateAutomationSession(s.id,'stopped');
      }else if(current.status==='active'&&!active.has(s.id)){
        if(fs.existsSync(path.join(process.env.AUTOMATION_JOURNAL_DIR!,
          'owner-'+s.owner+'.lock'))){blocked(s.id);continue}
        try{launch(current)}catch{blocked(s.id)}
      }else if(current.status==='executing'&&!active.has(s.id)){
        // A previous process died during a buy/exit; no automatic replay.
        blocked(s.id);
      }else if(['blocked','completed','stopped'].includes(current.status)){
        const item=active.get(s.id);
        if(item&&!item.busy){active.delete(s.id);await item.watcher.stop()}
      }
    }
  }
  const timer=setInterval(()=>void scan().catch(()=>{
    for(const id of active.keys())blocked(id);
  }),2000);
  await scan();
  const shutdown=async()=>{
    clearInterval(timer);
    await Promise.all([...active.values()].map(x=>x.watcher.stop().catch(()=>{})));
    await conn.removeSlotChangeListener(heartbeat).catch(()=>{});
  };
  process.once('SIGTERM',()=>{void shutdown().finally(()=>process.exit(0))});
  process.once('SIGINT',()=>{void shutdown().finally(()=>process.exit(0))});
}
main().catch(()=>{console.error('[automation] worker startup failed');process.exitCode=1});
