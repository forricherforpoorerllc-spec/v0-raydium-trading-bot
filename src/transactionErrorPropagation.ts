/**
 * Keep immutable transaction provenance intact when wrapping errors across
 * asynchronous wallet-drain and session boundaries.
 *
 * A confirmed swap with an unsettled separate fee must NOT lose its original
 * signature just because a cleanup layer adds contextual error wording.
 * Never copy signing keys, RPC credentials or user secrets to event metadata.
 */
export type SettlementProvenanceError = Error & {
  cause?: unknown
  feeSettlementStatus?: 'unresolved'
  swapReceipt?: {
    signature?: string
    slot?: number
    [key: string]: unknown
  }
  swapSignature?: string
  swapSlot?: number
  feeSignature?: string
  feeTransferSignature?: string
  jitoGroupSwapSignatures?: string[]
  jitoGroupFailureCount?: number
}

export function withTradingErrorContext(context: string, original: unknown): SettlementProvenanceError {
  const causeMessage = original instanceof Error ? original.message : String(original)
  const result = new Error(context + ': ' + causeMessage) as SettlementProvenanceError
  // Keep the cause available to server-side diagnostics but never enumerable
  // into event JSON, where unrelated task errors could contain credentials.
  Object.defineProperty(result, 'cause', { value: original, enumerable: false })

  if (original && typeof original === 'object') {
    const source = original as Record<string, unknown>
    if (source.feeSettlementStatus === 'unresolved') {
      result.feeSettlementStatus = 'unresolved'
    }
    // The swap receipt is the canonical original on-chain identity. Preserve
    // it as an object rather than manufacturing a second transaction ID.
    if (source.swapReceipt && typeof source.swapReceipt === 'object') {
      result.swapReceipt = source.swapReceipt as SettlementProvenanceError['swapReceipt']
    }
    if (typeof source.swapSignature === 'string') result.swapSignature = source.swapSignature
    if (Number.isSafeInteger(source.swapSlot)) result.swapSlot = source.swapSlot as number
    if (typeof source.feeSignature === 'string') result.feeSignature = source.feeSignature
    if (typeof source.feeTransferSignature === 'string') {
      result.feeTransferSignature = source.feeTransferSignature
    }
    if (Array.isArray(source.jitoGroupSwapSignatures) &&
        source.jitoGroupSwapSignatures.length <= 4 &&
        source.jitoGroupSwapSignatures.every((v: unknown) =>
          typeof v === 'string' && v.length <= 100)) {
      result.jitoGroupSwapSignatures = [...source.jitoGroupSwapSignatures]
    }
    if (Number.isSafeInteger(source.jitoGroupFailureCount) &&
        (source.jitoGroupFailureCount as number) >= 1 &&
        (source.jitoGroupFailureCount as number) <= 4) {
      result.jitoGroupFailureCount = source.jitoGroupFailureCount as number
    }
  }
  return result
}
