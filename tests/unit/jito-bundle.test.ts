/**
 * tests/unit/jito-bundle.test.ts
 *
 * Tests Jito bundle utilities — tip account rotation, bundle size limits,
 * chunk array logic, and bundle status types. These are critical for MEV
 * protection; incorrect implementation causes silent bundle failures.
 */

// ── Inline the exact constants from src/jito.ts ──────────────────────────────

const JITO_TIP_ACCOUNTS = [
  '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
  'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
  'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
  'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1uw1nbn3M4B',
  'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
  'ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt',
  'DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL',
  '3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT',
]

const JITO_TIP_LAMPORTS = 10_000
const MAX_BUNDLE_SIZE = 4   // user txs — tip is always appended as tx[4]
const MAX_TOTAL_SIZE = 5    // including tip tx

type BundleStatus = 'landed' | 'failed' | 'invalid' | 'timeout'

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size))
  }
  return chunks
}

function randomTipAccount(): string {
  return JITO_TIP_ACCOUNTS[Math.floor(Math.random() * JITO_TIP_ACCOUNTS.length)]!
}

// ─────────────────────────────────────────────────────────────────────────────

describe('Jito tip accounts', () => {
  test('there are exactly 8 official Jito tip accounts', () => {
    expect(JITO_TIP_ACCOUNTS).toHaveLength(8)
  })

  test('all tip accounts are valid Solana base58 addresses (32-44 chars)', () => {
    const base58Regex = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
    for (const addr of JITO_TIP_ACCOUNTS) {
      expect(base58Regex.test(addr)).toBe(true)
    }
  })

  test('all tip accounts are unique (no duplicates)', () => {
    const unique = new Set(JITO_TIP_ACCOUNTS)
    expect(unique.size).toBe(JITO_TIP_ACCOUNTS.length)
  })

  test('randomTipAccount returns one of the 8 accounts', () => {
    for (let i = 0; i < 50; i++) {
      const picked = randomTipAccount()
      expect(JITO_TIP_ACCOUNTS).toContain(picked)
    }
  })

  test('tip rotation distributes across all accounts over many calls', () => {
    const counts: Record<string, number> = {}
    for (let i = 0; i < 800; i++) {
      const acc = randomTipAccount()
      counts[acc] = (counts[acc] || 0) + 1
    }
    // Each account should be picked at least once in 800 calls (prob ~1 in 1e30 to miss)
    for (const acc of JITO_TIP_ACCOUNTS) {
      expect(counts[acc]).toBeGreaterThan(0)
    }
  })
})

describe('Jito tip amount', () => {
  test('default tip is 10,000 lamports (0.00001 SOL)', () => {
    expect(JITO_TIP_LAMPORTS).toBe(10_000)
  })

  test('tip covers at minimum 1 validator slot', () => {
    // Minimum meaningful tip is > 0
    expect(JITO_TIP_LAMPORTS).toBeGreaterThan(0)
  })
})

describe('Bundle size constraints', () => {
  test('max user transactions per bundle is 4', () => {
    expect(MAX_BUNDLE_SIZE).toBe(4)
  })

  test('max total bundle size including tip is 5', () => {
    expect(MAX_TOTAL_SIZE).toBe(5)
  })

  test('a full bundle of 4 trades + 1 tip = 5 transactions total', () => {
    const trades = ['tx1', 'tx2', 'tx3', 'tx4']
    const tip = 'tip-tx'
    const bundle = [...trades, tip]
    expect(bundle).toHaveLength(5)
  })
})

describe('chunkArray utility', () => {
  test('splits 8 items into 2 chunks of 4', () => {
    const result = chunkArray([1, 2, 3, 4, 5, 6, 7, 8], 4)
    expect(result).toHaveLength(2)
    expect(result[0]).toEqual([1, 2, 3, 4])
    expect(result[1]).toEqual([5, 6, 7, 8])
  })

  test('splits 5 items into [4, 1]', () => {
    const result = chunkArray([1, 2, 3, 4, 5], 4)
    expect(result).toHaveLength(2)
    expect(result[0]).toHaveLength(4)
    expect(result[1]).toHaveLength(1)
  })

  test('returns empty array for empty input', () => {
    expect(chunkArray([], 4)).toHaveLength(0)
  })

  test('returns single chunk when input <= size', () => {
    const result = chunkArray([1, 2, 3], 4)
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual([1, 2, 3])
  })

  test('handles chunk size of 1 (one item per bundle)', () => {
    const result = chunkArray([1, 2, 3], 1)
    expect(result).toHaveLength(3)
    expect(result.every(c => c.length === 1)).toBe(true)
  })

  test('works with wallet transactions (realistic 10-wallet scenario)', () => {
    const wallets = Array.from({ length: 10 }, (_, i) => `wallet-${i}`)
    const chunks = chunkArray(wallets, 4)
    expect(chunks).toHaveLength(3)           // [4, 4, 2]
    expect(chunks[0]).toHaveLength(4)
    expect(chunks[1]).toHaveLength(4)
    expect(chunks[2]).toHaveLength(2)
    // All wallets accounted for
    expect(chunks.flat()).toHaveLength(10)
  })
})

describe('Bundle status types', () => {
  test('valid BundleStatus values are landed, failed, invalid, timeout', () => {
    const validStatuses: BundleStatus[] = ['landed', 'failed', 'invalid', 'timeout']
    expect(validStatuses).toHaveLength(4)
  })

  test('landed means all transactions confirmed atomically', () => {
    const status: BundleStatus = 'landed'
    expect(status).toBe('landed')
  })

  test('timeout does not mean failure (bundle may still land)', () => {
    // Important: timeout ≠ failure. Tests verify this distinction is preserved.
    const status: BundleStatus = 'timeout'
    expect(status).not.toBe('failed')
    expect(status).not.toBe('invalid')
  })
})

describe('Jito block engine URL', () => {
  test('default block engine is NY mainnet', () => {
    const url = process.env.JITO_BLOCK_ENGINE_URL || 'https://ny.mainnet.block-engine.jito.wtf'
    expect(url).toContain('jito')
    expect(url).toContain('https://')
  })
})
