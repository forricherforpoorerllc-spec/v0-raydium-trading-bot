/**
 * tests/integration/freeze.test.ts
 *
 * Tests the freeze service — holder lookup and freeze/thaw actions.
 * Tests validation, error handling, schema correctness, and auth.
 * On-chain operations are not executed (no signing key available in tests).
 */

import { test, expect } from '@playwright/test'
import { BASE_URL, uniqueCookie, withCookie } from './helpers'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'

// USDC mint — a real SPL token with many holders
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

test.describe('Freeze Holders — GET /api/freeze/holders', () => {
  test('returns 400 for missing mint', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/freeze/holders`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/mint/i)
  })

  test('returns 400 for invalid mint address', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/freeze/holders?mint=not-a-pubkey!`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('valid mint — returns holders array or 500 (RPC issue)', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(
      `${BASE_URL}/api/freeze/holders?mint=${encodeURIComponent(USDC_MINT)}`,
      { headers: withCookie(cookie), failOnStatusCode: false },
    )
    // Accept success or RPC error (no real RPC in test env)
    if (res.status() === 200) {
      const body = await res.json()
      expect(body.ok).toBe(true)
      expect(Array.isArray(body.data)).toBe(true)
      expect(typeof body.isToken2022).toBe('boolean')
      // Holder schema check
      if (body.data.length > 0) {
        const holder = body.data[0]
        expect(typeof holder.tokenAccount).toBe('string')
        expect(typeof holder.owner).toBe('string')
        expect(typeof holder.balance).toBe('string')
        expect(typeof holder.isFrozen).toBe('boolean')
      }
    } else {
      expect([500, 503]).toContain(res.status())
    }
  })

  test('holders are returned sorted by balance descending', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(
      `${BASE_URL}/api/freeze/holders?mint=${encodeURIComponent(USDC_MINT)}`,
      { headers: withCookie(cookie), failOnStatusCode: false },
    )
    if (res.status() === 200) {
      const body = await res.json()
      const holders = body.data
      if (holders.length >= 2) {
        // BigInt comparison
        for (let i = 0; i < holders.length - 1; i++) {
          const curr = BigInt(holders[i].balance)
          const next = BigInt(holders[i + 1].balance)
          expect(curr >= next).toBe(true)
        }
      }
    }
  })
})

test.describe('Freeze Action — POST /api/freeze/action', () => {
  test('returns 400 for missing required fields', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.post(`${BASE_URL}/api/freeze/action`, {
      headers: withCookie(cookie),
      data: { action: 'freeze' }, // missing mint and adminPrivateKey
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/required/i)
  })

  test('returns 400 for invalid action', async ({ request }) => {
    const cookie = uniqueCookie()
    const keypair = Keypair.generate()
    const res = await request.post(`${BASE_URL}/api/freeze/action`, {
      headers: withCookie(cookie),
      data: {
        action: 'invalidAction',
        mint: USDC_MINT,
        adminPrivateKey: bs58.encode(keypair.secretKey),
      },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/action/i)
  })

  test('returns 400 for invalid mint address', async ({ request }) => {
    const cookie = uniqueCookie()
    const keypair = Keypair.generate()
    const res = await request.post(`${BASE_URL}/api/freeze/action`, {
      headers: withCookie(cookie),
      data: {
        action: 'freeze',
        mint: 'not-valid',
        adminPrivateKey: bs58.encode(keypair.secretKey),
        tokenAccount: USDC_MINT,
      },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/mint/i)
  })

  test('returns 400 for invalid adminPrivateKey', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.post(`${BASE_URL}/api/freeze/action`, {
      headers: withCookie(cookie),
      data: {
        action: 'freeze',
        mint: USDC_MINT,
        adminPrivateKey: 'not-a-valid-key',
        tokenAccount: USDC_MINT,
      },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/adminPrivateKey/i)
  })

  test('single freeze/thaw requires tokenAccount', async ({ request }) => {
    const cookie = uniqueCookie()
    const keypair = Keypair.generate()
    const res = await request.post(`${BASE_URL}/api/freeze/action`, {
      headers: withCookie(cookie),
      data: {
        action: 'freeze',
        mint: USDC_MINT,
        adminPrivateKey: bs58.encode(keypair.secretKey),
        // tokenAccount intentionally missing
      },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/tokenAccount/i)
  })

  test('valid request with real keypair — proceeds to on-chain (returns 404 if mint not found)', async ({ request }) => {
    const cookie = uniqueCookie()
    const keypair = Keypair.generate()
    // Use a random mint that doesn't exist
    const { PublicKey } = await import('@solana/web3.js')
    const nonExistentMint = Keypair.generate().publicKey.toBase58()

    const res = await request.post(`${BASE_URL}/api/freeze/action`, {
      headers: withCookie(cookie),
      data: {
        action: 'freeze',
        mint: nonExistentMint,
        adminPrivateKey: bs58.encode(keypair.secretKey),
        tokenAccount: USDC_MINT,
      },
      failOnStatusCode: false,
    })
    // Should reach on-chain check and fail with 404 (mint not found) or 500 (RPC)
    expect([404, 500, 503]).toContain(res.status())
  })
})
