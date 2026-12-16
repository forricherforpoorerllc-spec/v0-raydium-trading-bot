/**
 * Fail closed before a distinct signed trade can be constructed after an
 * unresolved or non-retryable failure. In particular, an existing on-disk
 * signature journal is NOT an ordinary transient builder error: the previous
 * signature may have reached the network before the last worker crashed.
 *
 * This is only a retry-classification guard. It does not build or submit trades.
 */
export function isUnsafeToRetrySwapError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /SWAP_OUTCOME_UNKNOWN|CUSTODY_OUTCOME_UNKNOWN|SWAP_ONCHAIN_FAILED|SWAP_RPC_SIGNED_SIGNATURE_MISMATCH|SWAP_SIGNED_FEE_PAYER_REQUIRED|SWAP_FEE_PAYER_MISMATCH|PUMPPORTAL_TX_UNSAFE|PUMP_MARKET_MINT_MISMATCH|PUMP_MARKET_UNVERIFIED|PUMP_UNSUPPORTED_QUOTE_MINT|PUMP_CURVE_COMPLETE|PumpPortal API 400|submitted but|Outcome UNKNOWN|PumpSwap tx failed on-chain|TRADE_JOURNAL|Invalid trade journal session ID|Malformed trade journal|Trade receipt identity mismatch|Cannot overwrite terminal trade receipt|Unsigned trade receipt|\bEEXIST\b|\bENOSPC\b|\bEROFS\b|\bEACCES\b/i.test(message);
}
