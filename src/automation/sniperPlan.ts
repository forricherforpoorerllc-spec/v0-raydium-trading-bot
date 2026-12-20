/** One fresh-pool buy plan through the existing fee/journal protected router. */
import {Connection,Keypair,PublicKey} from '@solana/web3.js';
import {Raydium,CREATE_CPMM_POOL_PROGRAM,CpmmPoolInfoLayout} from '@raydium-io/raydium-sdk-v2';
import {NATIVE_MINT,TOKEN_PROGRAM_ID,getMint} from '@solana/spl-token';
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
     !Number.isInteger(proof.decimals)||proof.decimals<0||proof.decimals>18||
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
  if(!quote?.outputAmount||quote.outputAmount.lte(new BN(0))||
     quote.outputAmount.gt(new BN(Number.MAX_SAFE_INTEGER)))
    throw Error('SNIPER_POOL_NOT_EXECUTABLE_NO_SEND');
  const request:UnifiedSpotRequest={owner,tokenMint:proof.mint,direction:'buy',
    inputAmountBaseUnits:inputLamports,tokenDecimals:proof.decimals};
  const direct:DirectFallbackPlan={owner,tokenMint:proof.mint,direction:'buy',
    inputAmountBaseUnits:inputLamports,tokenDecimals:proof.decimals,checkedAt:(deps.now??Date.now)(),
    pool:{poolType:'CPMM',poolId,poolInfo:p},venue:'raydium-cpmm',
    slippageFraction:approvedDirectSlippageFraction('raydium-cpmm',proof.mint)};
  return {kind:'direct-fallback',request,direct,selectedVenue:'raydium-cpmm',
    comparedVenues:0,estimatedOutputBaseUnits:null,
    estimatedNetworkFeeLamports:null,
    estimatedPlatformFeeLamports:quoteSpotTradeFee('buy',inputLamports).feeLamports,
    checkedAt:direct.checkedAt};
}

/** Re-reads the original pool before closing only the inventory just bought. */
export async function prepareCpmmExit(
  conn:Connection,poolId:string,mint:string,owner:string,amountUnits:string,
  deps:{load?:(id:string)=>Promise<PoolData>;
    quote?:typeof quoteCpmmExactInput;readMint?:typeof getMint;
    now?:()=>number}={},
):Promise<UnifiedSpotPlan>{
  try{
    if(new PublicKey(poolId).toBase58()!==poolId||
       new PublicKey(mint).toBase58()!==mint||
       new PublicKey(owner).toBase58()!==owner)throw Error();
  }catch{throw Error('SNIPER_EXIT_IDENTITY_INVALID_NO_SEND')}
  if(!/^[1-9][0-9]*$/.test(amountUnits)||BigInt(amountUnits)>(1n<<64n)-1n)
    throw Error('SNIPER_EXIT_AMOUNT_INVALID_NO_SEND');
  const poolAccount=await conn.getAccountInfo(new PublicKey(poolId),'confirmed');
  if(!poolAccount?.owner.equals(CREATE_CPMM_POOL_PROGRAM)||
     poolAccount.data.length!==CpmmPoolInfoLayout.span)
    throw Error('SNIPER_EXIT_POOL_OWNER_CHANGED_NO_SEND');
  const state=CpmmPoolInfoLayout.decode(poolAccount.data);
  if(!Number.isInteger(state.status)||(state.status&4)!==0||
     !([state.mintA.toBase58(),state.mintB.toBase58()].includes(mint)&&
       [state.mintA.toBase58(),state.mintB.toBase58()].includes(NATIVE_MINT.toBase58())))
    throw Error('SNIPER_EXIT_POOL_STATE_CHANGED_NO_SEND');
  const loaded=deps.load?await deps.load(poolId):await (async()=>{
    const sdk=await Raydium.load({owner:Keypair.generate(),connection:conn,
      cluster:'mainnet',disableFeatureCheck:true,disableLoadToken:true,
      blockhashCommitment:'confirmed'});
    return sdk.cpmm.getPoolInfoFromRpc(poolId);
  })();
  const p=loaded.poolInfo;
  const mintA=p?.mintA?.address,mintB=p?.mintB?.address;
  if(p?.id!==poolId||p.programId!==CREATE_CPMM_POOL_PROGRAM.toBase58()||
     mintA!==state.mintA.toBase58()||mintB!==state.mintB.toBase58()||
     !((mintA===mint&&mintB===NATIVE_MINT.toBase58())||
       (mintB===mint&&mintA===NATIVE_MINT.toBase58()))||!loaded.rpcData)
    throw Error('SNIPER_EXIT_POOL_IDENTITY_CHANGED_NO_SEND');
  const token=await (deps.readMint??getMint)(conn,new PublicKey(mint),
    'confirmed',TOKEN_PROGRAM_ID);
  if(token.decimals<0||token.decimals>18||token.freezeAuthority)
    throw Error('SNIPER_EXIT_MINT_CHANGED_NO_SEND');
  const quote=(deps.quote??quoteCpmmExactInput)(loaded.rpcData,
    new BN(amountUnits),mintA===mint);
  if(!quote?.outputAmount||quote.outputAmount.lte(new BN(0)))
    throw Error('SNIPER_EXIT_POOL_NOT_LIQUID_NO_SEND');
  const request:UnifiedSpotRequest={owner,tokenMint:mint,direction:'sell',
    inputAmountBaseUnits:amountUnits,tokenDecimals:token.decimals};
  const direct:DirectFallbackPlan={owner,tokenMint:mint,direction:'sell',
    inputAmountBaseUnits:amountUnits,tokenDecimals:token.decimals,
    checkedAt:(deps.now??Date.now)(),pool:{poolType:'CPMM',poolId,poolInfo:p},
    venue:'raydium-cpmm',slippageFraction:approvedDirectSlippageFraction('raydium-cpmm',mint)};
  return {kind:'direct-fallback',request,direct,selectedVenue:'raydium-cpmm',
    comparedVenues:0,estimatedOutputBaseUnits:null,
    estimatedNetworkFeeLamports:null,estimatedPlatformFeeLamports:null,
    checkedAt:direct.checkedAt};
}
