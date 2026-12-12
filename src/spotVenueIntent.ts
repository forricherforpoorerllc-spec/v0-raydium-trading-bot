/**
 * Spot route-to-adapter binding for independently authorized single-wallet
 * trading. Fails closed on any cross-DEX or cross-mint dispatch.
 *
 * A Jupiter route that crosses Meteora/Orca/Raydium internally is executed
 * ONLY as the exact signed Jupiter v0 order. The bot must NEVER pass that
 * route into a direct Raydium pool adapter.
 */
import {PublicKey} from '@solana/web3.js';
import type {JupiterPreparedSpotOrder} from './jupiterOrder';

export type SpotVenue = 'raydium-direct' | 'jupiter';
export interface SwapIntent {
  inputMint: string;
  outputMint: string;
  inputAmountBaseUnits: string;
  owner: string;
}
export interface DirectCpmmMarket {
  id: string;
  programId: string;
  mintA: {address: string};
  mintB: {address: string};
}
const WSOL='So11111111111111111111111111111111111111112';
const CPMM_PROGRAM='CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C';
const MAX_U64=(1n<<64n)-1n;
function canonical(text:string,label:string):string {
  try {const key=new PublicKey(text).toBase58();if(key!==text)throw Error();return key;}
  catch {throw Error('SPOT_DISPATCH_INVALID_'+label);}
}
function amount(text:string):void {
  if(typeof text!=='string'||!/^[1-9][0-9]*$/.test(text)||BigInt(text)>MAX_U64)
    throw Error('SPOT_DISPATCH_BAD_AMOUNT');
}
export function assertSpotVenueDispatch(
  chosen:SpotVenue,intent:SwapIntent,
  destination:
    {kind:'raydium-direct';pool:DirectCpmmMarket;poolId:string;poolType:'CPMM'} |
    {kind:'jupiter';order:JupiterPreparedSpotOrder}
):void {
  if(chosen!=='raydium-direct'&&chosen!=='jupiter')
    throw Error('SPOT_DISPATCH_UNKNOWN_VENUE');
  if(!destination||destination.kind!==chosen)
    throw Error('SPOT_DISPATCH_CROSS_VENUE_BLOCKED');
  const input=canonical(intent.inputMint,'INPUT');
  const output=canonical(intent.outputMint,'OUTPUT');
  const owner=canonical(intent.owner,'OWNER');
  amount(intent.inputAmountBaseUnits);
  if(input===output||(input!==WSOL&&output!==WSOL))
    throw Error('SPOT_DISPATCH_UNSUPPORTED_PAIR');
  if(destination.kind==='raydium-direct'){
    const pool=destination.pool;
    if(destination.poolType!=='CPMM'||pool?.programId!==CPMM_PROGRAM||
      canonical(destination.poolId,'POOL')!==canonical(pool?.id,'POOL_ID'))
      throw Error('SPOT_DISPATCH_DIRECT_POOL_PROGRAM_MISMATCH');
    const a=canonical(pool.mintA?.address,'POOL_MINT_A');
    const b=canonical(pool.mintB?.address,'POOL_MINT_B');
    if(!((a===input&&b===output)||(a===output&&b===input)))
      throw Error('SPOT_DISPATCH_DIRECT_POOL_MINT_MISMATCH');
    return;
  }
  const order=destination.order;
  if(!order||order.source!=='jupiter-v2-unexecuted-order'||
    order.router!=='metis'||order.messageVersion!=='v0'||
    order.signed!==false||order.broadcast!==false||
    order.readyForAutomaticExecution!==false||
    order.inputMint!==input||order.outputMint!==output||
    order.inputAmountBaseUnits!==intent.inputAmountBaseUnits||
    order.taker!==owner||order.feePayer!==owner||
    order.requiredSigners.length!==1||order.requiredSigners[0]!==owner||
    typeof order.transactionBase64!=='string'||order.transactionBase64.length<100)
    throw Error('SPOT_DISPATCH_JUPITER_ORDER_INTENT_MISMATCH');
  amount(order.expectedOutputAmountBaseUnits);
}
