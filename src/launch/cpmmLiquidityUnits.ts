/**
 * Exact raw-unit allocation for Raydium CPMM pool creation.
 * A Number intermediary loses token base units at typical 9-decimal supplies.
 * No RPC, signing, swaps, or transaction side effects.
 */
const U64=(1n<<64n)-1n
function decimalParts(amount:number,label:string,maxDecimals:number):{raw:bigint,scale:bigint}{
  if(!Number.isFinite(amount)||amount<=0)throw Error('CPMM_INVALID_'+label)
  const text=amount.toString()
  if(!/^\d+(?:\.\d+)?$/.test(text))throw Error('CPMM_INVALID_'+label+'_PRECISION')
  const [whole,fraction='']=text.split('.')
  if(fraction.length>maxDecimals)throw Error('CPMM_INVALID_'+label+'_PRECISION')
  const scale=10n**BigInt(fraction.length)
  return{raw:BigInt(whole)*scale+BigInt(fraction||'0'),scale}
}
export function exactCpmmPoolAmounts(
  supplyUnits:bigint,liquidityTokenPercent:number,initialLiquiditySol:number,
):{tokenUnits:bigint;solLamports:bigint}{
  if(supplyUnits<1n||supplyUnits>U64)throw Error('CPMM_SUPPLY_OUTSIDE_U64')
  const pct=decimalParts(liquidityTokenPercent,'TOKEN_PERCENT',8)
  if(pct.raw>100n*pct.scale)throw Error('CPMM_TOKEN_PERCENT_OVER_100')
  const tokenUnits=supplyUnits*pct.raw/(100n*pct.scale)
  const sol=decimalParts(initialLiquiditySol,'SOL',9)
  const solLamports=sol.raw*1000000000n/sol.scale
  if(tokenUnits<1n||tokenUnits>U64||solLamports<1n||solLamports>U64)
    throw Error('CPMM_POOL_AMOUNT_OUTSIDE_U64')
  return{tokenUnits,solLamports}
}
