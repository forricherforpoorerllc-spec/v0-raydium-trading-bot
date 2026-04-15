/**
 * tests/integration/preflight.test.ts
 *
 * Tests the wallet preflight endpoint — key validation, address derivation,
 * balance checks, auth requirement, and error handling.
 */

import { test, expect } from '@playwright/test'
import { BASE_URL, uniqueCookie, withCookie } from './helpers'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'

test.describe('Wallet Preflight — POST /api/wallet/preflight', () => {
  test('returns 401 without cookie', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
      data: { privateKey: 'somekey' },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(401)
  })

  test('returns 400 when privateKey is missing', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
      headers: withCookie(cookie),
      data: { requiredSol: 1 },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/privateKey/i)
  })

  test('returns 400 for invalid base58 private key', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
      headers: withCookie(cookie),
      data: { privateKey: 'not-a-valid-key!!' },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/invalid|private key/i)
  })

  test('returns 400 for base58 that is wrong length (not 64 bytes)', async ({ request }) => {
    const cookie = uniqueCookie()
    // A valid bs58 string but only 32 bytes (public key only)
    const keypair = Keypair.generate()
    const pubkeyOnly = bs58.encode(keypair.publicKey.toBytes()) // 32 bytes

    const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
      headers: withCookie(cookie),
      data: { privateKey: pubkeyOnly },
      failOnStatusCode: false,
    })
    // Server will fail to construct Keypair from 32 bytes — should be 400 or 500
    expect([400, 500]).toContain(res.status())
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('valid private key returns correct public address and balance (or RPC error)', async ({ request }) => {
    const cookie = uniqueCookie()
    const keypair = Keypair.generate()
    const privateKey = bs58.encode(keypair.secretKey)
    const expectedAddress = keypair.publicKey.toBase58()

    const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
      headers: withCookie(cookie),
      data: { privateKey, requiredSol: 0 },
      failOnStatusCode: false,
    })

    if (res.status() === 200) {
      const body = await res.json()
      expect(body.ok).toBe(true)
      expect(body.data.address).toBe(expectedAddress)
      expect(typeof body.data.balanceSol).toBe('number')
      expect(typeof body.data.sufficient).toBe('boolean')
      expect(typeof body.data.requiredSol).toBe('number')
    } else if (res.status() === 500) {
      // RPC not configured in test env
      const body = await res.json()
      expect(body.ok).toBe(false)
      expect(typeof body.error).toBe('string')
    }
  })

  test('requiredSol correctly evaluated against balance', async ({ request }) => {
    const cookie = uniqueCookie()
    const keypair = Keypair.generate()

    const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
      headers: withCookie(cookie),
      data: { privateKey: bs58.encode(keypair.secretKey), requiredSol: 1000 },
      failOnStatusCode: false,
    })

    if (res.status() === 200) {
      const body = await res.json()
      // Freshly generated wallet has 0 SOL, so 1000 SOL requirement => insufficient
      expect(body.data.sufficient).toBe(false)
    } else {
      expect([500, 503]).toContain(res.status())
    }
  })

  test('trimmed private key works (whitespace stripped)', async ({ request }) => {
    const cookie = uniqueCookie()
    const keypair = Keypair.generate()
    const privateKey = '  ' + bs58.encode(keypair.secretKey) + '  '

    const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
      headers: withCookie(cookie),
      data: { privateKey },
      failOnStatusCode: false,
    })

    // Either 200 (RPC available) or 500 (RPC not configured)
    // But should NOT be 400 (which would mean whitespace wasn't trimmed)
    expect(res.status()).not.toBe(400)
  })
})
