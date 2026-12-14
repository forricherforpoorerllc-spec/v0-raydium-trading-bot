import { withTradingErrorContext } from '../../src/transactionErrorPropagation'

describe('wallet-drain error context preserves original settlement identity', () => {
  it('keeps an immutable swap receipt across multiple async wrappers', () => {
    const receipt = { signature: 'original_finalized_swap_signature', slot: 140, feeLamports: '10000' }
    const err = Object.assign(new Error('Fee confirmation unresolved'), {
      feeSettlementStatus: 'unresolved' as const,
      swapReceipt: receipt,
      feeTransferSignature: 'original_fee_attempt',
    })
    const handoff = withTradingErrorContext('Trading handoff failed: 2 tasks', err)
    const drain = withTradingErrorContext('Unable to drain before collection', handoff)
    expect(drain.feeSettlementStatus).toBe('unresolved')
    expect(drain.swapReceipt).toBe(receipt)
    expect(drain.swapReceipt?.signature).toBe('original_finalized_swap_signature')
    expect(drain.swapReceipt?.slot).toBe(140)
    expect(drain.feeTransferSignature).toBe('original_fee_attempt')
    expect(drain.message).toMatch(/Unable to drain before collection/)
    expect(drain.cause).toBe(handoff)
  })
  it('does not falsely mark an ordinary failed task as fee-unresolved', () => {
    const err = withTradingErrorContext('Could not settle', new Error('RPC rejected before signing'))
    expect(err.feeSettlementStatus).toBeUndefined()
    expect(err.swapReceipt).toBeUndefined()
  })
  it('rejects unexpected fee status and preserves no secrets', () => {
    const err = withTradingErrorContext('Error', {
      feeSettlementStatus: 'verified',
      privateKey: 'NEVER_PROPAGATE_THIS',
      swapSignature: 'signature-a',
    })
    expect(err.feeSettlementStatus).toBeUndefined()
    expect((err as any).privateKey).toBeUndefined()
    expect(JSON.stringify(err)).not.toContain('NEVER_PROPAGATE_THIS')
    expect(err.swapSignature).toBe('signature-a')
  })
  it('preserves a four-wallet original-signature set without leaking signer credentials', () => {
    const signatures = ['swap-one','swap-two','swap-three','swap-four']
    const original = Object.assign(new Error('bundle fee unresolved'), {
      feeSettlementStatus: 'unresolved' as const,
      swapReceipt: { signature: signatures[1], slot: 100 },
      jitoGroupSwapSignatures: signatures,
      jitoGroupFailureCount: 1,
      privateKey: 'DO_NOT_EXPOSE_BUNDLE_KEY',
    })
    const wrapped = withTradingErrorContext('wallet task interrupted', original)
    const again = withTradingErrorContext('session failed', wrapped)
    expect(again.feeSettlementStatus).toBe('unresolved')
    expect(again.swapReceipt?.signature).toBe(signatures[1])
    expect(again.jitoGroupSwapSignatures).toEqual(signatures)
    expect(again.jitoGroupFailureCount).toBe(1)
    expect(JSON.stringify(again)).not.toContain('DO_NOT_EXPOSE_BUNDLE_KEY')
  })

})
