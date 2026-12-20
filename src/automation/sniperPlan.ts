/** One fresh-pool buy plan through the existing fee/journal protected router. */
import {Connection,Keypair,PublicKey} from '@solana/web3.js';
import {Raydium,CREATE_CPMM_POOL_PROGRAM} from '@raydium-io/raydium-sdk-v2';
import {NATIVE_MINT} from '@solana/spl-token';
import {verifyFreshCpmmSignal} from './cpmmSignal';
import {approvedDirectSlippageFraction,DirectFallbackPlan} from '../authorizedDirectFallback';
import {UnifiedSpotPlan,UnifiedSpotRequest} from '../unifiedSpotRouter';
import {quoteSpotTradeFee} from '../spotTradeFeePolicy';
import {quoteCpmmExactInput} from '../RaydiumSwap';
import BN from 'bn.js';

const MAX_AUTOMATED_BUY=5_000_000n; // 0.005 SOL pilot ceiling.
type PoolData={poolInfo:any;rpcData:any};

export async function prepareFreshCpmmBuy(
  conn:Connection,poolId:string,observedSlot:number,owner:string,
  inputLamports:string,
  deps:{verify?:typeof verifyFreshCpmmSignal;
    load?:(id:string)=>Promise<PoolData>;quote?:typeof quoteCpmmExactInput;
    now?:()=>number}={},
):Promise<UnifiedSpotPlan>{
  let canonical:string;
  try{canonical=new PublicKey(owner).toBase58()}
  catch{throw Error('SNIPER_INVALID_BUY_OWNER_NO_SEND')}
  if(canonical!==owner||!/^[1-9][0-9]*$/.test(inputLamports)||
     BigInt(inputLamports)<10_000n||BigInt(inputLamports)>MAX_AUTOMATED_BUY)
    throw Error('SNIPER_BUY_CAP_OR_OWNER_INVALID_NO_SEND');
  const proof=await (deps.verify??verifyFreshCpmmSignal)(
    conn,poolId,observedSlot,(deps.now??Date.now)());
  if(proof.pool!==poolId||proof.observedSlot!==observedSlot||
     proof.noTransactionSubmitted!==true||
     !Number.isSafeInteger(proof.verifiedAt)||
     (deps.now??Date.now)()-proof.verifiedAt>3000)
    throw Error('SNIPER_POOL_PROOF_CHANGED_NO_SEND');
  const loaded=deps.load?await deps.load(poolId):await (async()=>{
    const sdk=await Raydium.load({owner:Keypair.generate(),connection:conn,
      cluster:'mainnet',disableFeatureCheck:true,disableLoadToken:true,
      blockhashCommitment:'confirmed'});
    return sdk.cpmm.getPoolInfoFromRpc(poolId);
  })();
  const p=loaded.poolInfo;
  const mintA=p?.mintA?.address,mintB=p?.mintB?.address;
  if(p?.id!==poolId||p.programId!==CREATE_CPMM_POOL_PROGRAM.toBase58()||
     !((mintA===proof.mint&&mintB===NATIVE_MINT.toBase58())||
       (mintB===proof.mint&&mintA===NATIVE_MINT.toBase58()))||
     !loaded.rpcData)
    throw Error('SNIPER_EXECUTABLE_POOL_IDENTITY_MISMATCH_NO_SEND');
  const quote=(deps.quote??quoteCpmmExactInput)(loaded.rpcData,
    new BN(inputLamports),mintA===NATIVE_MINT.toBase58());
  if(!quote?.outputAmount||quote.outputAmount.lte(new BN(0)))
    throw Error('SNIPER_POOL_NOT_EXECUTABLE_NO_SEND');
  const request:UnifiedSpotRequest={owner,tokenMint:proof.mint,direction:'buy',
    inputAmountBaseUnits:inputLamports,tokenDecimals:9};
  const direct:DirectFallbackPlan={owner,tokenMint:proof.mint,direction:'buy',
    inputAmountBaseUnits:inputLamports,tokenDecimals:9,checkedAt:(deps.now??Date.now)(),
    pool:{poolType:'CPMM',poolId,poolInfo:p},venue:'raydium-cpmm',
    slippageFraction:approvedDirectSlippageFraction('raydium-cpmm',proof.mint)};
  return {kind:'direct-fallback',request,direct,selectedVenue:'raydium-cpmm',
    comparedVenues:0,estimatedOutputBaseUnits:null,
    estimatedNetworkFeeLamports:null,
    estimatedPlatformFeeLamports:quoteSpotTradeFee('buy',inputLamports).feeLamports,
    checkedAt:direct.checkedAt};
}
