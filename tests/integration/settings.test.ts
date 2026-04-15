/**
 * tests/integration/settings.test.ts
 *
 * Tests user settings persistence, key allowlisting, value sanitization,
 * and per-user isolation. Settings drive the subprocess environment — wrong
 * values or cross-user contamination could send trades to the wrong endpoint.
 */

import { test, expect } from '@playwright/test'
import { BASE_URL, uniqueCookie, withCookie } from './helpers'

const ALLOWED_KEYS = [
  'RPC_URL', 'JITO_BLOCK_ENGINE_URL', 'SLIPPAGE_PERCENT',
  'COLD_WALLET_ADDRESS', 'ALERT_WEBHOOK_URL', 'BOT_MEMO',
]

test.describe('Settings — GET /api/settings', () => {
  test('returns default settings for new user', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
    })
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(typeof body.data).toBe('object')
  })

  test('fresh user has empty or default settings (no previous state)', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
    })
    const body = await res.json()
    // New user — no custom keys yet
    expect(body.data).toBeDefined()
  })
})

test.describe('Settings — PUT /api/settings', () => {
  test('updates a single allowed key', async ({ request }) => {
    const cookie = uniqueCookie()
    const putRes = await request.put(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
      data: { BOT_MEMO: 'integration-test-bot' },
    })
    expect(putRes.status()).toBe(200)
    const putBody = await putRes.json()
    expect(putBody.ok).toBe(true)

    // Verify it persisted
    const getRes = await request.get(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
    })
    const getBody = await getRes.json()
    expect(getBody.data.BOT_MEMO).toBe('integration-test-bot')
  })

  test('updates multiple allowed keys in one request', async ({ request }) => {
    const cookie = uniqueCookie()
    await request.put(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
      data: {
        BOT_MEMO: 'multi-key-test',
        SLIPPAGE_PERCENT: '3',
      },
    })

    const res = await request.get(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
    })
    const body = await res.json()
    expect(body.data.BOT_MEMO).toBe('multi-key-test')
    expect(body.data.SLIPPAGE_PERCENT).toBe('3')
  })

  test('ignores disallowed keys (security: cannot set arbitrary env vars)', async ({ request }) => {
    const cookie = uniqueCookie()
    await request.put(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
      data: {
        BOT_MEMO: 'legit',
        ADMIN_WALLET_PRIVATE_KEY: 'evil-key',  // NOT in allowlist
        PATH: '/malicious/bin',                 // NOT in allowlist
        PLATFORM_FEE_WALLET: 'attacker-addr',  // NOT in allowlist
      },
    })

    const res = await request.get(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
    })
    const body = await res.json()
    expect(body.data.BOT_MEMO).toBe('legit')
    expect(body.data.ADMIN_WALLET_PRIVATE_KEY).toBeUndefined()
    expect(body.data.PATH).toBeUndefined()
    expect(body.data.PLATFORM_FEE_WALLET).toBeUndefined()
  })

  test('sanitizes control characters (\\r\\n\\0) from values', async ({ request }) => {
    const cookie = uniqueCookie()
    await request.put(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
      data: { BOT_MEMO: 'line1\r\nline2\x00null' },
    })

    const res = await request.get(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
    })
    const body = await res.json()
    // Control characters should be stripped
    expect(body.data.BOT_MEMO).not.toContain('\r')
    expect(body.data.BOT_MEMO).not.toContain('\n')
    expect(body.data.BOT_MEMO).not.toContain('\x00')
  })

  test('settings are isolated per user', async ({ request }) => {
    const cookieA = uniqueCookie()
    const cookieB = uniqueCookie()

    // User A sets a value
    await request.put(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookieA),
      data: { BOT_MEMO: 'user-a-settings' },
    })

    // User B sets a different value
    await request.put(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookieB),
      data: { BOT_MEMO: 'user-b-settings' },
    })

    // Verify they don't bleed
    const resA = await request.get(`${BASE_URL}/api/settings`, { headers: withCookie(cookieA) })
    const resB = await request.get(`${BASE_URL}/api/settings`, { headers: withCookie(cookieB) })
    expect((await resA.json()).data.BOT_MEMO).toBe('user-a-settings')
    expect((await resB.json()).data.BOT_MEMO).toBe('user-b-settings')
  })

  test('ignores non-string values (only string settings allowed)', async ({ request }) => {
    const cookie = uniqueCookie()
    await request.put(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
      data: {
        BOT_MEMO: 'valid',
        SLIPPAGE_PERCENT: 123,      // number — should be ignored or treated as string
        COLD_WALLET_ADDRESS: null,  // null — should be ignored
      },
    })
    // Should not crash
    const res = await request.get(`${BASE_URL}/api/settings`, { headers: withCookie(cookie) })
    expect(res.status()).toBe(200)
  })
})
