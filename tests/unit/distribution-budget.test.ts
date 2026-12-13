import {
  calculateDistributionBudget, requestedSolToLamports,
  WALLET_DISTRIBUTION_FEE_BUFFER_LAMPORTS,
} from '../../lib/distribution-budget'

describe('shared SOL distribution budget — no broadcast', () => {
  it.each([1, 20, 100])('includes all funding charges for %i trading wallets', walletCount => {
    const requestedLamports = requestedSolToLamports(1)
    const r = calculateDistributionBudget({ requestedLamports, walletCount, feeBps: 150, includeTokenAtaReserve: false })
    expect(r.requestedLamports).toBe(1_000_000_000)
    expect(r.feeLamports).toBe(15_000_000)
    expect(r.txFeeBufferLamports).toBe((walletCount + 1) * WALLET_DISTRIBUTION_FEE_BUFFER_LAMPORTS)
    expect(r.requiredLamports).toBe(r.requestedLamports + r.feeLamports + r.txFeeBufferLamports)
    expect(r.requiredLamports).toBeGreaterThan(1_010_000_000)
  })

  it('reserves token ATA costs only when the distribution will create token accounts', () => {
    const args = { requestedLamports: 1_000_000_000, walletCount: 20, feeBps: 150 }
    const base = calculateDistributionBudget({ ...args, includeTokenAtaReserve: false })
    const tokens = calculateDistributionBudget({ ...args, includeTokenAtaReserve: true })
    expect(tokens.requiredLamports - base.requiredLamports).toBe(60_000_000)
  })

  it('preserves exact floor rounding of allocation fee, without floating drift', () => {
    const r = calculateDistributionBudget({ requestedLamports: 123_456_789, walletCount: 1, feeBps: 150, includeTokenAtaReserve: false })
    expect(r.feeLamports).toBe(1_851_851)
  })

  it.each([
    { requestedLamports: 0, walletCount: 1, feeBps: 150, includeTokenAtaReserve: false },
    { requestedLamports: 1, walletCount: 0, feeBps: 150, includeTokenAtaReserve: false },
    { requestedLamports: 1, walletCount: 101, feeBps: 150, includeTokenAtaReserve: false },
    { requestedLamports: 1, walletCount: 1.5, feeBps: 150, includeTokenAtaReserve: false },
    { requestedLamports: 1, walletCount: 1, feeBps: Number.NaN, includeTokenAtaReserve: false },
    { requestedLamports: 1, walletCount: 1, feeBps: 10001, includeTokenAtaReserve: false },
    { requestedLamports: Number.MAX_SAFE_INTEGER, walletCount: 1, feeBps: 150, includeTokenAtaReserve: true },
  ])('rejects invalid or unsafe budget input %#', args => {
    expect(() => calculateDistributionBudget(args)).toThrow()
  })

  it('refuses rounded-to-zero and unsafe SOL requests', () => {
    expect(() => requestedSolToLamports(0.0000000001)).toThrow()
    expect(() => requestedSolToLamports(Number.POSITIVE_INFINITY)).toThrow()
    expect(() => requestedSolToLamports(-1)).toThrow()
  })
})
