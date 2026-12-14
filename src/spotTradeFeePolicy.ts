/**
 * Pure fee arithmetic for separately authorized spot transactions.
 *
 * Funding and wallet rotation are not billable trading transactions.
 * This module does not broadcast transfers, collect funds or treat a quote
 * as proof of settlement. Interactive spot orders verify immediate fee payment;
 * bot laps accrue finalized swap fees and settle during atomic wallet returns.
 */
export const SPOT_TRADE_FEE_BPS=50 as const; // 0.5%, fixed policy.
const MAX_U64=(1n<<64n)-1n;
const BPS_DENOMINATOR=10000n;

export interface SpotTradeFeeQuote {
  rateBps:typeof SPOT_TRADE_FEE_BPS;
  notionalSolLamports:string;
  feeLamports:string;
  basis:'buy-input-sol'|'sell-gross-output-sol';
  status:'calculated-not-collected';
}
function checkedUnsignedLamports(input:string,name:string):bigint{
  if(typeof input!=='string'||!/^[1-9][0-9]*$/.test(input))
    throw Error('SPOT_TRADE_FEE_INVALID_'+name);
  const value=BigInt(input);
  if(value>MAX_U64)throw Error('SPOT_TRADE_FEE_U64_OVERFLOW_'+name);
  return value;
}
/** Round upwards to the nearest lamport, never beyond the specified 0.5% rate
 * by more than a single indivisible lamport. This only CALCULATES the charge.
 */
export function quoteSpotTradeFee(
  direction:'buy'|'sell',notionalSolLamports:string,
):SpotTradeFeeQuote{
  if(direction!=='buy'&&direction!=='sell')
    throw Error('SPOT_TRADE_FEE_INVALID_DIRECTION');
  const notional=checkedUnsignedLamports(notionalSolLamports,'SOL_NOTIONAL');
  const fee=(notional*BigInt(SPOT_TRADE_FEE_BPS)+BPS_DENOMINATOR-1n)/
    BPS_DENOMINATOR;
  if(fee<=0n||fee>MAX_U64)
    throw Error('SPOT_TRADE_FEE_INVALID_CALCULATION');
  return {
    rateBps:SPOT_TRADE_FEE_BPS,
    notionalSolLamports:notional.toString(),
    feeLamports:fee.toString(),
    basis:direction==='buy'?'buy-input-sol':'sell-gross-output-sol',
    status:'calculated-not-collected',
  };
}
/** For sell receipts, derive gross swap SOL proceeds from finalized wallet SOL
 * delta + that swap transaction's network fee. This MUST NOT be used when an
 * extra SOL transfer (for instance a Jito tip or a platform fee) is included
 * in the measured wallet delta: use a parsed transaction instead.
 */
export function grossSpotSellProceedsFromReceipt(
  netSolCreditLamports:string,networkFeeLamports:string,
):string{
  const net=checkedUnsignedLamports(netSolCreditLamports,'NET_SOL_CREDIT');
  const network=checkedUnsignedLamports(networkFeeLamports,'NETWORK_FEE');
  const gross=net+network;
  if(gross>MAX_U64)throw Error('SPOT_TRADE_FEE_GROSS_OVERFLOW');
  return gross.toString();
}
