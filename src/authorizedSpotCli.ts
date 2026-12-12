/**
 * Explicitly requested one-off spot trade through the bot's CLI.
 * User selects a wallet, token, direction and amount; the bot selects the
 * validated exchange. Does not import or alter multiwallet trading laps.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {Connection,Keypair,PublicKey} from '@solana/web3.js';
import {decimalToUnits} from './standaloneSpotPreview';
import {
  prepareForwardSpotPlan,executeForwardSpotPlan,executeUnderForwardWalletLock,
} from './authorizedSpotForward';
import {prepareForwardBuild,executeForwardJupiter} from './spotForwardAdapters';
import {swapConfig} from './swapConfig';
import type {ForwardJupiterReceipt} from './spotForwardAdapters';
import type {AuthorizedSpotReceipt} from './authorizedAutoSpot';
import {
  prepareAuthorizedDirectFallback,executeAuthorizedDirectFallback,
  DirectFallbackReceipt,DirectFallbackPlan,
} from './authorizedDirectFallback';
import type {ForwardSpotPlan} from './authorizedSpotForward';

export interface AuthorizedSpotCliRequest {
  walletFile:string;tokenMint:string;direction:'buy'|'sell';amount:string;
  delivery?:'standard'|'jito';
  approve:(quote:{
    selectedVenue:'raydium-direct'|'jupiter-order'|'jupiter-build'|
      'raydium-amm'|'raydium-clmm'|'raydium-cpmm'|
      'pump-bonding-curve'|'pumpswap-amm';
    selectedRouter:'cpmm'|'metis'|'dflow'|'jupiterz'|'okx'|
      'amm'|'clmm'|'bonding-curve'|'pump-amm';
    comparedBoth:boolean;comparedVenues:number;
    amount:string;direction:'buy'|'sell';
    estimatedOutputBaseUnits:string;estimatedRouteFeeLamports:string;
    maxSlippagePercent?:string;verifiedPoolId?:string;
    jitoTipLamports?:string;submissionTransport?:'standard'|'jito';
    executableQuoteAvailable?:boolean;
  })=>Promise<boolean>|boolean;
}
function keyFromFile(file:string):Keypair {
  if(!path.isAbsolute(file))throw Error('SPOT_WALLET_FILE_ABSOLUTE_PATH_REQUIRED');
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2000)
    throw Error('SPOT_WALLET_FILE_INVALID');
  const raw:unknown=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!Array.isArray(raw)||raw.length!==64||
     !raw.every(v=>Number.isInteger(v)&&v>=0&&v<256))
    throw Error('SPOT_WALLET_KEY_JSON_FORMAT_INVALID');
  const wallet=Keypair.fromSecretKey(Uint8Array.from(raw));
  raw.fill(0);
  return wallet;
}
export async function runAuthorizedOneShotSpotTrade(
  request:AuthorizedSpotCliRequest,
):Promise<AuthorizedSpotReceipt|ForwardJupiterReceipt|DirectFallbackReceipt|null>{
  if(request.direction!=='buy'&&request.direction!=='sell')
    throw Error('SPOT_INVALID_DIRECTION');
  if(request.delivery!==undefined&&request.delivery!=='standard'&&
     request.delivery!=='jito')throw Error('SPOT_INVALID_DELIVERY_MODE');
  const token=new PublicKey(request.tokenMint).toBase58();
  if(token!==request.tokenMint)throw Error('SPOT_MINT_NOT_CANONICAL');
  const url=process.env.RPC_URL;
  if(!url?.startsWith('https://'))throw Error('SPOT_RPC_URL_REQUIRED');
  const signer=keyFromFile(request.walletFile);
  const conn=new Connection(url,{commitment:'confirmed',disableRetryOnRateLimit:true});
  const decimals=request.direction==='buy'?9:await (async()=>{
    const r=await conn.getParsedAccountInfo(new PublicKey(token),'confirmed');
    const info=r.value?.data;
    if(!info||!('parsed' in info)||!Number.isSafeInteger(info.parsed?.info?.decimals)||
       info.parsed.info.decimals<0||info.parsed.info.decimals>18)
      throw Error('SPOT_TOKEN_DECIMALS_NOT_VERIFIED');
    return info.parsed.info.decimals as number;
  })();
  const units=decimalToUnits(request.amount,decimals).toString();
  const intent={owner:signer.publicKey.toBase58(),direction:request.direction,
    tokenMint:token,inputAmountBaseUnits:units};
  if(request.direction==='buy'){
    const balance=BigInt(await conn.getBalance(signer.publicKey,'finalized'));
    if(balance<BigInt(units)+16000000n)
      throw Error('SPOT_WALLET_SOL_BALANCE_INSUFFICIENT');
  }else{
    const rows=await conn.getParsedTokenAccountsByOwner(signer.publicKey,{
      mint:new PublicKey(token)},'finalized');
    const holdings=rows.value.reduce((sum,item)=>{
      const value=item.account.data?.parsed?.info?.tokenAmount?.amount;
      if(typeof value!=='string'||!/^(0|[1-9][0-9]*)$/.test(value))
        throw Error('SPOT_WALLET_TOKEN_BALANCE_INVALID');
      return sum+BigInt(value);
    },0n);
    if(holdings<BigInt(units))throw Error('SPOT_WALLET_TOKEN_BALANCE_INSUFFICIENT');
  }
  // Persist the same wallet replay locks across process restart. All direct
  // venues also store exact signed signatures outside the git worktree.
  // This setting is initialized before ANY route is signed, not for quoting.
  const initializePersistentJournals=()=>{
    process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR||=
      path.join(os.homedir(),'.solbot-authorized-spot-journal');
    process.env.TRADE_JOURNAL_DIR||=
      path.join(os.homedir(),'.solbot-authorized-trade-journal');
  };
  // Explicit single-owner Jupiter Build -> Jito transport. The same
  // preflight, message inspection, signature, durable journal and finalized
  // token/SOL receipt policies are used by normal Jupiter execution.
  if(request.delivery==='jito'){
    const jitoTip=swapConfig.JITO_TIP_LAMPORTS;
    if(!Number.isSafeInteger(jitoTip)||jitoTip<1000||jitoTip>5000000)
      throw Error('SPOT_JITO_TIP_OUT_OF_SAFE_RANGE');
    const forwardIntent={
      owner:intent.owner,direction:intent.direction,
      inputMint:intent.direction==='buy'?
        'So11111111111111111111111111111111111111112':intent.tokenMint,
      outputMint:intent.direction==='buy'?
        intent.tokenMint:'So11111111111111111111111111111111111111112',
      inputAmountBaseUnits:intent.inputAmountBaseUnits,
    };
    let build=await prepareForwardBuild(forwardIntent,conn);
    const approveBuild=async()=>{
      if(build.venue!=='jupiter-build'||build.router!=='metis')
        throw Error('SPOT_JITO_REQUIRES_METIS_BUILD');
      return request.approve({
        selectedVenue:'jupiter-build',selectedRouter:'metis',
        comparedBoth:false,comparedVenues:1,
        amount:request.amount,direction:request.direction,
        estimatedOutputBaseUnits:build.quote.expectedOutputBaseUnits,
        estimatedRouteFeeLamports:(
          BigInt(build.quote.estimatedNativeFeeLamports)+BigInt(jitoTip)).toString(),
        jitoTipLamports:jitoTip.toString(),
        submissionTransport:'jito',executableQuoteAvailable:true,
      });
    };
    if(!await approveBuild())return null;
    if(Date.now()-build.checkedAt>9500){
      build=await prepareForwardBuild(forwardIntent,conn);
      if(!await approveBuild())return null;
    }
    if(process.env.DRY_RUN==='true')
      throw Error('SPOT_REAL_EXECUTION_DISABLED_IN_DRY_RUN');
    initializePersistentJournals();
    const result=await executeUnderForwardWalletLock(intent.owner,async()=>
      executeForwardJupiter(build,signer,conn,undefined,'jito'));
    return result;
  }
  let preview:ForwardSpotPlan|null=null;
  let fallback:DirectFallbackPlan|null=null;
  try{
    preview=await prepareForwardSpotPlan(intent,conn);
  }catch(error){
    const message=error instanceof Error?error.message:String(error);
    if(!message.startsWith('FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE'))
      throw error;
    // No transaction has been built or signed for execution. Extend reach
    // to funded-tested direct AMM/CLMM and Pump markets only at this boundary.
    // A failure AFTER signing never enters this fallback.
    fallback=await prepareAuthorizedDirectFallback({...intent,tokenDecimals:decimals},conn);
  }
  if(preview){
    const approveRoute=async(plan:ForwardSpotPlan)=>await request.approve({
      selectedVenue:plan.selection.venue,selectedRouter:plan.selection.router,
      comparedBoth:plan.selection.comparedCount>=2,
      comparedVenues:plan.selection.comparedCount,
      amount:request.amount,direction:request.direction,
      estimatedOutputBaseUnits:plan.selectedQuote.expectedOutputBaseUnits,
      estimatedRouteFeeLamports:plan.selectedQuote.estimatedNativeFeeLamports,
      executableQuoteAvailable:true,
    });
    if(!await approveRoute(preview))return null;
    // Never silently change a route after the owner's approval.
    if(Date.now()-preview.checkedAt>9500){
      preview=await prepareForwardSpotPlan(intent,conn);
      if(!await approveRoute(preview))return null;
    }
    if(process.env.DRY_RUN==='true')throw Error('SPOT_REAL_EXECUTION_DISABLED_IN_DRY_RUN');
    initializePersistentJournals();
    const completed=await executeForwardSpotPlan(preview,signer,conn);
    return completed.receipt;
  }
  if(!fallback)throw Error('SPOT_NO_EXECUTABLE_DIRECT_OR_AGGREGATED_ROUTE');
  const approveDirect=async(plan:DirectFallbackPlan)=>await request.approve({
    selectedVenue:plan.venue,
    selectedRouter:plan.venue==='raydium-amm'?'amm':
      plan.venue==='raydium-clmm'?'clmm':
      plan.venue==='raydium-cpmm'?'cpmm':
      plan.venue==='pumpswap-amm'?'pump-amm':'bonding-curve',
    comparedBoth:false,comparedVenues:1,amount:request.amount,
    direction:request.direction,
    estimatedOutputBaseUnits:'UNAVAILABLE_DIRECT_ONCHAIN_SLIPPAGE_GUARD',
    estimatedRouteFeeLamports:'UNAVAILABLE',
    maxSlippagePercent:String(plan.slippageFraction*100),
    verifiedPoolId:plan.pool.poolId,executableQuoteAvailable:false,
  });
  if(!await approveDirect(fallback))return null;
  if(Date.now()-fallback.checkedAt>9500){
    fallback=await prepareAuthorizedDirectFallback({...intent,tokenDecimals:decimals},conn);
    if(!await approveDirect(fallback))return null;
  }
  if(process.env.DRY_RUN==='true')throw Error('SPOT_REAL_EXECUTION_DISABLED_IN_DRY_RUN');
  initializePersistentJournals();
  return executeAuthorizedDirectFallback(fallback,signer,conn);
}
