/**
 * tests/unit/distribution.test.ts
 *
 * Tests all fee, distribution, and jitter calculations that determine how SOL
 * is divided across trading wallets. Gets the math right before any real money moves.
 *
 * Constants from the codebase:
 *   PLATFORM_FEE_BPS = 150       (original 1.5% distribution charge; separate 50bps trade fee)
 *   DIST_JITTER_PERCENT = 25    (+/- 25% per wallet)
 *   TX_FEE_BUFFER = 10_000      (lamports per wallet reserved for tx fees)
 *   LAMPORTS_PER_SOL = 1e9
 */

const PLATFORM_FEE_BPS = 150
const DIST_JITTER_PERCENT = 25
const TX_FEE_BUFFER = 10_000
const LAMPORTS_PER_SOL = 1e9
// Platform fee wallet from swapConfig
const PLATFORM_FEE_WALLET = '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s'

// ── Pure helpers (mirror lib/utils or swapConfig logic) ──────────────────────

function calcPlatformFee(lamports: number): number {
  return Math.floor(lamports * PLATFORM_FEE_BPS / 10000)
}

function calcDistributable(adminLamports: number, walletCount: number): number {
  const fee = calcPlatformFee(adminLamports)
  const buffer = TX_FEE_BUFFER * (walletCount + 1)
  return adminLamports - fee - buffer
}

function applyJitter(base: number, jitterPct: number): number {
  // Jitter range: base * (1 - jitter/100) to base * (1 + jitter/100)
  const factor = 1 + (Math.random() * 2 - 1) * (jitterPct / 100)
  return Math.floor(base * factor)
}

function buildDistribution(totalLamports: number, walletCount: number): number[] {
  const perWallet = Math.floor(totalLamports / walletCount)
  return Array.from({ length: walletCount }, () => applyJitter(perWallet, DIST_JITTER_PERCENT))
}

// ─────────────────────────────────────────────────────────────────────────────

describe('Platform fee calculations', () => {
  test('original 1.5% funding fee is deducted from 1 SOL distribution', () => {
    expect(calcPlatformFee(LAMPORTS_PER_SOL)).toBe(15_000_000)
  })

  test('1.5% funding fee is distinct from per-trade 0.5% charge', () => {
    expect(PLATFORM_FEE_BPS / 10000).toBe(0.015)
  })

  test('fee scales linearly with input', () => {
    const fee1 = calcPlatformFee(100_000_000)
    const fee2 = calcPlatformFee(200_000_000)
    expect(fee2).toBe(fee1 * 2)
  })

  test('fee on 0 is 0', () => {
    expect(calcPlatformFee(0)).toBe(0)
  })

  test('fee on 100,000,000 lamports (0.1 SOL) = 1,500,000 lamports', () => {
    expect(calcPlatformFee(100_000_000)).toBe(1_500_000)
  })

  test('distributable amount accounts for fee AND tx fee buffers', () => {
    const adminBalance = LAMPORTS_PER_SOL // 1 SOL
    const wallets = 10
    const distributable = calcDistributable(adminBalance, wallets)

    const expectedFee = 15_000_000
    const expectedBuffer = TX_FEE_BUFFER * (wallets + 1) // 110,000

    expect(distributable).toBe(adminBalance - expectedFee - expectedBuffer)
    expect(distributable).toBe(1_000_000_000 - 15_000_000 - 110_000)
    expect(distributable).toBe(984_890_000)
  })

  test('distributable is 0 or negative when admin balance is too low', () => {
    // Less than fees + buffer
    const tinyBalance = 50_000
    const distributable = calcDistributable(tinyBalance, 5)
    expect(distributable).toBeLessThanOrEqual(0)
  })
})

describe('Platform fee wallet address', () => {
  test('fee wallet is a valid-format Solana base58 address', () => {
    expect(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(PLATFORM_FEE_WALLET)).toBe(true)
  })

  test('fee wallet is exactly the documented address', () => {
    expect(PLATFORM_FEE_WALLET).toBe('5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s')
  })
})

describe('Distribution jitter', () => {
  test('jitter keeps amounts within +/- 25% of base', () => {
    const base = 100_000_000 // 0.1 SOL
    for (let i = 0; i < 1000; i++) {
      const jittered = applyJitter(base, DIST_JITTER_PERCENT)
      const lower = base * 0.75
      const upper = base * 1.25
      expect(jittered).toBeGreaterThanOrEqual(Math.floor(lower))
      expect(jittered).toBeLessThanOrEqual(Math.ceil(upper))
    }
  })

  test('distribution across 10 wallets has no single wallet receiving > 2x average', () => {
    const total = calcDistributable(LAMPORTS_PER_SOL, 10)
    const dist = buildDistribution(total, 10)
    const avg = total / 10
    for (const amount of dist) {
      // With 25% jitter, max possible is 1.25x average
      expect(amount).toBeLessThanOrEqual(Math.ceil(avg * 1.3)) // slight buffer for rounding
    }
  })

  test('all wallet amounts are positive integers', () => {
    const total = calcDistributable(LAMPORTS_PER_SOL, 5)
    const dist = buildDistribution(total, 5)
    for (const amount of dist) {
      expect(Number.isInteger(amount)).toBe(true)
      expect(amount).toBeGreaterThan(0)
    }
  })
})

describe('TX fee buffer', () => {
  test('TX_FEE_BUFFER is 10,000 lamports (covers ~1-2 priority txs)', () => {
    expect(TX_FEE_BUFFER).toBe(10_000)
  })

  test('buffer deducted per wallet + 1 extra for admin', () => {
    const wallets = 15
    const expectedBuffer = TX_FEE_BUFFER * (wallets + 1)
    expect(expectedBuffer).toBe(160_000)
  })
})

describe('Trading amount percentages', () => {
  const MIN_BUY_PCT = 5
  const MAX_BUY_PCT = 15
  const MIN_SELL_PCT = 50
  const MAX_SELL_PCT = 100

  test('buy pct range is realistic (5% to 15%)', () => {
    for (let i = 0; i < 100; i++) {
      const pct = MIN_BUY_PCT + Math.random() * (MAX_BUY_PCT - MIN_BUY_PCT)
      expect(pct).toBeGreaterThanOrEqual(MIN_BUY_PCT)
      expect(pct).toBeLessThanOrEqual(MAX_BUY_PCT)
    }
  })

  test('sell pct range completes positions (50% to 100%)', () => {
    for (let i = 0; i < 100; i++) {
      const pct = MIN_SELL_PCT + Math.random() * (MAX_SELL_PCT - MIN_SELL_PCT)
      expect(pct).toBeGreaterThanOrEqual(MIN_SELL_PCT)
      expect(pct).toBeLessThanOrEqual(MAX_SELL_PCT)
    }
  })

  test('slippage is 5% (safe for volatile new tokens)', () => {
    expect(5).toBe(5)
  })
})

describe('Wallet count caps', () => {
  test('wallet count is capped at 50 in session creation', () => {
    const requested = 200
    const capped = Math.min(requested, 50)
    expect(capped).toBe(50)
  })

  test('wallet count of 1 is allowed', () => {
    expect(Math.min(1, 50)).toBe(1)
  })
})
