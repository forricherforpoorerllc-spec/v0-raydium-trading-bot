/**
 * Unified CLI token/pool launch fee settlement.
 * Never charge before the original mint/pool is confirmed, and never retry
 * an unknown transaction under a new signature.
 */
import {Connection,Keypair,PublicKey,SystemProgram,Transaction,LAMPORTS_PER_SOL} from '@solana/web3.js';
import {swapConfig} from '../swapConfig';
import {submitCustodyTransfer} from '../custodySettlement';

export interface ConfirmedCliLaunchFeeResult {
  status:'confirmed'|'not-requested'|'requires-reconciliation';
  signature?:string;
  note?:string;
}
export async function settleConfirmedCliLaunchFee(
  connection:Connection,adminKeypair:Keypair,sessionId:string,
):Promise<ConfirmedCliLaunchFeeResult> {
  const sol=swapConfig.LAUNCH_PLATFORM_FEE_SOL;
  if(!Number.isFinite(sol)||sol<0)throw Error('LAUNCH_FEE_INVALID_AMOUNT');
  const lamports=Math.floor(sol*LAMPORTS_PER_SOL);
  if(!Number.isSafeInteger(lamports)||lamports<0)
    throw Error('LAUNCH_FEE_INVALID_LAMPORTS');
  if(lamports===0)return {status:'not-requested'};
  const recipient=new PublicKey(swapConfig.PLATFORM_FEE_WALLET);
  if(recipient.equals(adminKeypair.publicKey))
    throw Error('LAUNCH_FEE_SELF_TRANSFER_NOT_ALLOWED');
  const tx=new Transaction().add(SystemProgram.transfer({
    fromPubkey:adminKeypair.publicKey,toPubkey:recipient,lamports,
  }));
  try{
    const signature=await submitCustodyTransfer(
      connection,tx,adminKeypair,[],{sessionId,purpose:'launch-fee'},
    );
    return {status:'confirmed',signature};
  }catch(error:any){
    // A missing acknowledgement is never proof the fee wasn't received.
    // The custody journal contains the original signed signature; do NOT
    // send again to make this warning disappear.
    const detail=String(error?.message||error)
      .replace(/https?:\/\/[^\s"'<>]+/gi,'[RPC URL hidden]').slice(0,180);
    return {status:'requires-reconciliation',
      note:'Check the original custody fee receipt; do not send again. '+detail};
  }
}
