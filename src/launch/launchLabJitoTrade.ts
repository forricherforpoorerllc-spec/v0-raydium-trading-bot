/**
 * LaunchLab-specific direct Jito signer. The signed transaction is prepared
 * from the same verified curve/CPMM adapter used by ordinary RPC execution.
 * This module NEVER broadcasts; the approved unified router sends exactly
 * these signed bytes through the existing atomic Jito bundle sender.
 */
import {Connection,Keypair,PublicKey,VersionedTransaction} from '@solana/web3.js';
import bs58 from 'bs58';
import RaydiumSwap,{toSwapBaseUnits} from '../RaydiumSwap';
import {buildVerifiedLaunchLabTrade,verifiedLaunchLabPool} from './verifiedLaunchLabDirectSwap';
import {
  DirectFallbackPlan,DirectFallbackReceipt,checkFinalizedDirectReceipt,
  approvedDirectSlippageFraction,
} from '../authorizedDirectFallback';

export interface SignedLaunchLabJitoTrade {
  directPlan:DirectFallbackPlan;
  transaction:VersionedTransaction;
  signature:string;
  signedMessage:Buffer;
}

export async function signLaunchLabJitoTrade(
  plan:DirectFallbackPlan,signer:Keypair,conn:Connection,
):Promise<SignedLaunchLabJitoTrade>{
  if(process.env.DRY_RUN==='true')
    throw Error('LAUNCHLAB_JITO_DRY_RUN_NO_SIGN');
  if(!plan||signer.publicKey.toBase58()!==plan.owner||
     !['launchlab-curve','raydium-cpmm'].includes(plan.venue)||
     plan.tokenMint!==process.env.TOKEN_ADDRESS||
     process.env.BOT_SESSION_POOL_TYPE!=='LaunchLab')
    throw Error('LAUNCHLAB_JITO_UNAPPROVED_SIGNER_OR_POOL');
  if(Date.now()-plan.checkedAt>12000||plan.checkedAt>Date.now()+500)
    throw Error('LAUNCHLAB_JITO_EXPIRED_PLAN');
  if(plan.slippageFraction!==approvedDirectSlippageFraction(plan.venue,plan.tokenMint))
    throw Error('LAUNCHLAB_JITO_SLIPPAGE_POLICY_CHANGED');
  const decimals=plan.direction==='buy'?9:plan.tokenDecimals;
  const input=BigInt(plan.inputAmountBaseUnits);
  if(input<=0n||input>BigInt(Number.MAX_SAFE_INTEGER))
    throw Error('LAUNCHLAB_JITO_INVALID_AMOUNT');
  // Mirror the existing direct swap's approved SOL ceiling: its curve SDK
  // may spend slippage on top of the quoted buyAmount.
  const effective=plan.direction==='buy'&&plan.venue==='launchlab-curve'
    ?input*10000n/10900n:input;
  const amount=Number(effective)/10**decimals;
  if(!Number.isFinite(amount)||amount<=0||
     toSwapBaseUnits(amount,decimals).toString()!==effective.toString())
    throw Error('LAUNCHLAB_JITO_AMOUNT_PRECISION_LOSS');
  let tx:VersionedTransaction;
  if(plan.venue==='launchlab-curve'){
    if(plan.pool.poolType!=='LaunchLab'||plan.pool.poolInfo?.id!==plan.pool.poolId)
      throw Error('LAUNCHLAB_JITO_CURVE_IDENTITY_CHANGED');
    tx=await buildVerifiedLaunchLabTrade(
      conn,signer,plan.direction,new PublicKey(plan.tokenMint),effective,
      plan.pool.poolId,Math.max(1,Math.floor(plan.slippageFraction*10000)));
  }else{
    if(plan.pool.poolType!=='CPMM'||plan.pool.poolInfo?.id!==plan.pool.poolId)
      throw Error('LAUNCHLAB_JITO_MIGRATED_CPMM_IDENTITY_CHANGED');
    const dex=new RaydiumSwap(conn.rpcEndpoint,bs58.encode(signer.secretKey));
    tx=await dex.buildTx(plan.direction,amount,plan.tokenMint,
      plan.pool.poolInfo,'CPMM',plan.slippageFraction);
  }
  if(!(tx instanceof VersionedTransaction)||tx.version!==0||
     tx.message.header.numRequiredSignatures!==1||
     !tx.message.staticAccountKeys[0]?.equals(signer.publicKey)||
     tx.signatures.length!==1||tx.serialize().length>1232)
    throw Error('LAUNCHLAB_JITO_INVALID_SIGNING_ENVELOPE');
  tx.sign([signer]);
  if(tx.signatures[0].every(byte=>byte===0))
    throw Error('LAUNCHLAB_JITO_UNSIGNED_MESSAGE');
  const valid=await conn.isBlockhashValid(tx.message.recentBlockhash,{commitment:'confirmed'});
  if(!valid.value)throw Error('LAUNCHLAB_JITO_STALE_BLOCKHASH_NO_SEND');
  const simulated=await conn.simulateTransaction(tx,{
    commitment:'confirmed',sigVerify:true,replaceRecentBlockhash:false,
  });
  if(!simulated?.value||simulated.value.err!==null){
    // The real curve can complete in the few slots between an approved
    // quote and signed simulation. Confirm the original PDA has graduated
    // before classifying this as a temporary migration pause. No Jito
    // submission has happened yet, so the original group may safely re-quote.
    if(plan.venue==='launchlab-curve'){
      try{await verifiedLaunchLabPool(conn,new PublicKey(plan.tokenMint))}
      catch(error){
        if(error instanceof Error&&error.message===
           'LAUNCHLAB_CURVE_NOT_ACTIVE_NEEDS_MIGRATION_VERIFICATION')
          throw error
      }
    }
    throw Error('LAUNCHLAB_JITO_SIGNED_PREFLIGHT_REJECTED');
  }
  return {directPlan:plan,transaction:tx,
    signature:bs58.encode(Buffer.from(tx.signatures[0])),
    signedMessage:Buffer.from(tx.message.serialize())};
}

/** Verify the exact signed message and on-chain balance deltas, never merely
 * the bundle acknowledgement. The Jito transport independently verifies
 * every bundle signature and the tip finalized in the SAME slot.
 */
export async function finalizeLaunchLabJitoTrade(
  signed:SignedLaunchLabJitoTrade,conn:Connection,
):Promise<DirectFallbackReceipt>{
  const receipt=await checkFinalizedDirectReceipt(
    conn,signed.directPlan,signed.signature,signed.signedMessage);
  if(receipt.signature!==signed.signature||
     receipt.venue!==signed.directPlan.venue)
    throw Error('LAUNCHLAB_JITO_FINAL_RECEIPT_MISMATCH');
  return receipt;
}
