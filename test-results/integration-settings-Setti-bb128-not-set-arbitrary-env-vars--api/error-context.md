# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/settings.test.ts >> Settings — PUT /api/settings >> ignores disallowed keys (security: cannot set arbitrary env vars)
- Location: tests/integration/settings.test.ts:77:7

# Error details

```
SyntaxError: Unexpected token '<', "<!DOCTYPE "... is not valid JSON
```

# Test source

```ts
  1   | /**
  2   |  * tests/integration/settings.test.ts
  3   |  *
  4   |  * Tests user settings persistence, key allowlisting, value sanitization,
  5   |  * and per-user isolation. Settings drive the subprocess environment — wrong
  6   |  * values or cross-user contamination could send trades to the wrong endpoint.
  7   |  */
  8   | 
  9   | import { test, expect } from '@playwright/test'
  10  | import { BASE_URL, uniqueCookie, withCookie } from './helpers'
  11  | 
  12  | const ALLOWED_KEYS = [
  13  |   'RPC_URL', 'JITO_BLOCK_ENGINE_URL', 'SLIPPAGE_PERCENT',
  14  |   'COLD_WALLET_ADDRESS', 'ALERT_WEBHOOK_URL', 'BOT_MEMO',
  15  | ]
  16  | 
  17  | test.describe('Settings — GET /api/settings', () => {
  18  |   test('returns default settings for new user', async ({ request }) => {
  19  |     const cookie = uniqueCookie()
  20  |     const res = await request.get(`${BASE_URL}/api/settings`, {
  21  |       headers: withCookie(cookie),
  22  |     })
  23  |     expect(res.status()).toBe(200)
  24  |     const body = await res.json()
  25  |     expect(body.ok).toBe(true)
  26  |     expect(typeof body.data).toBe('object')
  27  |   })
  28  | 
  29  |   test('fresh user has empty or default settings (no previous state)', async ({ request }) => {
  30  |     const cookie = uniqueCookie()
  31  |     const res = await request.get(`${BASE_URL}/api/settings`, {
  32  |       headers: withCookie(cookie),
  33  |     })
  34  |     const body = await res.json()
  35  |     // New user — no custom keys yet
  36  |     expect(body.data).toBeDefined()
  37  |   })
  38  | })
  39  | 
  40  | test.describe('Settings — PUT /api/settings', () => {
  41  |   test('updates a single allowed key', async ({ request }) => {
  42  |     const cookie = uniqueCookie()
  43  |     const putRes = await request.put(`${BASE_URL}/api/settings`, {
  44  |       headers: withCookie(cookie),
  45  |       data: { BOT_MEMO: 'integration-test-bot' },
  46  |     })
  47  |     expect(putRes.status()).toBe(200)
  48  |     const putBody = await putRes.json()
  49  |     expect(putBody.ok).toBe(true)
  50  | 
  51  |     // Verify it persisted
  52  |     const getRes = await request.get(`${BASE_URL}/api/settings`, {
  53  |       headers: withCookie(cookie),
  54  |     })
  55  |     const getBody = await getRes.json()
  56  |     expect(getBody.data.BOT_MEMO).toBe('integration-test-bot')
  57  |   })
  58  | 
  59  |   test('updates multiple allowed keys in one request', async ({ request }) => {
  60  |     const cookie = uniqueCookie()
  61  |     await request.put(`${BASE_URL}/api/settings`, {
  62  |       headers: withCookie(cookie),
  63  |       data: {
  64  |         BOT_MEMO: 'multi-key-test',
  65  |         SLIPPAGE_PERCENT: '3',
  66  |       },
  67  |     })
  68  | 
  69  |     const res = await request.get(`${BASE_URL}/api/settings`, {
  70  |       headers: withCookie(cookie),
  71  |     })
  72  |     const body = await res.json()
  73  |     expect(body.data.BOT_MEMO).toBe('multi-key-test')
  74  |     expect(body.data.SLIPPAGE_PERCENT).toBe('3')
  75  |   })
  76  | 
  77  |   test('ignores disallowed keys (security: cannot set arbitrary env vars)', async ({ request }) => {
  78  |     const cookie = uniqueCookie()
  79  |     await request.put(`${BASE_URL}/api/settings`, {
  80  |       headers: withCookie(cookie),
  81  |       data: {
  82  |         BOT_MEMO: 'legit',
  83  |         ADMIN_WALLET_PRIVATE_KEY: 'evil-key',  // NOT in allowlist
  84  |         PATH: '/malicious/bin',                 // NOT in allowlist
  85  |         PLATFORM_FEE_WALLET: 'attacker-addr',  // NOT in allowlist
  86  |       },
  87  |     })
  88  | 
  89  |     const res = await request.get(`${BASE_URL}/api/settings`, {
  90  |       headers: withCookie(cookie),
  91  |     })
> 92  |     const body = await res.json()
      |                  ^ SyntaxError: Unexpected token '<', "<!DOCTYPE "... is not valid JSON
  93  |     expect(body.data.BOT_MEMO).toBe('legit')
  94  |     expect(body.data.ADMIN_WALLET_PRIVATE_KEY).toBeUndefined()
  95  |     expect(body.data.PATH).toBeUndefined()
  96  |     expect(body.data.PLATFORM_FEE_WALLET).toBeUndefined()
  97  |   })
  98  | 
  99  |   test('sanitizes control characters (\\r\\n\\0) from values', async ({ request }) => {
  100 |     const cookie = uniqueCookie()
  101 |     await request.put(`${BASE_URL}/api/settings`, {
  102 |       headers: withCookie(cookie),
  103 |       data: { BOT_MEMO: 'line1\r\nline2\x00null' },
  104 |     })
  105 | 
  106 |     const res = await request.get(`${BASE_URL}/api/settings`, {
  107 |       headers: withCookie(cookie),
  108 |     })
  109 |     const body = await res.json()
  110 |     // Control characters should be stripped
  111 |     expect(body.data.BOT_MEMO).not.toContain('\r')
  112 |     expect(body.data.BOT_MEMO).not.toContain('\n')
  113 |     expect(body.data.BOT_MEMO).not.toContain('\x00')
  114 |   })
  115 | 
  116 |   test('settings are isolated per user', async ({ request }) => {
  117 |     const cookieA = uniqueCookie()
  118 |     const cookieB = uniqueCookie()
  119 | 
  120 |     // User A sets a value
  121 |     await request.put(`${BASE_URL}/api/settings`, {
  122 |       headers: withCookie(cookieA),
  123 |       data: { BOT_MEMO: 'user-a-settings' },
  124 |     })
  125 | 
  126 |     // User B sets a different value
  127 |     await request.put(`${BASE_URL}/api/settings`, {
  128 |       headers: withCookie(cookieB),
  129 |       data: { BOT_MEMO: 'user-b-settings' },
  130 |     })
  131 | 
  132 |     // Verify they don't bleed
  133 |     const resA = await request.get(`${BASE_URL}/api/settings`, { headers: withCookie(cookieA) })
  134 |     const resB = await request.get(`${BASE_URL}/api/settings`, { headers: withCookie(cookieB) })
  135 |     expect((await resA.json()).data.BOT_MEMO).toBe('user-a-settings')
  136 |     expect((await resB.json()).data.BOT_MEMO).toBe('user-b-settings')
  137 |   })
  138 | 
  139 |   test('ignores non-string values (only string settings allowed)', async ({ request }) => {
  140 |     const cookie = uniqueCookie()
  141 |     await request.put(`${BASE_URL}/api/settings`, {
  142 |       headers: withCookie(cookie),
  143 |       data: {
  144 |         BOT_MEMO: 'valid',
  145 |         SLIPPAGE_PERCENT: 123,      // number — should be ignored or treated as string
  146 |         COLD_WALLET_ADDRESS: null,  // null — should be ignored
  147 |       },
  148 |     })
  149 |     // Should not crash
  150 |     const res = await request.get(`${BASE_URL}/api/settings`, { headers: withCookie(cookie) })
  151 |     expect(res.status()).toBe(200)
  152 |   })
  153 | })
  154 | 
```