/** One slippage policy for the trading worker. Default: Jupiter's live RTSE,
 * while direct venues use conservative per-venue limits and feedback from
 * FINALIZED, proved slippage-only rejections. A rejected transaction is never
 * rebroadcast; an entirely new intended trade receives a fresh quote.
 *
 * Manual control is optional and is capped by the existing gross SOL budget.
 */
export type SlippageVenue=
  'jupiter-order'|'jupiter-build'|'raydium-amm'|'raydium-clmm'|
  'raydium-cpmm'|'pump-bonding-curve'|'pumpswap-amm'|'launchlab-curve';
const MAX_SLIPPAGE_BPS=600;
const failures=new Map<string,{count:number,at:number}>();
export function resolveSlippageMode(env:NodeJS.ProcessEnv=process.env):'auto'|'manual' {
  if(env.SLIPPAGE_MODE===undefined||env.SLIPPAGE_MODE===''||
     env.SLIPPAGE_MODE==='auto')return 'auto';
  if(env.SLIPPAGE_MODE==='manual')return 'manual';
  throw Error('SLIPPAGE_MODE_INVALID');
}
export function manualSlippageBps(env:NodeJS.ProcessEnv=process.env):number{
  const raw=env.SLIPPAGE_PERCENT??'5';
  if(!(raw.split('.').length<=2 && raw.split('.').every(part=>part.length>0 && [...part].every(ch=>ch>='0'&&ch<='9')) && (raw.split('.')[1]?.length??0)<=2))
    throw Error('SLIPPAGE_MANUAL_VALUE_INVALID');
  const n=Number(raw)*100;
  if(!Number.isSafeInteger(Math.round(n))||n<10||n>MAX_SLIPPAGE_BPS)
    throw Error('SLIPPAGE_MANUAL_OUTSIDE_FUNDED_BUY_LIMIT');
  return Math.round(n);
}
/** An omitted Order slippage lets Jupiter use its RTSE automatically.
 * Build explicitly opts into RTSE with the documented 'rtse' parameter.
 */
export function jupiterSlippageBps(env:NodeJS.ProcessEnv=process.env):number|'rtse'{
  return resolveSlippageMode(env)==='auto'?'rtse':manualSlippageBps(env);
}
const BASE:Record<Exclude<SlippageVenue,'jupiter-order'|'jupiter-build'>,number>={
  'raydium-amm':200,'raydium-clmm':200,'raydium-cpmm':200,
  'pump-bonding-curve':400,'pumpswap-amm':500,'launchlab-curve':500,
};
export function directSlippageBps(
  venue:Exclude<SlippageVenue,'jupiter-order'|'jupiter-build'>,
  mint:string,env:NodeJS.ProcessEnv=process.env,now=Date.now(),
):number{
  if(resolveSlippageMode(env)==='manual')return manualSlippageBps(env);
  const record=failures.get(venue+':'+mint);
  // Feedback expires: old volatility must not permanently increase costs.
  const additions=record && now-record.at<120_000
    ?Math.min(200,record.count*50):0;
  return Math.min(MAX_SLIPPAGE_BPS,BASE[venue]+additions);
}
export function recordFinalizedSlippageRejection(
  venue:Exclude<SlippageVenue,'jupiter-order'|'jupiter-build'>,
  mint:string,now=Date.now(),
):void{
  const key=venue+':'+mint;
  const old=failures.get(key);
  failures.set(key,{count:old&&now-old.at<120_000?Math.min(4,old.count+1):1,at:now});
}
export function recordFinalizedSlippageSuccess(
  venue:Exclude<SlippageVenue,'jupiter-order'|'jupiter-build'>,
  mint:string,
):void{
  const key=venue+':'+mint,prior=failures.get(key);
  if(prior){
    if(prior.count<=1)failures.delete(key);
    else failures.set(key,{count:prior.count-1,at:prior.at});
  }
}
