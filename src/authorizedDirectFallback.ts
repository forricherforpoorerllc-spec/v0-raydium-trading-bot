/**
 * Independent owner-approved spot execution when no fully executable Jupiter
 * Order/Build or Raydium CPMM route was available BEFORE any signing.
 *
 * This reuses the bot's existing signed direct Raydium AMM/CLMM/CPMM,
 * Pump.fun bonding-curve and PumpSwap transaction builders. It never
 * submits a replacement trade after an uncertain signature.
 */
import {Connection,Keypair,PublicKey} from '@solana/web3.js';
import bs58 from 'bs58';
import RaydiumSwap,{toSwapBaseUnits} from './RaydiumSwap';
import {getPoolInfoForToken,PoolState} from './pool-keys';
import {verifySolQuotedPumpMarket} from './pumpMarketValidation';
import {verifiedLaunchLabPool} from './launch/verifiedLaunchLabDirectSwap';
import {verifiedGraduatedLaunchLabCpmm} from './launch/verifiedGraduatedCpmm';
import {executeUnderForwardWalletLock,noBroadcastProven} from './authorizedSpotForward';
import {swapConfig} from './swapConfig';
import {directSlippageBps,recordFinalizedSlippageSuccess} from './smartSlippage';

const SOL='So11111111111111111111111111111111111111112';
const MAX_U64=(1n<<64n)-1n;
const APPROVAL_MAX_AGE_MS=12000;
const NATIVE_FEE_AND_RENT_CEILING=16000000n;

export type DirectSpotVenue='raydium-amm'|'raydium-clmm'|'raydium-cpmm'|
  'pump-bonding-curve'|'pumpswap-amm'|'launchlab-curve';
/** The existing worker's configured slippage applies to PumpSwap/LaunchLab.
 * These venues were previously fixed at 2% even when the dashboard had 5%.
 * Keep the independently approved 9% SOL buy ceiling unchanged.
 */
