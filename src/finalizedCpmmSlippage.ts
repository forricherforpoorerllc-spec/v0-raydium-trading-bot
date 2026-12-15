/** An independently finalized Raydium CPMM slippage rejection (custom 6005).
 * The signed swap failed on chain and its original signature is durably marked
 * FAILED. No purchase/sale or 50-bps trade fee can have settled.
 * Distinct from RPC unknown, timeout, or any other on-chain failure.
 */
export class FinalizedCpmmSlippageError extends Error {
  readonly originalSignature:string;
  constructor(signature:string) {
    super('CPMM_FINALIZED_EXCEEDED_SLIPPAGE: '+signature);
    this.name='FinalizedCpmmSlippageError';
    this.originalSignature=signature;
  }
}
export function isFinalizedCpmmSlippageError(
  value:unknown,
):value is FinalizedCpmmSlippageError {
  return value instanceof FinalizedCpmmSlippageError;
}
