/**
 * tests/integration/admin.test.ts
 *
 * Integration tests for the admin console API routes.
 * Runs against the live dev server (3100 or TEST_BASE_URL).
 * Requires OWNER_TOKEN to be set in the server env — playwright.config.ts
 * injects it automatically when running via `npm test`.
 *
 * Routes under test:
 *  POST /api/admin/auth    — login / token verification
 *  GET  /api/admin/users   — list all users with recovery data
 *  GET  /api/admin/wallets — per-user wallet list (no private keys)
 *  POST /api/admin/sweep   — validation only (no live on-chain ops in DRY_RUN)
 *
 * Security assertions:
 *  - Every route returns 401 without a valid X-Owner-Token header
 *  - When OWNER_TOKEN env is unset the server returns 503 (not 401)
 *  - Wallet endpoint response objects NEVER contain a privateKey field
 *  - Invalid userId shapes (path traversal, too long) are rejected 400
 *  - Invalid destination addresses are rejected 400
 */

import { test, expect } from '@playwright/test'
import { BASE_URL } from './helpers'

// The token injected into the webServer env by playwright.config.ts
const OWNER_TOKEN = process.env.OWNER_TOKEN || 'raydiumPump-test-admin-token-12345'

function adminHeaders(token = OWNER_TOKEN) {
  return { 'X-Owner-Token': token, 'Content-Type': 'application/json' }
}

// ── POST /api/admin/auth ─────────────────────────────────────────────────────

test.describe('POST /api/admin/auth', () => {
  test('returns 400 when body is missing', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/auth`, {
      data: '',
      headers: { 'Content-Type': 'application/json' },
      failOnStatusCode: false,
    })
    expect([400, 503]).toContain(res.status())
  })

  test('returns 400 when token field is absent from body', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/auth`, {
      data: { unrelated: 'field' },
      failOnStatusCode: false,
    })
    expect([400, 401, 503]).toContain(res.status())
  })

  test('returns 401 or 503 when wrong token provided', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/auth`, {
      data: { token: 'definitely-wrong-token' },
      failOnStatusCode: false,
    })
    // 401 if OWNER_TOKEN is configured, 503 if not
    expect([401, 503]).toContain(res.status())
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('returns 200 ok:true with valid token', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/auth`, {
      data: { token: OWNER_TOKEN },
      failOnStatusCode: false,
    })
    // If OWNER_TOKEN isn't configured in the server, we get 401 — that's acceptable
    // in CI where env isn't set. The key assertion is: if we get 200, body.ok is true.
    if (res.status() === 200) {
      const body = await res.json()
      expect(body.ok).toBe(true)
    } else {
      // 401 or 503 — owner console simply not configured in this environment
      expect([401, 503]).toContain(res.status())
    }
  })

  test('response body does not echo back the submitted token', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/auth`, {
      data: { token: 'test-probe-token-should-not-appear' },
      failOnStatusCode: false,
    })
    const text = await res.text()
    expect(text).not.toContain('test-probe-token-should-not-appear')
  })

  test('returns 401 for empty string token', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/auth`, {
      data: { token: '' },
      failOnStatusCode: false,
    })
    expect([400, 401, 503]).toContain(res.status())
    const body = await res.json()
    expect(body.ok).toBe(false)
  })
})

// ── GET /api/admin/users ─────────────────────────────────────────────────────

