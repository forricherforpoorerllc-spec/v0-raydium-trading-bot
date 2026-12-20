/** Opt-in copy execution; every spend goes through the finalized spot/fee path. */
import {Connection,Keypair,PublicKey} from '@solana/web3.js';
import {readCustodyTokenInventory} from '../custodyInventory';
import {executeApprovedUnifiedSpotOrder} from '../unifiedSpotRouter';
import {CopySignal,planCopyIntent} from './copySignal';
import {claimSignal,markSignal,readCopyInventory,recordCopyInventory,
  reserveCopyPrincipal,withAutomationOwnerLock} from './signalJournal';

export type CopyAuthorization={
  owner:string;source:string;sessionId:string;approvedFeeBps:50;
  maxBuyLamports:string;maxTotalPrincipalLamports:string;maxBuys:number;
  expiresAt:number;ownerConsent:true;
};
export async function executeCopySignal(
  signal:CopySignal,authorization:CopyAuthorization,signer:Keypair,conn:Connection,
  deps:{inventory?:typeof readCustodyTokenInventory;
    execute?:typeof executeApprovedUnifiedSpotOrder;now?:()=>number}={},
):Promise<{signature:string;feeSignature:string;sourceSignature:string}>{
  const now=(deps.now??Date.now)();
  if(process.env.AUTOMATION_LIVE_ENABLED!=='true'||process.env.DRY_RUN==='true')
    throw Error('COPY_LIVE_EXECUTION_DISABLED_NO_SEND');
  if(authorization.ownerConsent!==true||authorization.approvedFeeBps!==50||
     authorization.owner!==signer.publicKey.toBase58()||
     authorization.source!==signal.source||
     authorization.source===authorization.owner||
     !Number.isSafeInteger(authorization.expiresAt)||authorization.expiresAt<=now||
     authorization.expiresAt>now+24*60*60*1000||
     !/^[A-Za-z0-9_.-]{1,128}$/.test(authorization.sessionId)||
     !/^[1-9][0-9]*$/.test(authorization.maxBuyLamports))
    throw Error('COPY_AUTHORIZATION_INVALID_NO_SEND');
  if(!/^[1-9][0-9]*$/.test(authorization.maxTotalPrincipalLamports)||
     BigInt(authorization.maxTotalPrincipalLamports)>5_000_000_000n||
     BigInt(authorization.maxBuyLamports)>BigInt(authorization.maxTotalPrincipalLamports)||
     !Number.isInteger(authorization.maxBuys)||authorization.maxBuys<1||
     authorization.maxBuys>100)
    throw Error('COPY_AUTHORIZATION_BUDGET_INVALID_NO_SEND');
  return withAutomationOwnerLock(authorization.owner,async()=>{
    let entry:ReturnType<typeof claimSignal>;
    try{entry=claimSignal({sourceSignature:signal.signature,strategy:'copy',
      owner:authorization.owner,mint:signal.mint})}
    catch(error){
      if((error as NodeJS.ErrnoException)?.code==='EEXIST'){
        const duplicate=Error('COPY_SIGNAL_ALREADY_HANDLED_NO_SEND') as Error &
          {noBroadcastProven:boolean};
        duplicate.noBroadcastProven=true;throw duplicate;
      }
      throw error;
    }
    let dispatchStarted=false;
    try{
      let owned=0n;
      if(signal.direction==='sell'){
        const accounts=await (deps.inventory??readCustodyTokenInventory)(
          conn,new PublicKey(authorization.owner));
        const matching=accounts.filter(a=>a.mint.toBase58()===signal.mint);
        if(matching.some(a=>a.isFrozen))throw Error('COPY_SELL_FROZEN_NO_SEND');
        const wallet=matching.reduce((sum,a)=>sum+a.amount,0n);
        const session=readCopyInventory(authorization.owner,
          authorization.sessionId,signal.mint);
        owned=wallet<session?wallet:session;
      }
      const intent=planCopyIntent(signal,owned,{
        maxBuyLamports:BigInt(authorization.maxBuyLamports),
        maxSignalAgeMs:15000},now);
      if(intent.direction==='buy')reserveCopyPrincipal(authorization.owner,
        authorization.sessionId,BigInt(intent.inputAmountBaseUnits),
        BigInt(authorization.maxTotalPrincipalLamports),authorization.maxBuys);
      dispatchStarted=true;
      const result=await (deps.execute??executeApprovedUnifiedSpotOrder)({
        owner:authorization.owner,tokenMint:intent.mint,direction:intent.direction,
        inputAmountBaseUnits:intent.inputAmountBaseUnits,tokenDecimals:intent.tokenDecimals,
      },signer,conn,{approvedFeeBps:50,sessionId:authorization.sessionId});
      if(result.receipt.direction!==intent.direction||
         typeof result.receipt.signature!=='string'||
         typeof result.receipt.tokenDeltaBaseUnits!=='string'||
         result.platformFee.rateBps!==50||
         !result.platformFee.signature)
        throw Error('COPY_FINAL_RECEIPT_OR_FEE_UNVERIFIED');
      const delta=BigInt(result.receipt.tokenDeltaBaseUnits);
      if(intent.direction==='buy'&&delta<=0n||
         intent.direction==='sell'&&
         (delta>=0n||-delta>BigInt(intent.inputAmountBaseUnits)))
        throw Error('COPY_FINAL_TOKEN_DELTA_UNVERIFIED');
      recordCopyInventory(authorization.owner,authorization.sessionId,
        signal.mint,delta);
      markSignal(entry,'finalized',{tradeSignature:result.receipt.signature});
      return {signature:result.receipt.signature,
        feeSignature:result.platformFee.signature,sourceSignature:signal.signature};
    }catch(error){
      if(!dispatchStarted||error&&typeof error==='object'&&
         (error as {noBroadcastProven?:unknown}).noBroadcastProven===true){
        markSignal(entry,'skipped-no-send',{reason:error instanceof Error?error.message:'unknown'});
        const safe=error instanceof Error?error:Error('COPY_PREFLIGHT_FAILED_NO_SEND');
        (safe as Error & {noBroadcastProven:boolean}).noBroadcastProven=true;
        throw safe;
      }
      // Once execution begins, a failed HTTP/RPC call may still have sent a
      // transaction. Keep the source claim and owner lock until reconciliation.
      markSignal(entry,'unknown',{reason:error instanceof Error?error.message:'unknown'});
      throw error;
    }
  });
}
