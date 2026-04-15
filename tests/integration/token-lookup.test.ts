/**
 * tests/integration/token-lookup.test.ts
 *
 * Tests the /api/token/lookup endpoint — DexScreener integration, address
 * validation, error handling, and response schema. This is the gateway for
 * users to find token pool info before starting a session.
 */

import { test, expect } from '@playwright/test'
import { BASE_URL, uniqueCookie, withCookie } from './helpers'

// A well-known Solana token that should always be on DexScreener.
// Using SOL/USDC pool — if this test fails due to market data, that's OK.
const KNOWN_TOKEN = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' // USDC

test.describe('Token Lookup — GET /api/token/lookup', () => {
  test('returns 400 for missing address', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/token/lookup`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/address/i)
  })

  test('returns 400 for invalid Solana address format', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/token/lookup?address=not-valid!!`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/invalid|address/i)
  })

  test('returns 404 or 502 for address with no pool (brand new wallet address)', async ({ request }) => {
    const cookie = uniqueCookie()
    // A random keypair address will have no DexScreener pool
    const { Keypair } = await import('@solana/web3.js')
    const randomAddr = Keypair.generate().publicKey.toBase58()

    const res = await request.get(`${BASE_URL}/api/token/lookup?address=${encodeURIComponent(randomAddr)}`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    // Should return 404 (no pool) or 502 (DexScreener error) — not 500
    expect([404, 502]).toContain(res.status())
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('returns correct schema for known token (USDC with pool)', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(
      `${BASE_URL}/api/token/lookup?address=${encodeURIComponent(KNOWN_TOKEN)}`,
      { headers: withCookie(cookie), failOnStatusCode: false },
    )

    // Allow 404 if DexScreener is down or the pair is delisted — this test is best-effort
    if (res.status() === 200) {
      const body = await res.json()
      expect(body.ok).toBe(true)
      expect(body.data).toBeDefined()
      expect(typeof body.data.token).toBe('object')
      expect(typeof body.data.token.name).toBe('string')
      expect(typeof body.data.priceUsd).toBe('string')
      expect(typeof body.data.poolInfo).toBe('object')
    } else {
      // 404 or 502 is acceptable if external API is unavailable
      expect([404, 502]).toContain(res.status())
    }
  })

  test('address validation accepts 32-44 char base58 addresses', async ({ request }) => {
    const cookie = uniqueCookie()
    const validLengths = [
      '11111111111111111111111111111111',              // 32 chars (all 1s)
      'So11111111111111111111111111111111111111112',   // 43 chars
      'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // 44 chars
    ]
    for (const addr of validLengths) {
      const res = await request.get(`${BASE_URL}/api/token/lookup?address=${encodeURIComponent(addr)}`, {
        headers: withCookie(cookie),
        failOnStatusCode: false,
      })
      // Should pass address validation (may still return 404/502 for unknown tokens)
      expect([200, 404, 502]).toContain(res.status())
    }
  })

  test('rejects addresses that are too short or too long', async ({ request }) => {
    const cookie = uniqueCookie()
    const bad = [
      'abc',   // too short
      'A'.repeat(50), // too long (but valid chars)
    ]
    for (const addr of bad) {
      const res = await request.get(`${BASE_URL}/api/token/lookup?address=${encodeURIComponent(addr)}`, {
        headers: withCookie(cookie),
        failOnStatusCode: false,
      })
      expect(res.status()).toBe(400)
    }
  })
})
