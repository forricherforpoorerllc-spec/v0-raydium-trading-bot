/** One explicitly authorized CPMM buy and one timed exit, on the existing spot rail. */
import {Connection,Keypair} from '@solana/web3.js';
import {executeApprovedUnifiedSpotPlan} from '../unifiedSpotRouter';
import {FreshCpmmSignal} from './cpmmSignal';
import {prepareFreshCpmmBuy,prepareCpmmExit} from './sniperPlan';
import {claimSignal,markSignal,readSignal,recordSniperBuy,withAutomationOwnerLock} from './signalJournal';

export type SniperAuthorization={owner:string;sessionId:string;ownerConsent:true;
  approvedFeeBps:50;buyLamports:string;holdMs:number;expiresAt:number};

export async function executeSniperCycle(signal:FreshCpmmSignal,
  authorization:SniperAuthorization,signer:Keypair,conn:Connection,
  deps:{prepareBuy?:typeof prepareFreshCpmmBuy;prepareExit?:typeof prepareCpmmExit;
    execute?:typeof executeApprovedUnifiedSpotPlan;wait?:(ms:number)=>Promise<void>;
    now?:()=>number}={}):Promise<{buySignature:string;exitSignature:string;mint:string}>{
  const now=(deps.now??Date.now)();
  if(process.env.AUTOMATION_LIVE_ENABLED!=='true'||process.env.DRY_RUN==='true')
    throw Error('SNIPER_LIVE_EXECUTION_DISABLED_NO_SEND');
  if(authorization.ownerConsent!==true||authorization.approvedFeeBps!==50||
     authorization.owner!==signer.publicKey.toBase58()||
     !/^[A-Za-z0-9_.-]{1,128}$/.test(authorization.sessionId)||
     !/^[1-9][0-9]*$/.test(authorization.buyLamports)||
     BigInt(authorization.buyLamports)<10_000n||
     BigInt(authorization.buyLamports)>5_000_000n||
     !Number.isInteger(authorization.holdMs)||authorization.holdMs<0||
     authorization.holdMs>180_000||
     !Number.isSafeInteger(authorization.expiresAt)||
     authorization.expiresAt<=now||authorization.expiresAt>now+24*60*60*1000||
     !signal.noTransactionSubmitted||!Number.isSafeInteger(signal.verifiedAt)||
     now-signal.verifiedAt>3000||now<signal.verifiedAt-500)
    throw Error('SNIPER_AUTHORIZATION_INVALID_NO_SEND');
  return withAutomationOwnerLock(authorization.owner,async()=>{
    let entry:ReturnType<typeof claimSignal>;
    try{entry=claimSignal({sourceSignature:signal.creationSignature,
      strategy:'sniper',owner:authorization.owner,mint:signal.mint})}
    catch(error){
      if((error as NodeJS.ErrnoException)?.code==='EEXIST'){
        const duplicate=Error('SNIPER_POOL_ALREADY_HANDLED_NO_SEND') as Error &
          {noBroadcastProven:boolean};duplicate.noBroadcastProven=true;throw duplicate;
      }
      throw error;
    }
    let dispatchStarted=false;
    try{
      const buy=await (deps.prepareBuy??prepareFreshCpmmBuy)(conn,signal.pool,
        signal.observedSlot,authorization.owner,authorization.buyLamports);
      if(buy.request.tokenMint!==signal.mint||buy.request.owner!==authorization.owner||
         buy.request.direction!=='buy'||buy.request.inputAmountBaseUnits!==authorization.buyLamports)
        throw Error('SNIPER_BUY_INTENT_CHANGED_NO_SEND');
      const fee={approvedFeeBps:50 as const,sessionId:authorization.sessionId};
      dispatchStarted=true;
      const purchased=await (deps.execute??executeApprovedUnifiedSpotPlan)(
        buy,signer,conn,fee);
      if(purchased.receipt.direction!=='buy'||
         purchased.receipt.tokenDeltaBaseUnits==='0'||
         BigInt(purchased.receipt.tokenDeltaBaseUnits)<=0n||
         purchased.platformFee.rateBps!==50||!purchased.platformFee.signature)
        throw Error('SNIPER_BUY_RECEIPT_UNVERIFIED');
      const bought=recordSniperBuy(entry,purchased.receipt.signature,
        purchased.receipt.tokenDeltaBaseUnits,signal.pool);
      await (deps.wait??(ms=>new Promise<void>(resolve=>setTimeout(resolve,ms))))(
        authorization.holdMs);
      const exit=await (deps.prepareExit??prepareCpmmExit)(conn,signal.pool,
        signal.mint,authorization.owner,bought.buyAmountUnits!);
      if(exit.request.owner!==authorization.owner||
         exit.request.tokenMint!==signal.mint||exit.request.direction!=='sell'||
         exit.request.inputAmountBaseUnits!==bought.buyAmountUnits)
        throw Error('SNIPER_EXIT_INTENT_CHANGED_NO_SEND');
      const sold=await (deps.execute??executeApprovedUnifiedSpotPlan)(
        exit,signer,conn,fee);
      if(sold.receipt.direction!=='sell'||
         BigInt(sold.receipt.tokenDeltaBaseUnits)>=0n||
         sold.platformFee.rateBps!==50||!sold.platformFee.signature)
        throw Error('SNIPER_EXIT_RECEIPT_UNVERIFIED');
      markSignal(entry,'finalized',{tradeSignature:sold.receipt.signature});
      return {buySignature:bought.buySignature!,
        exitSignature:sold.receipt.signature,mint:signal.mint};
    }catch(error){
      if(!dispatchStarted||error&&typeof error==='object'&&
         (error as {noBroadcastProven?:unknown}).noBroadcastProven===true&&
         !readBuyRecorded(entry)){
        markSignal(entry,'skipped-no-send',{reason:error instanceof Error?error.message:'unknown'});
        const safe=error instanceof Error?error:Error('SNIPER_PREFLIGHT_FAILED_NO_SEND');
        (safe as Error & {noBroadcastProven:boolean}).noBroadcastProven=true;
        throw safe;
      }
      // The buy, the exit, or the fee transfer may already have broadcast.
      // A crash also leaves the owner lock. Never repeat without reconciliation.
      markSignal(entry,'unknown',{reason:error instanceof Error?error.message:'unknown'});
      throw error;
    }
  });
}
function readBuyRecorded(entry:ReturnType<typeof claimSignal>):boolean{
  return !!readSignal(entry)?.buySignature;
}
