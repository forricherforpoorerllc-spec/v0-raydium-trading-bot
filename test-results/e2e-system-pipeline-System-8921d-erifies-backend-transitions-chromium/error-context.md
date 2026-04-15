# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/system-pipeline.spec.ts >> System pipeline - UI + backend real actions >> runs lifecycle and guardrail actions through the real UI and verifies backend transitions
- Location: tests/e2e/system-pipeline.spec.ts:35:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('input[placeholder*="address" i], input[placeholder*="token" i], input[placeholder*="mint" i]').first()
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 5000ms
  - waiting for locator('input[placeholder*="address" i], input[placeholder*="token" i], input[placeholder*="mint" i]').first()

```

# Page snapshot

```yaml
- generic [ref=e2]: missing required error components, refreshing...
```

# Test source

```ts
  1   | import { test, expect, type APIRequestContext } from '@playwright/test'
  2   | 
  3   | const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3100'
  4   | const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
  5   | 
  6   | async function getSessionStatus(api: APIRequestContext, sessionId: string): Promise<string> {
  7   |   const res = await api.get(`${BASE}/api/sessions/${encodeURIComponent(sessionId)}`, {
  8   |     failOnStatusCode: false,
  9   |   })
  10  |   expect(res.status()).toBe(200)
  11  |   const body = await res.json()
  12  |   expect(body.ok).toBe(true)
  13  |   return body.data.status
  14  | }
  15  | 
  16  | async function waitForSessionStatus(
  17  |   api: APIRequestContext,
  18  |   sessionId: string,
  19  |   allowed: string[],
  20  |   timeoutMs = 20_000,
  21  | ): Promise<string> {
  22  |   const deadline = Date.now() + timeoutMs
  23  |   while (Date.now() < deadline) {
  24  |     const status = await getSessionStatus(api, sessionId)
  25  |     if (allowed.includes(status)) return status
  26  |     await new Promise((r) => setTimeout(r, 500))
  27  |   }
  28  | 
  29  |   throw new Error(`Session ${sessionId} did not reach one of [${allowed.join(', ')}] in ${timeoutMs}ms`)
  30  | }
  31  | 
  32  | test.describe('System pipeline - UI + backend real actions', () => {
  33  |   test.setTimeout(180_000)
  34  | 
  35  |   test('runs lifecycle and guardrail actions through the real UI and verifies backend transitions', async ({ page, context }) => {
  36  |     const api = context.request
  37  | 
  38  |     await page.goto(`${BASE}/dashboard/volume`)
  39  |     await page.waitForLoadState('domcontentloaded')
  40  | 
  41  |     const tokenInput = page
  42  |       .locator('input[placeholder*="address" i], input[placeholder*="token" i], input[placeholder*="mint" i]')
  43  |       .first()
> 44  |     await expect(tokenInput).toBeVisible()
      |                              ^ Error: expect(locator).toBeVisible() failed
  45  |     await tokenInput.fill(USDC_MINT)
  46  |     // Auto-lookup is triggered by input change (debounced 600 ms)
  47  | 
  48  |     const startButton = page.getByRole('button', { name: /start volume bot/i })
  49  |     await expect(startButton).toBeVisible({ timeout: 15_000 })
  50  |     await expect(startButton).toBeEnabled()
  51  |     await startButton.click()
  52  | 
  53  |     const pauseButton = page.getByRole('button', { name: /^pause$/i })
  54  |     const stopButton = page.getByRole('button', { name: /^stop$/i })
  55  |     await expect(pauseButton).toBeVisible({ timeout: 30_000 })
  56  |     await expect(stopButton).toBeVisible()
  57  | 
  58  |     const listRes = await api.get(`${BASE}/api/sessions`, { failOnStatusCode: false })
  59  |     expect(listRes.status()).toBe(200)
  60  |     const listBody = await listRes.json()
  61  |     expect(listBody.ok).toBe(true)
  62  | 
  63  |     const sessions = Array.isArray(listBody.data) ? listBody.data : []
  64  |     const active = sessions.find((s: any) => s.tokenAddress === USDC_MINT && ['running', 'paused'].includes(s.status))
  65  |     expect(active).toBeTruthy()
  66  |     const sessionId = active.id as string
  67  | 
  68  |     const distributeWhileRunningResponse = page.waitForResponse((res) => {
  69  |       return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/wallets`)
  70  |     })
  71  |     await page.getByRole('button', { name: /^distribute sol$/i }).click()
  72  |     const distributeRes = await distributeWhileRunningResponse
  73  |     expect(distributeRes.status()).toBe(409)
  74  | 
  75  |     const collectWhileRunningResponse = page.waitForResponse((res) => {
  76  |       return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/wallets`)
  77  |     })
  78  |     await page.getByRole('button', { name: /^collect sol$/i }).click()
  79  |     const collectRes = await collectWhileRunningResponse
  80  |     expect(collectRes.status()).toBe(409)
  81  | 
  82  |     await page.getByRole('button', { name: /wallet balances\s*&\s*actions/i }).click()
  83  | 
  84  |     const sweepWhileRunningResponse = page.waitForResponse((res) => {
  85  |       return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/sweep`)
  86  |     })
  87  |     await page.getByRole('button', { name: /^sweep$/i }).click()
  88  |     const sweepRes = await sweepWhileRunningResponse
  89  |     expect(sweepRes.status()).toBe(409)
  90  | 
  91  |     await page.getByRole('button', { name: /close session\s*&\s*burn tokens/i }).click()
  92  |     const closeWhileRunningResponse = page.waitForResponse((res) => {
  93  |       return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/close`)
  94  |     })
  95  |     await page.getByRole('button', { name: /^confirm$/i }).click()
  96  |     const closeRes = await closeWhileRunningResponse
  97  |     expect(closeRes.status()).toBe(409)
  98  | 
  99  |     await pauseButton.click()
  100 |     await expect(page.getByRole('button', { name: /^resume$/i })).toBeVisible({ timeout: 10_000 })
  101 |     const paused = await waitForSessionStatus(api, sessionId, ['paused'])
  102 |     expect(paused).toBe('paused')
  103 | 
  104 |     await page.getByRole('button', { name: /^resume$/i }).click()
  105 |     await expect(pauseButton).toBeVisible({ timeout: 10_000 })
  106 |     const running = await waitForSessionStatus(api, sessionId, ['running'])
  107 |     expect(running).toBe('running')
  108 | 
  109 |     await stopButton.click()
  110 |     await waitForSessionStatus(api, sessionId, ['completed', 'idle', 'paused'], 30_000)
  111 | 
  112 |     const collectAfterStop = await api.post(`${BASE}/api/sessions/${sessionId}/wallets`, {
  113 |       data: { action: 'collect' },
  114 |       failOnStatusCode: false,
  115 |     })
  116 |     expect(collectAfterStop.status()).not.toBe(409)
  117 | 
  118 |     const sweepAfterStop = await api.post(`${BASE}/api/sessions/${sessionId}/sweep`, {
  119 |       data: {},
  120 |       failOnStatusCode: false,
  121 |     })
  122 |     expect(sweepAfterStop.status()).not.toBe(409)
  123 | 
  124 |     const closeAfterStop = await api.post(`${BASE}/api/sessions/${sessionId}/close`, {
  125 |       data: {},
  126 |       failOnStatusCode: false,
  127 |     })
  128 |     expect(closeAfterStop.status()).not.toBe(409)
  129 |   })
  130 | })
  131 | 
```