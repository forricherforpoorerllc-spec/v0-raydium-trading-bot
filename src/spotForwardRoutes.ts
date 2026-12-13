/**
 * Pure automatic selector for independently authorized single-wallet spot orders.
 * Three distinct execution ADAPTERS: Raydium CPMM, Jupiter Order, Jupiter Build.
 * A Jupiter-internal Raydium pool remains a Jupiter transaction, not a direct
 * Raydium transaction. This module NEVER signs or broadcasts.
 */
import {quoteSpotTradeFee} from './spotTradeFeePolicy';

export type ForwardVenue='raydium-direct'|'jupiter-order'|'jupiter-build';
export type ForwardRouter='metis'|'dflow'|'jupiterz'|'okx'|'cpmm';
export interface ForwardQuote {
  venue:ForwardVenue; router:ForwardRouter;
  inputMint:string;outputMint:string;inputAmountBaseUnits:string;
  expectedOutputBaseUnits:string;estimatedNativeFeeLamports:string;
  observedAtMs:number;
}
export interface ForwardSelection{
  venue:ForwardVenue;router:ForwardRouter;comparedCount:number;
  score:string;reason:'highest-net-output'|'only-executable';
}
const SOL='So11111111111111111111111111111111111111112';
const U64=(1n<<64n)-1n;
function amount(x:string,zero=false):bigint{
  if(typeof x!=='string'||!(zero?/^(0|[1-9][0-9]*)$/:/^[1-9][0-9]*$/).test(x))
    throw Error('FORWARD_SPOT_BAD_QUANTITY');
  const v=BigInt(x);
  if(v>U64)throw Error('FORWARD_SPOT_U64_EXCEEDED');
  return v;
}
export function chooseForwardSpotRoute(
  request:{inputMint:string;outputMint:string;inputAmountBaseUnits:string},
  quotes:readonly ForwardQuote[],options:{nowMs?:number;maxAgeMs?:number}={},
):ForwardSelection{
  if(!request||request.inputMint===request.outputMint||
    (request.inputMint!==SOL&&request.outputMint!==SOL))
    throw Error('FORWARD_SPOT_UNSUPPORTED_PAIR');
  const input=amount(request.inputAmountBaseUnits);
  const now=options.nowMs??Date.now(),maxAge=options.maxAgeMs??12000;
  if(!Number.isSafeInteger(now)||!Number.isSafeInteger(maxAge)||maxAge<1||maxAge>30000)
    throw Error('FORWARD_SPOT_INVALID_POLICY');
  const seen=new Set<string>();
  let best:ForwardSelection|null=null;
  for(const q of quotes){
    if(!q||!['raydium-direct','jupiter-order','jupiter-build'].includes(q.venue)||
      q.inputMint!==request.inputMint||q.outputMint!==request.outputMint||
      q.inputAmountBaseUnits!==request.inputAmountBaseUnits||
      !Number.isSafeInteger(q.observedAtMs)||q.observedAtMs>now+500||
      now-q.observedAtMs>maxAge||seen.has(q.venue))
      throw Error('FORWARD_SPOT_INVALID_ROUTE_OR_STALE_QUOTE');
    if(q.venue==='raydium-direct'&&q.router!=='cpmm'||
       q.venue==='jupiter-build'&&q.router!=='metis'||
       q.venue==='jupiter-order'&&!['metis','dflow'].includes(q.router))
      throw Error('FORWARD_SPOT_UNTESTED_ROUTER_NOT_EXECUTABLE');
    seen.add(q.venue);
    const out=amount(q.expectedOutputBaseUnits),fee=amount(q.estimatedNativeFeeLamports,true);
    if(fee>100000n)throw Error('FORWARD_SPOT_FEE_CAP');
    // Compare the expected amount actually retained after the common
    // 0.5% platform charge and venue/network costs. Pure quote arithmetic:
    // NOT evidence of collection or finalized balance.
    const isBuy=request.inputMint===SOL;
    const platformFee=BigInt(quoteSpotTradeFee(isBuy?'buy':'sell',
      isBuy?request.inputAmountBaseUnits:q.expectedOutputBaseUnits).feeLamports);
    const score=isBuy?
      out*input/(input+fee+platformFee):
      out>fee+platformFee?out-fee-platformFee:0n;
    if(score<=0n)throw Error('FORWARD_SPOT_NO_NET_VALUE');
    if(!best||score>BigInt(best.score)||
      score===BigInt(best.score)&&q.venue<best.venue){
      best={venue:q.venue,router:q.router,comparedCount:0,
        score:score.toString(),reason:'highest-net-output'};
    }
  }
  if(!best)throw Error('FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE');
  return {...best,comparedCount:seen.size,
    reason:seen.size===1?'only-executable':'highest-net-output'};
}
