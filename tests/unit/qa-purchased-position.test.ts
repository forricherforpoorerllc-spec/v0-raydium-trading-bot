/**
 * One-shot live QA should not force liquidation of tokens already held.
 * Only a new finalized purchase is eligible for that run's test sale.
 */
import { exactPurchasedAmount, assertSoldOnlyNewPurchase } from '../../src/qaPurchasedPosition'

describe('live acceptance position accounting with pre-existing holdings', () => {
  test('retains existing RAY and sells only newly purchased tokens', () => {
    const baseline = 49775n
    const afterNewBuy = 110500n
    const newUnits = 60725n
    const result = exactPurchasedAmount(baseline, afterNewBuy, newUnits, 6)
    expect(result.purchasedBaseUnits).toBe(newUnits)
    expect(result.adapterAmount).toBe(0.060725)
    expect(() => assertSoldOnlyNewPurchase(baseline, baseline, newUnits, -newUnits)).not.toThrow()
  })

  test('works when wallet starts with no token position', () => {
    const result = exactPurchasedAmount(0n, 500000n, 500000n, 6)
    expect(result.adapterAmount).toBe(0.5)
    expect(() => assertSoldOnlyNewPurchase(0n, 0n, 500000n, -500000n)).not.toThrow()
  })

  test('rejects a buy receipt that does not match the wallet balance change', () => {
    expect(() => exactPurchasedAmount(49775n, 110500n, 110500n, 6)).toThrow(/MATCH_FINALIZED/)
  })

  test('rejects selling existing inventory alongside the test purchase', () => {
    expect(() => assertSoldOnlyNewPurchase(49775n, 0n, 60725n, -110500n)).toThrow(/EXACT_NEW/)
  })

  test('rejects a partial test sale', () => {
    expect(() => assertSoldOnlyNewPurchase(49775n, 60000n, 60725n, -50500n)).toThrow(/EXACT_NEW/)
  })

  test('rejects a missing receipt and invalid decimal precision', () => {
    expect(() => exactPurchasedAmount(100n, 100n, 0n, 6)).toThrow(/MATCH_FINALIZED/)
    expect(() => exactPurchasedAmount(100n, 200n, 100n, 19)).toThrow(/DECIMALS/)
  })

  test('refuses unrepresentable precision at the adapter number boundary', () => {
    expect(() => exactPurchasedAmount(0n, 9007199254740993n, 9007199254740993n, 0))
      .toThrow(/ADAPTER_CANNOT/)
  })
})
