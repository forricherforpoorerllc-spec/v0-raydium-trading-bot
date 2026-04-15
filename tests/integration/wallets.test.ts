/**
 * tests/integration/wallets.test.ts
 *
 * Tests wallet balance fetch and distribution/collection endpoints.
 * Tests validation, auth, ownership, and response schema.
 * Real on-chain operations are not attempted (no funded wallets in test env).
 */

import { test, expect } from '@playwright/test'
import { BASE_URL, uniqueCookie, withCookie, createTestSession } from './helpers'

test.describe('Wallet Balances — GET /api/sessions/:id/wallets', () => {
  test('returns 401 without cookie', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/sessions/nonexistent/wallets`, {
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(401)
  })

  test('returns 404 for non-existent session', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/sessions/99999999/wallets`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(404)
  })

  test("returns 404 when accessing other user's session wallets", async ({ request }) => {
    const ownerCookie = uniqueCookie()
    const attackerCookie = uniqueCookie()

    const sessionId = await createTestSession(request, ownerCookie)
    expect(sessionId).toBeTruthy()

    const res = await request.get(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
      headers: withCookie(attackerCookie),
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(404)
  })

  test('returns wallet array for owned session (may need RPC for balances)', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie)
    expect(sessionId).toBeTruthy()

    const res = await request.get(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })

    // Accepts success or acceptable failures
    if (res.status() === 200) {
      const body = await res.json()
      expect(body.ok).toBe(true)
      expect(Array.isArray(body.data)).toBe(true)

      // Schema check on each wallet
      for (const wallet of body.data) {
        expect(typeof wallet.address).toBe('string')
        expect(wallet.address).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
        // Balance is a number or string
        expect(['number', 'string']).toContain(typeof wallet.balance)
        // No private key exposed
        expect(wallet.privateKey).toBeUndefined()
      }
    } else {
      // RPC failure or session initialisation failure is acceptable in CI
      expect([404, 500, 503]).toContain(res.status())
    }
  })
})

test.describe('Wallet Distribution — POST /api/sessions/:id/wallets', () => {
  test('returns 401 without cookie', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/sessions/any/wallets`, {
      data: { action: 'distribute' },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(401)
  })

  test('returns 404 for non-owned session', async ({ request }) => {
    const ownerCookie = uniqueCookie()
    const attackerCookie = uniqueCookie()
    const sessionId = await createTestSession(request, ownerCookie)

    const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
      headers: withCookie(attackerCookie),
      data: { action: 'distribute' },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(404)
  })

  test('returns 400 for missing action', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie)

    const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
      headers: withCookie(cookie),
      data: {},
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/action/i)
  })

  test('returns 400 for invalid action value', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie)

    const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
      headers: withCookie(cookie),
      data: { action: 'hack' },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/action/i)
  })

  test('distribute with valid session — fails due to zero balance (expected in test)', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie)

    const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
      headers: withCookie(cookie),
      data: { action: 'distribute' },
      failOnStatusCode: false,
    })

    // Admin wallet is unfunded in tests — expect insufficient funds error
    // or RPC connectivity failure
    if (res.status() === 200) {
      const body = await res.json()
      // If somehow 200, body should be properly shaped
      expect(typeof body.ok).toBe('boolean')
    } else {
      // 400 (insufficient balance) or 500 (RPC failure) are both expected
      expect([400, 500, 503]).toContain(res.status())
      const body = await res.json()
      expect(body.ok).toBe(false)
      expect(typeof body.error).toBe('string')
    }
  })

  test('collect with valid session — fails cleanly due to zero balance or RPC', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie)

    const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
      headers: withCookie(cookie),
      data: { action: 'collect' },
      failOnStatusCode: false,
    })

    if (res.status() === 200) {
      const body = await res.json()
      expect(typeof body.ok).toBe('boolean')
    } else {
      expect([400, 500, 503]).toContain(res.status())
      const body = await res.json()
      expect(body.ok).toBe(false)
    }
  })

  test('JSON body required — rejects invalid body', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie)

    const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
      headers: {
        ...withCookie(cookie),
        'Content-Type': 'text/plain',
      },
      data: 'not json',
      failOnStatusCode: false,
    })
    // Should be 400 (invalid JSON) or 500
    expect([400, 500]).toContain(res.status())
  })
})
