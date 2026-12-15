/**
 * Native PumpSwap AMM pAMMBay6... error 6004 is ExceededSlippage (official
 * pump-public-docs/idl/pump_amm.json), NOT the identically numbered error
 * on the separate Pump.fun bonding-curve program.
 *
 * Only an independently finalized ORIGINAL signed transaction with an exact
 * PumpSwap program-failed log can be skipped. Missing RPC receipts, unrelated
 * program errors, uncertain signatures and Pump.fun are NEVER auto-retried.
 */
import type {Connection} from '@solana/web3.js';

const PUMP_AMM='pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const PUMP_AMM_SLIPPAGE=6004;
const FAILED=/^SWAP_ONCHAIN_FAILED: signature ([1-9A-HJ-NP-Za-km-z]{60,100}): (.+)$/;
const PROGRAM_FAILED_LOG='Program '+PUMP_AMM+' failed: custom program error: 0x1774';

export class FinalizedPumpSwapSlippageError extends Error {
  readonly originalSignature:string;
  constructor(signature:string){
    super('PUMPSWAP_FINALIZED_EXCEEDED_SLIPPAGE: '+signature);
    this.name='FinalizedPumpSwapSlippageError';
    this.originalSignature=signature;
  }
}
export function isFinalizedPumpSwapSlippageError(
  value:unknown,
):value is FinalizedPumpSwapSlippageError{
  return value instanceof FinalizedPumpSwapSlippageError;
}
function isNative6004(value:unknown):boolean {
  if(!value || typeof value!=='object'||Array.isArray(value))return false;
  const ix=(value as {InstructionError?:unknown}).InstructionError;
  return Array.isArray(ix)&&ix.length===2&&Number.isSafeInteger(ix[0])&&
    ix[1]!==null&&typeof ix[1]==='object'&&!Array.isArray(ix[1])&&
    Object.keys(ix[1]).length===1&&
    (ix[1] as {Custom?:unknown}).Custom===PUMP_AMM_SLIPPAGE;
}
export async function finalizedPumpSwapSlippageReceipt(
  error:unknown,
  conn:Pick<Connection,'getTransaction'>,
):Promise<FinalizedPumpSwapSlippageError|null>{
  const msg=error instanceof Error?error.message:'';
  const match=FAILED.exec(msg);
  if(!match)return null;
  let status:unknown;
  try{status=JSON.parse(match[2])}catch{return null}
  if(!isNative6004(status))return null;

  // The signed transport has already recorded a FAILED original signature.
  // A second independent transaction read establishes that the SAME error
  // came from the PumpSwap program, not from another instruction/program.
  for(let attempt=0;attempt<10;attempt++){
    let receipt:Awaited<ReturnType<Connection['getTransaction']>>|null=null;
    try{
      receipt=await conn.getTransaction(match[1],{
        commitment:'finalized',maxSupportedTransactionVersion:0,
      });
    }catch{/* transient RPC read failure; never create a new transaction */}
    if(receipt){
      const err=receipt.meta?.err;
      if(!Number.isSafeInteger(receipt.slot)||receipt.slot<=0||
         receipt.transaction?.signatures?.[0]!==match[1]||
         !isNative6004(err)||
         !Array.isArray(receipt.meta?.logMessages)||
         !receipt.meta.logMessages.some(x=>x.includes(PROGRAM_FAILED_LOG)))
        return null;
      return new FinalizedPumpSwapSlippageError(match[1]);
    }
    if(attempt<9)await new Promise<void>(resolve=>setTimeout(resolve,450));
  }
  return null;
}
