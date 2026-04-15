import { test, expect, type APIRequestContext } from '@playwright/test'

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3100'
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

async function getSessionStatus(api: APIRequestContext, sessionId: string): Promise<string> {
  const res = await api.get(`${BASE}/api/sessions/${encodeURIComponent(sessionId)}`, {
    failOnStatusCode: false,
  })
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.ok).toBe(true)
  return body.data.status
}

async function waitForSessionStatus(
  api: APIRequestContext,
  sessionId: string,
  allowed: string[],
  timeoutMs = 20_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const status = await getSessionStatus(api, sessionId)
    if (allowed.includes(status)) return status
    await new Promise((r) => setTimeout(r, 500))
  }

  throw new Error(`Session ${sessionId} did not reach one of [${allowed.join(', ')}] in ${timeoutMs}ms`)
}

test.describe('System pipeline - UI + backend real actions', () => {
  test.setTimeout(180_000)

  test('runs lifecycle and guardrail actions through the real UI and verifies backend transitions', async ({ page, context }) => {
    const api = context.request

    await page.goto(`${BASE}/dashboard/volume`)
    await page.waitForLoadState('domcontentloaded')

    const tokenInput = page
      .locator('input[placeholder*="address" i], input[placeholder*="token" i], input[placeholder*="mint" i]')
      .first()
    await expect(tokenInput).toBeVisible()
    await tokenInput.fill(USDC_MINT)
    // Auto-lookup is triggered by input change (debounced 600 ms)

    const startButton = page.getByRole('button', { name: /start volume bot/i })
    await expect(startButton).toBeVisible({ timeout: 15_000 })
    await expect(startButton).toBeEnabled()
    await startButton.click()

    const pauseButton = page.getByRole('button', { name: /^pause$/i })
    const stopButton = page.getByRole('button', { name: /^stop$/i })
    await expect(pauseButton).toBeVisible({ timeout: 30_000 })
    await expect(stopButton).toBeVisible()

    const listRes = await api.get(`${BASE}/api/sessions`, { failOnStatusCode: false })
    expect(listRes.status()).toBe(200)
    const listBody = await listRes.json()
    expect(listBody.ok).toBe(true)

    const sessions = Array.isArray(listBody.data) ? listBody.data : []
    const active = sessions.find((s: any) => s.tokenAddress === USDC_MINT && ['running', 'paused'].includes(s.status))
    expect(active).toBeTruthy()
    const sessionId = active.id as string

    const distributeWhileRunningResponse = page.waitForResponse((res) => {
      return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/wallets`)
    })
    await page.getByRole('button', { name: /^distribute sol$/i }).click()
    const distributeRes = await distributeWhileRunningResponse
    expect(distributeRes.status()).toBe(409)

    const collectWhileRunningResponse = page.waitForResponse((res) => {
      return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/wallets`)
    })
    await page.getByRole('button', { name: /^collect sol$/i }).click()
    const collectRes = await collectWhileRunningResponse
    expect(collectRes.status()).toBe(409)

    await page.getByRole('button', { name: /wallet balances\s*&\s*actions/i }).click()

    const sweepWhileRunningResponse = page.waitForResponse((res) => {
      return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/sweep`)
    })
    await page.getByRole('button', { name: /^sweep$/i }).click()
    const sweepRes = await sweepWhileRunningResponse
    expect(sweepRes.status()).toBe(409)

    await page.getByRole('button', { name: /close session\s*&\s*burn tokens/i }).click()
    const closeWhileRunningResponse = page.waitForResponse((res) => {
      return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/close`)
    })
    await page.getByRole('button', { name: /^confirm$/i }).click()
    const closeRes = await closeWhileRunningResponse
    expect(closeRes.status()).toBe(409)

    await pauseButton.click()
    await expect(page.getByRole('button', { name: /^resume$/i })).toBeVisible({ timeout: 10_000 })
    const paused = await waitForSessionStatus(api, sessionId, ['paused'])
    expect(paused).toBe('paused')

    await page.getByRole('button', { name: /^resume$/i }).click()
    await expect(pauseButton).toBeVisible({ timeout: 10_000 })
    const running = await waitForSessionStatus(api, sessionId, ['running'])
    expect(running).toBe('running')

    await stopButton.click()
    await waitForSessionStatus(api, sessionId, ['completed', 'idle', 'paused'], 30_000)

    const collectAfterStop = await api.post(`${BASE}/api/sessions/${sessionId}/wallets`, {
      data: { action: 'collect' },
      failOnStatusCode: false,
    })
    expect(collectAfterStop.status()).not.toBe(409)

    const sweepAfterStop = await api.post(`${BASE}/api/sessions/${sessionId}/sweep`, {
      data: {},
      failOnStatusCode: false,
    })
    expect(sweepAfterStop.status()).not.toBe(409)

    const closeAfterStop = await api.post(`${BASE}/api/sessions/${sessionId}/close`, {
      data: {},
      failOnStatusCode: false,
    })
    expect(closeAfterStop.status()).not.toBe(409)
  })
})
