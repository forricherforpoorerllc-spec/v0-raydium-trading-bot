/**
 * Entry point for independently authorized Solana buy/sell transactions.
 *
 * Uses the exact funded-QA-derived forward adapter through the existing
 * authorized CLI. This is NOT an automatic maker, holder or volume strategy.
 * No new signing/building/broadcast implementation exists in this module.
 */
import {runAuthorizedOneShotSpotTrade,AuthorizedSpotCliRequest} from './authorizedSpotCli';

type Prompt=(message:string)=>string;
type TradeExecutor=typeof runAuthorizedOneShotSpotTrade;
export async function runSpotTradeMenu(
  ask:Prompt,
  write:(message:string)=>void,
  execute:TradeExecutor=runAuthorizedOneShotSpotTrade,
  delivery:'standard'|'jito'='standard',
):Promise<string|null>{
  if(process.env.DRY_RUN==='true')
    throw Error('SPOT_MENU_LIVE_SIGNING_DISABLED_IN_DRY_RUN');
  const walletFile=ask('Absolute path to authorized wallet JSON file: ').trim();
  const tokenMint=ask('SPL token mint address: ').trim();
  const option=ask('Buy or sell? [1=Buy SOL→token, 2=Sell token→SOL]: ').trim();
  if(option!=='1'&&option!=='2')throw Error('SPOT_MENU_DIRECTION_INVALID');
  const direction=option==='1'?'buy':'sell';
  const amount=ask(direction==='buy'?'SOL amount to spend: ':'Token amount to sell: ').trim();
  if(!/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(amount)||
     !/[1-9]/.test(amount)||amount.length>64)
    throw Error('SPOT_MENU_AMOUNT_INVALID');
  const request:AuthorizedSpotCliRequest={
    walletFile,tokenMint,direction,amount,delivery,
    approve:async quote=>{
      write('Trading direction: '+quote.direction);
      write('Amount: '+quote.amount);
      write('Selected verified adapter: '+quote.selectedVenue+' / '+quote.selectedRouter);
      if(quote.submissionTransport==='jito'){
        write('Delivery: Jito signed bundle (Jupiter Build + Jito tip)');
        write('Jito tip (lamports): '+quote.jitoTipLamports);
      }
      write('Executable venues compared: '+quote.comparedVenues);
      if(quote.executableQuoteAvailable===false){
        write('Verified direct market: '+quote.verifiedPoolId);
        write('Price/output quote: unavailable for direct fallback.');
        write('Maximum on-chain slippage: '+quote.maxSlippagePercent+'%.');
        write('You are approving this unquoted direct order explicitly.');
      }else{
        write('Estimated output (token/SOL base units): '+quote.estimatedOutputBaseUnits);
        write('Estimated network fee (lamports): '+quote.estimatedRouteFeeLamports);
      }
      // Existing quote expiry logic will ask again if a second approval is
      // needed; never sign without exact owner acknowledgement.
      return ask('Type APPROVE to authorize THIS exact trade (anything else cancels): ').trim()==='APPROVE';
    },
  };
  const receipt=await execute(request);
  if(!receipt){write('Trade cancelled without signing or broadcast.');return null;}
  write('Finalized trade signature: '+receipt.signature);
  write('On-chain finalized slot: '+receipt.slot);
  write('Executed venue: '+receipt.venue);
  write('Explorer: '+receipt.explorerUrl);
  write('Token balance delta (base units): '+receipt.tokenDeltaBaseUnits);
  write('SOL balance delta (lamports): '+receipt.netSolDeltaLamports);
  return receipt.signature;
}
