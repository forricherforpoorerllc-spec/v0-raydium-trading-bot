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
import {prepareUnifiedSpotPlan,executeUnifiedSpotPlan,UnifiedSpotPlan} from './unifiedSpotRouter';
import type {ForwardJupiterReceipt} from './spotForwardAdapters';
import type {AuthorizedSpotReceipt} from './authorizedAutoSpot';
import type {DirectFallbackReceipt} from './authorizedDirectFallback';
import {quoteSpotTradeFee} from './spotTradeFeePolicy';
import {collectSpotTradeFee} from './spotTradeFeeCollector';
import {swapConfig} from './swapConfig';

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
    platformFeeBps:50;estimatedPlatformFeeLamports:string;
    platformFeeRecipient:string;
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
export type AuthorizedSpotPaidReceipt=(
  AuthorizedSpotReceipt|ForwardJupiterReceipt|DirectFallbackReceipt
) & {platformFee:{rateBps:50;feeLamports:string;signature:string;recipient:string}};
export async function runAuthorizedOneShotSpotTrade(
  request:AuthorizedSpotCliRequest,
):Promise<AuthorizedSpotPaidReceipt|null>{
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
    if(balance<BigInt(units)+16000000n+
       BigInt(quoteSpotTradeFee('buy',units).feeLamports))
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
    process.env.SPOT_TRADE_FEE_JOURNAL_DIR||=
      path.join(os.homedir(),'.solbot-authorized-fee-journal');
    process.env.CUSTODY_JOURNAL_DIR||=
      path.join(os.homedir(),'.solbot-authorized-custody-journal');
  };
  // The same router and approved candidate are used for EVERY independently
  // authorized standard-delivery buy or sell. No separate exchange-specific
  // CLI dispatch, no post-signing fallback and no second transaction.
  const delivery=request.delivery??'standard';
  let plan=await prepareUnifiedSpotPlan({...intent,tokenDecimals:decimals},conn,{},delivery);
  const approvePlan=async(p:UnifiedSpotPlan):Promise<boolean>=>{
    if(p.kind==='jito-build'){
      return request.approve({
        selectedVenue:'jupiter-build',selectedRouter:'metis',
        comparedBoth:false,comparedVenues:1,
        amount:request.amount,direction:request.direction,
        estimatedOutputBaseUnits:p.estimatedOutputBaseUnits,
        estimatedRouteFeeLamports:p.estimatedNetworkFeeLamports,
        jitoTipLamports:String(p.tipLamports),
        submissionTransport:'jito',executableQuoteAvailable:true,
        platformFeeBps:50,estimatedPlatformFeeLamports:p.estimatedPlatformFeeLamports,
        platformFeeRecipient:swapConfig.PLATFORM_FEE_WALLET,
      });
    }
    if(p.kind==='executable-quote'){
      return request.approve({
        selectedVenue:p.forward.selection.venue,
        selectedRouter:p.forward.selection.router,
        comparedBoth:p.comparedVenues>=2,
        comparedVenues:p.comparedVenues,
        amount:request.amount,direction:request.direction,
        estimatedOutputBaseUnits:p.estimatedOutputBaseUnits,
        estimatedRouteFeeLamports:p.estimatedNetworkFeeLamports,
        executableQuoteAvailable:true,
        submissionTransport:'standard',
        platformFeeBps:50,estimatedPlatformFeeLamports:p.estimatedPlatformFeeLamports,
        platformFeeRecipient:swapConfig.PLATFORM_FEE_WALLET,
      });
    }
    return request.approve({
      selectedVenue:p.direct.venue,
      selectedRouter:p.direct.venue==='raydium-amm'?'amm':
        p.direct.venue==='raydium-clmm'?'clmm':
        p.direct.venue==='raydium-cpmm'?'cpmm':
        p.direct.venue==='pumpswap-amm'?'pump-amm':'bonding-curve',
      comparedBoth:false,comparedVenues:0,
      amount:request.amount,direction:request.direction,
      estimatedOutputBaseUnits:'UNAVAILABLE_DIRECT_ONCHAIN_SLIPPAGE_GUARD',
      estimatedRouteFeeLamports:'UNAVAILABLE',
      maxSlippagePercent:String(p.direct.slippageFraction*100),
      verifiedPoolId:p.direct.pool.poolId,executableQuoteAvailable:false,
      submissionTransport:'standard',
      platformFeeBps:50,
      estimatedPlatformFeeLamports:p.estimatedPlatformFeeLamports||
        '0.5% OF FINALIZED GROSS SOL PROCEEDS',
      platformFeeRecipient:swapConfig.PLATFORM_FEE_WALLET,
    });
  };
  if(!await approvePlan(plan))return null;
  if(Date.now()-plan.checkedAt>9500){
    plan=await prepareUnifiedSpotPlan({...intent,tokenDecimals:decimals},conn,{},delivery);
    // A renewed route is never silently substituted for the user's approval.
    if(!await approvePlan(plan))return null;
  }
  if(process.env.DRY_RUN==='true')
    throw Error('SPOT_REAL_EXECUTION_DISABLED_IN_DRY_RUN');
  initializePersistentJournals();
  const receipt=await executeUnifiedSpotPlan(plan,signer,conn);
  // The swap is already finalized here. If fee collection becomes uncertain,
  // never submit another swap or fee payment with a new signature.
  const paid=await collectSpotTradeFee({
    owner:intent.owner,direction:intent.direction,
    swapSignature:receipt.signature,swapSlot:receipt.slot,
    inputAmountBaseUnits:intent.inputAmountBaseUnits,
    netSolDeltaLamports:receipt.netSolDeltaLamports,
    networkFeeLamports:receipt.feeLamports,
  },signer,conn,'authorized',50);
  if(paid.state!=='verified'||!paid.feeSignature)
    throw Error('SPOT_FEE_UNRESOLVED_POST_SWAP_'+receipt.signature);
  return {...receipt,platformFee:{
    rateBps:50,feeLamports:paid.feeLamports,
    signature:paid.feeSignature,recipient:paid.recipient,
  }};
}
