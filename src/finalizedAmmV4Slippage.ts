/** A specific on-chain REJECTION: Raydium AMM v4 custom error 30.
 * The original signature was finalized with an error and durably recorded
 * as FAILED. This is not a successful swap, and it is not an unknown outcome.
 * The next order must build its own fresh quote; never replay the old bytes.
 */
export class FinalizedAmmV4SlippageError extends Error {
  readonly originalSignature:string;
  constructor(signature:string){
    super('AMMV4_FINALIZED_EXCEEDED_SLIPPAGE: '+signature);
    this.name='FinalizedAmmV4SlippageError';
    this.originalSignature=signature;
  }
}
export function isFinalizedAmmV4SlippageError(
  value:unknown
):value is FinalizedAmmV4SlippageError {
  return value instanceof FinalizedAmmV4SlippageError;
}