export function approvedDirectSlippageFraction(venue:DirectSpotVenue,mint=''):number {
  return directSlippageBps(venue,mint)/10000;
}
export interface DirectFallbackPlan {
  owner:string;tokenMint:string;direction:'buy'|'sell';
  inputAmountBaseUnits:string;tokenDecimals:number;checkedAt:number;
  pool:PoolState;venue:DirectSpotVenue;slippageFraction:number;
}
export interface DirectFallbackReceipt {
  venue:DirectSpotVenue;direction:'buy'|'sell';signature:string;slot:number;
  tokenDeltaBaseUnits:string;netSolDeltaLamports:string;feeLamports:number;
  explorerUrl:string;
}
function canonical(raw:string){
  const value=new PublicKey(raw).toBase58();
  if(value!==raw)throw Error('DIRECT_SPOT_NONCANONICAL_ADDRESS');
  return value;
}
function units(input:string):bigint{
  if(typeof input!=='string'||!/^[1-9][0-9]*$/.test(input))
    throw Error('DIRECT_SPOT_BAD_AMOUNT');
  const value=BigInt(input);
  if(value>MAX_U64)throw Error('DIRECT_SPOT_INPUT_OVERFLOW');
  return value;
}
function finiteExactDecimal(input:string,decimals:number):number{
  const value=units(input);
  if(!Number.isSafeInteger(decimals)||decimals<0||decimals>18||
     value>BigInt(Number.MAX_SAFE_INTEGER))
    throw Error('DIRECT_SPOT_DECIMAL_NOT_EXACTLY_REPRESENTABLE');
  const amount=Number(value)/10**decimals;
  if(!Number.isFinite(amount)||amount<=0||
     toSwapBaseUnits(amount,decimals).toString()!==input)
    throw Error('DIRECT_SPOT_AMOUNT_PRECISION_LOSS');
  return amount;
}
function balanceForMint(rows:readonly any[]|undefined,owner:string,mint:string):bigint{
  let total=0n;
  for(const entry of rows||[]){
    if(entry.owner!==owner||entry.mint!==mint)continue;
    const raw=entry.uiTokenAmount?.amount;
    if(typeof raw!=='string'||!/^(0|[1-9][0-9]*)$/.test(raw))
      throw Error('DIRECT_SPOT_RECEIPT_BAD_TOKEN_BALANCE');
    total+=BigInt(raw);
  }
  return total;
}
export async function prepareAuthorizedDirectFallback(
  request:{owner:string;tokenMint:string;direction:'buy'|'sell';
    inputAmountBaseUnits:string;tokenDecimals:number},
  conn:Connection,
):Promise<DirectFallbackPlan>{
  canonical(request.owner);canonical(request.tokenMint);
  if(request.tokenMint===SOL||
     (request.direction!=='buy'&&request.direction!=='sell'))
    throw Error('DIRECT_SPOT_UNSUPPORTED_INTENT');
  const rawInput=units(request.inputAmountBaseUnits);
  // Same owner-spend limit as the funded Jupiter one-wallet forward adapter.
  if(request.direction==='buy'&&rawInput>5000000000n)
    throw Error('DIRECT_SPOT_SOL_BUY_LIMIT_EXCEEDED');
  const decimals=request.direction==='buy'?9:request.tokenDecimals;
  finiteExactDecimal(request.inputAmountBaseUnits,decimals);
  // LaunchLab curve is derived from on-chain PDA, not DexScreener/Jupiter
  // discovery: fresh tokens can trade immediately with the real SDK builder.
  let launchPool:PoolState|null=null;
  try{
    launchPool=await verifiedLaunchLabPool(conn,new PublicKey(request.tokenMint));
  }catch(error){
    // Only a proven finished curve may switch to its verified migrated CPMM.
    // Pending/unverified graduation blocks trading rather than guessing.
    if(!(error instanceof Error) ||
       error.message!=='LAUNCHLAB_CURVE_NOT_ACTIVE_NEEDS_MIGRATION_VERIFICATION')
      throw error;
    launchPool=await verifiedGraduatedLaunchLabCpmm(
      conn,new PublicKey(request.tokenMint),
      request.inputAmountBaseUnits,request.direction);
    if(!launchPool)
      throw Error('LAUNCHLAB_MIGRATION_NOT_TRADABLE_NO_SEND');
  }
  // A session explicitly launched on LaunchLab must remain bound to that
  // exact on-chain curve and its independently verified migrated CPMM. A
  // missing original curve must not silently route to an unrelated CPMM
  // pool found through a public DEX index.
  if(process.env.BOT_SESSION_POOL_TYPE==='LaunchLab'&&
     process.env.TOKEN_ADDRESS===request.tokenMint&&!launchPool)
    throw Error('LAUNCHLAB_SESSION_ORIGINAL_CURVE_NOT_VERIFIED_NO_SEND');
  // The session's original fresh PumpSwap pool may predate public DEX index
  // discovery. Its persisted ID is just a hint: official on-chain PumpSwap
  // program, mint and SOL quote are checked by verifySolQuotedPumpMarket.
  const savedPumpPool=process.env.BOT_SESSION_POOL_TYPE==='PumpSwap'&&
    process.env.TOKEN_ADDRESS===request.tokenMint&&
    typeof process.env.BOT_SESSION_POOL_ID==='string'?
    {poolType:'PumpSwap' as const,poolId:canonical(process.env.BOT_SESSION_POOL_ID),
     poolInfo:{mint:request.tokenMint,dexId:'pump-amm',
       pairAddress:process.env.BOT_SESSION_POOL_ID}}:null;
  const pool=launchPool??savedPumpPool??await getPoolInfoForToken(request.tokenMint);
  if(!pool||!['AMM','CLMM','CPMM','PumpSwap','LaunchLab'].includes(pool.poolType))
    throw Error('DIRECT_SPOT_NO_VERIFIED_POOL');
  let venue:DirectSpotVenue;
  if(pool.poolType==='LaunchLab'){
    if(pool.poolInfo?.id!==pool.poolId||
       pool.poolInfo?.mint!==request.tokenMint)
      throw Error('DIRECT_LAUNCHLAB_POOL_IDENTITY_MISMATCH');
    venue='launchlab-curve';
  }else if(pool.poolType==='PumpSwap'){
    const result=await verifySolQuotedPumpMarket(conn,request.tokenMint,pool.poolInfo);
    venue=result==='bonding-curve'?'pump-bonding-curve':'pumpswap-amm';
  }else{
    const map={AMM:'raydium-amm',CLMM:'raydium-clmm',CPMM:'raydium-cpmm'} as const;
    venue=map[pool.poolType as keyof typeof map];
    if(!pool.poolInfo?.id||pool.poolInfo.id!==pool.poolId)
      throw Error('DIRECT_SPOT_POOL_IDENTITY_MISMATCH');
  }
  return {owner:request.owner,tokenMint:request.tokenMint,
    direction:request.direction,inputAmountBaseUnits:request.inputAmountBaseUnits,
    tokenDecimals:request.tokenDecimals,checkedAt:Date.now(),pool,venue,
    slippageFraction:approvedDirectSlippageFraction(venue,request.tokenMint)};
}
export async function checkFinalizedDirectReceipt(
  conn:Connection,plan:DirectFallbackPlan,signature:string,
  expectedSignedMessage?:Buffer,
):Promise<DirectFallbackReceipt>{
  // A signature may already be finalized before an RPC backend has indexed
  // its full parsed transaction. Retry READS of that SAME signature only.
  // Never build/sign/submit a second transaction to recover a missing read.
  let tx:Awaited<ReturnType<Connection['getTransaction']>>|null=null;
  for(let poll=0;poll<6;poll++){
    try{tx=await conn.getTransaction(signature,{
      commitment:'finalized',maxSupportedTransactionVersion:0});}
    catch{tx=null;}
    if(tx)break;
    if(poll<5)await new Promise<void>(resolve=>setTimeout(resolve,400));
  }
  if(!tx||!tx.meta||tx.meta.err||tx.transaction.signatures[0]!==signature||
     tx.transaction.message.staticAccountKeys[0]?.toBase58()!==plan.owner)
    throw Error('DIRECT_SPOT_FINALIZED_RECEIPT_UNRESOLVED_'+signature);
  // An externally delivered Jito transaction must match the exact signed
  // v0 message, not just the original wallet and its signature string.
  if(expectedSignedMessage && !Buffer.from(tx.transaction.message.serialize())
      .equals(expectedSignedMessage))
    throw Error('DIRECT_JITO_FINALIZED_SIGNED_MESSAGE_MISMATCH_'+signature);
  const ownerIndex=0;
  if(tx.meta.preBalances.length<=ownerIndex||
     tx.meta.postBalances.length<=ownerIndex)
    throw Error('DIRECT_SPOT_FINALIZED_SOL_BALANCE_MISSING_'+signature);
  const solChange=BigInt(tx.meta.postBalances[ownerIndex])-
    BigInt(tx.meta.preBalances[ownerIndex]);
  const tokenChange=balanceForMint(tx.meta.postTokenBalances,plan.owner,plan.tokenMint)-
    balanceForMint(tx.meta.preTokenBalances,plan.owner,plan.tokenMint);
  const input=units(plan.inputAmountBaseUnits);
  if(plan.direction==='buy'){
    // Pump venues can add slippage over their quote-in principal, while the
    // independent owner approved an absolute SOL input budget. Their actual
    // intended swap principal is reduced before build to remain in bounds.
    const pump=plan.venue==='pump-bonding-curve'||plan.venue==='pumpswap-amm'||plan.venue==='launchlab-curve';
    if(tokenChange<=0n||solChange>=0n||
       (!pump&&-solChange<input)||
       -solChange>input+NATIVE_FEE_AND_RENT_CEILING)
      throw Error('DIRECT_SPOT_FINALIZED_BUY_BALANCE_POLICY_'+signature);
  }else if(tokenChange>=0n||-tokenChange>input||solChange<=0n){
    throw Error('DIRECT_SPOT_FINALIZED_SELL_BALANCE_POLICY_'+signature);
  }
  if(!Number.isSafeInteger(tx.meta.fee)||tx.meta.fee<0||
     tx.meta.fee>500000)
    throw Error('DIRECT_SPOT_FINALIZED_FEE_POLICY_'+signature);
  return {venue:plan.venue,direction:plan.direction,signature,slot:tx.slot,
    tokenDeltaBaseUnits:tokenChange.toString(),
    netSolDeltaLamports:solChange.toString(),feeLamports:tx.meta.fee,
    explorerUrl:'https://solscan.io/tx/'+signature};
}
/** This function is reached only after an independent owner confirmation. */
export async function executeAuthorizedDirectFallback(
  plan:DirectFallbackPlan,signer:Keypair,conn:Connection,
):Promise<DirectFallbackReceipt>{
  if(process.env.DRY_RUN==='true'||swapConfig.DRY_RUN)
    throw Error('DIRECT_SPOT_LIVE_EXECUTION_DISABLED');
  if(signer.publicKey.toBase58()!==plan.owner)
    throw Error('DIRECT_SPOT_SIGNER_OWNER_MISMATCH');
  if(Date.now()-plan.checkedAt>APPROVAL_MAX_AGE_MS)
    throw Error('DIRECT_SPOT_APPROVAL_EXPIRED_REQUOTE');
  const decimals=plan.direction==='buy'?9:plan.tokenDecimals;
  // The official Pump SDK and PumpPortal can increase the SOL max-cost
  // above their quote-in principal by slippage and a bounded venue cushion.
  // Allow headroom for both a 6% swap-cost ceiling and bounded venue
  // overhead; never silently raise the owner's approved SOL budget.
  const pumpBuy=plan.direction==='buy'&&
    (plan.venue==='pump-bonding-curve'||plan.venue==='pumpswap-amm'||plan.venue==='launchlab-curve');
  const effectiveUnits=pumpBuy?
    ((units(plan.inputAmountBaseUnits)*10000n)/10900n).toString():
    plan.inputAmountBaseUnits;
  const amount=finiteExactDecimal(effectiveUnits,decimals);
  if(plan.slippageFraction!==approvedDirectSlippageFraction(plan.venue,plan.tokenMint))
    throw Error('DIRECT_SPOT_SLIPPAGE_POLICY_CHANGED');
  canonical(plan.tokenMint);
  const mapped=plan.pool.poolType==='AMM'?'raydium-amm':
    plan.pool.poolType==='CLMM'?'raydium-clmm':
    plan.pool.poolType==='CPMM'?'raydium-cpmm':
    plan.pool.poolType==='LaunchLab'?'launchlab-curve':
    plan.pool.poolType==='PumpSwap'?
      (plan.venue==='pump-bonding-curve'||plan.venue==='pumpswap-amm'?
        plan.venue:'unsupported'):'unsupported';
  if(plan.venue!==mapped||plan.pool.poolInfo?.mint && plan.pool.poolType==='PumpSwap' &&
     plan.pool.poolInfo.mint!==plan.tokenMint)
    throw Error('DIRECT_SPOT_POOL_CHANGED_AFTER_APPROVAL');
  return executeUnderForwardWalletLock(plan.owner,async()=>{
    // RaydiumSwap is the funded-tested direct signer/submitter. AMM/CLMM/
    // CPMM use SDK-built V0 transactions; Pump stages are revalidated
    // against the official on-chain program before any external builder.
    const swap=new RaydiumSwap(conn.rpcEndpoint,bs58.encode(signer.secretKey));
    let signature:string;
    try{
      signature=await swap.swap(plan.direction,amount,plan.tokenMint,
        plan.pool.poolInfo,plan.pool.poolType,plan.slippageFraction);
    }catch(error){
      // This exact LaunchLab status error is raised by the read-only curve
      // validation BEFORE the signer or submitter can send a transaction.
      // Preserve the durable lock on every unknown submission or other error.
      if(plan.venue==='launchlab-curve'&&error instanceof Error&&
         error.message==='LAUNCHLAB_CURVE_NOT_ACTIVE_NEEDS_MIGRATION_VERIFICATION')
        throw noBroadcastProven(error);
      throw error;
    }
    const receipt=await checkFinalizedDirectReceipt(conn,plan,signature);
    recordFinalizedSlippageSuccess(plan.venue,plan.tokenMint);
    return receipt;
  });
}