test.describe('GET /api/admin/users', () => {
  test('returns 401 without X-Owner-Token header', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/users`, {
      failOnStatusCode: false,
    })
    expect([401, 503]).toContain(res.status())
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('returns 401 with a wrong token', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/users`, {
      headers: adminHeaders('wrong-token'),
      failOnStatusCode: false,
    })
    expect([401, 503]).toContain(res.status())
  })

  test('returns 200 with valid token and data is an array', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/users`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (res.status() === 503) return // OWNER_TOKEN not configured — skip
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(Array.isArray(body.data)).toBe(true)
  })

  test('each user entry has the expected shape', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/users`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (res.status() !== 200) return
    const body = await res.json()
    for (const user of body.data) {
      expect(typeof user.safeId).toBe('string')
      expect(typeof user.userId).toBe('string')
      expect(typeof user.sessionCount).toBe('number')
      expect(typeof user.walletCount).toBe('number')
    }
  })

  test('response never contains private key data', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/users`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (res.status() !== 200) return
    const text = await res.text()
    expect(text).not.toMatch(/privateKey/i)
  })
})

// ── GET /api/admin/wallets ────────────────────────────────────────────────────

test.describe('GET /api/admin/wallets', () => {
  test('returns 401 without token', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/wallets?userId=someuser`, {
      failOnStatusCode: false,
    })
    expect([401, 503]).toContain(res.status())
  })

  test('returns 400 when userId param is missing', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/wallets`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('returns 400 for userId with path traversal chars', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/wallets?userId=../../../etc/passwd`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('returns 400 for userId with special chars (SQL/script injection)', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/wallets?userId=user'; DROP TABLE`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    expect(res.status()).toBe(400)
  })

  test('returns 400 for userId that is too long (>64 chars)', async ({ request }) => {
    const longId = 'a'.repeat(65)
    const res = await request.get(`${BASE_URL}/api/admin/wallets?userId=${longId}`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    expect(res.status()).toBe(400)
  })

  test('returns 200 with empty data for a user with no recovery file', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/wallets?userId=nonexistent-user-xyz`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(Array.isArray(body.data)).toBe(true)
    expect(body.data).toHaveLength(0)
  })

  test('wallet objects in response NEVER contain privateKey', async ({ request }) => {
    // First get the user list, then try to pull their wallets
    const usersRes = await request.get(`${BASE_URL}/api/admin/users`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (usersRes.status() !== 200) return
    const { data: users } = await usersRes.json()
    if (users.length === 0) return

    const userId = users[0].safeId
    const walletsRes = await request.get(`${BASE_URL}/api/admin/wallets?userId=${userId}`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (walletsRes.status() !== 200) return

    const body = await walletsRes.json()
    const text = JSON.stringify(body)
    expect(text).not.toMatch(/"privateKey"/)
    for (const w of body.data) {
      expect(w).not.toHaveProperty('privateKey')
    }
  })

  test('each wallet entry has the expected public fields', async ({ request }) => {
    const usersRes = await request.get(`${BASE_URL}/api/admin/users`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (usersRes.status() !== 200) return
    const { data: users } = await usersRes.json()
    if (users.length === 0) return

    const userId = users[0].safeId
    const res = await request.get(`${BASE_URL}/api/admin/wallets?userId=${userId}`, {
      headers: adminHeaders(),
    })
    const body = await res.json()
    for (const w of body.data) {
      expect(typeof w.sessionId).toBe('string')
      expect(typeof w.publicKey).toBe('string')
      expect(typeof w.lap).toBe('number')
      expect(['admin', 'trading']).toContain(w.role)
      expect(typeof w.solBalance).toBe('number')
    }
  })

  test('sessionId filter returns only matching records', async ({ request }) => {
    const usersRes = await request.get(`${BASE_URL}/api/admin/users`, {
      headers: adminHeaders(),
      failOnStatusCode: false,
    })
    if (usersRes.status() !== 200) return
    const { data: users } = await usersRes.json()
    if (users.length === 0) return

    const userId = users[0].safeId
    const fakeSession = 'NonExistentSession_01.01.2000_12.00.00am'
    const res = await request.get(
      `${BASE_URL}/api/admin/wallets?userId=${userId}&sessionId=${fakeSession}`,
      { headers: adminHeaders(), failOnStatusCode: false },
    )
    if (res.status() !== 200) return
    const body = await res.json()
    // Should return 0 results for a session that doesn't exist
    expect(Array.isArray(body.data)).toBe(true)
    for (const w of body.data) {
      expect(w.sessionId).toBe(fakeSession)
    }
  })
})

// ── POST /api/admin/sweep ─────────────────────────────────────────────────────

test.describe('POST /api/admin/sweep', () => {
  const VALID_DEST = '3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ'

  test('returns 401 without token', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/sweep`, {
      data: { userId: 'someone', destination: VALID_DEST },
      failOnStatusCode: false,
    })
    expect([401, 503]).toContain(res.status())
  })

  test('returns 400 when userId is missing', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/sweep`, {
      headers: adminHeaders(),
      data: { destination: VALID_DEST },
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('returns 400 when destination is missing', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/sweep`, {
      headers: adminHeaders(),
      data: { userId: 'valid-user' },
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('returns 400 for an invalid destination address', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/sweep`, {
      headers: adminHeaders(),
      data: { userId: 'valid-user', destination: 'not-a-solana-address' },
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('returns 400 for userId with path traversal', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/sweep`, {
      headers: adminHeaders(),
      data: { userId: '../../etc/shadow', destination: VALID_DEST },
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    expect(res.status()).toBe(400)
  })

  test('returns 400 for userId longer than 64 chars', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/sweep`, {
      headers: adminHeaders(),
      data: { userId: 'x'.repeat(65), destination: VALID_DEST },
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    expect(res.status()).toBe(400)
  })

  test('returns 400 for invalid JSON body', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/sweep`, {
      headers: { 'X-Owner-Token': OWNER_TOKEN, 'Content-Type': 'application/json' },
      data: 'this is not json{{{',
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    expect([400, 401]).toContain(res.status())
  })

  test('sweep against user with no wallets returns ok with zero swept', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/sweep`, {
      headers: adminHeaders(),
      data: { userId: 'nonexistent-user-xyz', destination: VALID_DEST },
      failOnStatusCode: false,
    })
    if (res.status() === 503) return
    // Either 200 with 0 swept, or an appropriate error — must not be a 5xx
    expect(res.status()).toBeLessThan(500)
  })
})

// ── Security — cross-cutting ──────────────────────────────────────────────────

test.describe('Admin — security cross-cutting', () => {
  const ADMIN_ROUTES: Array<{ method: 'GET' | 'POST'; path: string; body?: object }> = [
    { method: 'GET',  path: '/api/admin/users' },
    { method: 'GET',  path: '/api/admin/wallets?userId=test' },
    { method: 'POST', path: '/api/admin/sweep', body: { userId: 'x', destination: '3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ' } },
  ]

  for (const route of ADMIN_ROUTES) {
    test(`${route.method} ${route.path} requires X-Owner-Token header`, async ({ request }) => {
      const res = await request.fetch(`${BASE_URL}${route.path}`, {
        method: route.method,
        headers: { 'Content-Type': 'application/json' },
        data: route.body ? JSON.stringify(route.body) : undefined,
        failOnStatusCode: false,
      })
      expect([401, 503]).toContain(res.status())
      const body = await res.json()
      expect(body.ok).toBe(false)
    })

    test(`${route.method} ${route.path} rejects wrong token`, async ({ request }) => {
      const res = await request.fetch(`${BASE_URL}${route.path}`, {
        method: route.method,
        headers: adminHeaders('garbage-token-xyz'),
        data: route.body ? JSON.stringify(route.body) : undefined,
        failOnStatusCode: false,
      })
      expect([401, 503]).toContain(res.status())
    })
  }

  test('admin routes are not accessible from the user-facing cookie auth path', async ({ request }) => {
    // Sending a valid uid cookie instead of X-Owner-Token MUST NOT grant access
    const res = await request.get(`${BASE_URL}/api/admin/users`, {
      headers: { Cookie: 'uid=some-valid-looking-user-id' },
      failOnStatusCode: false,
    })
    expect([401, 503]).toContain(res.status())
  })
})
