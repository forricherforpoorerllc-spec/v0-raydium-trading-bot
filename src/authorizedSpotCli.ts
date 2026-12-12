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
import {prepareForwardSpotPlan,executeForwardSpotPlan} from './authorizedSpotForward';
import type {ForwardJupiterReceipt} from './spotForwardAdapters';
import type {AuthorizedSpotReceipt} from './authorizedAutoSpot';

export interface AuthorizedSpotCliRequest {
  walletFile:string;tokenMint:string;direction:'buy'|'sell';amount:string;
  approve:(quote:{
    selectedVenue:'raydium-direct'|'jupiter-order'|'jupiter-build';
    selectedRouter:'cpmm'|'metis'|'dflow'|'jupiterz'|'okx';
    comparedBoth:boolean;comparedVenues:number;
    amount:string;direction:'buy'|'sell';
    estimatedOutputBaseUnits:string;estimatedRouteFeeLamports:string;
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
):Promise<AuthorizedSpotReceipt|ForwardJupiterReceipt|null>{
  if(request.direction!=='buy'&&request.direction!=='sell')
    throw Error('SPOT_INVALID_DIRECTION');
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
  let preview=await prepareForwardSpotPlan(intent,conn);
  const approval=async()=>{
    const selected=preview.selectedQuote;
    return await request.approve({
      selectedVenue:preview.selection.venue,selectedRouter:preview.selection.router,
      comparedBoth:preview.selection.comparedCount>=2,
      comparedVenues:preview.selection.comparedCount,
      amount:request.amount,direction:request.direction,
      estimatedOutputBaseUnits:selected.expectedOutputBaseUnits,
      estimatedRouteFeeLamports:selected.estimatedNativeFeeLamports,
    });
  };
  if(!await approval())return null;
  // No silent re-routing after the wallet owner has reviewed a quote.
  // A slow confirmation prompt is allowed, but the renewed plan must receive
  // a SECOND explicit approval before any signing or broadcast.
  if(Date.now()-preview.checkedAt>9500){
    preview=await prepareForwardSpotPlan(intent,conn);
    if(!await approval())return null;
  }
  if(process.env.DRY_RUN==='true')throw Error('SPOT_REAL_EXECUTION_DISABLED_IN_DRY_RUN');
  // The private key is never printed or posted to a web route. Jupiter's
  // persistent local journal is outside the repository, and wallet-wide locks
  // prevent retrying an unresolved submitted transaction.
  process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR||=
    path.join(os.homedir(),'.solbot-authorized-spot-journal');
  // Execute exactly the same validated choice the owner approved.
  // Expired plans require a NEW explicit approval; no silent route switch.
  const completed=await executeForwardSpotPlan(preview,signer,conn);
  return completed.receipt;
}
