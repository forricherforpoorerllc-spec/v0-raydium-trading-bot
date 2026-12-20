/**
 * tests/integration/helpers.ts
 *
 * Shared utilities for integration tests.
 * Handles cookie acquisition, test session cleanup, and common assertions.
 */

import { APIRequestContext, expect } from '@playwright/test'

export const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3100'

/**
 * Acquire a signed uid cookie from the session endpoint.
 */
export async function getCookie(request: APIRequestContext): Promise<string> {
  const res = await request.get(`${BASE_URL}/api/sessions`, {
    failOnStatusCode: false,
  })
  const cookies = res.headers()['set-cookie']
  const match = cookies?.match(/uid=([^;]+)/)
  if (match) return `uid=${match[1]}`
  // APIRequestContext retains a valid cookie between calls. Never fabricate
  // an unsigned raw uid: that masks a broken test server's auth setup.
  const stored = (await request.storageState()).cookies.find(cookie =>
    cookie.name === 'uid' && new URL(BASE_URL).hostname === cookie.domain.replace(/^\./, '')
  )
  if (!stored) throw new Error('Test server did not issue a signed uid cookie')
  return `uid=${stored.value}`
}

/**
 * Make a request with a specific cookie string override.
 */
export function withCookie(cookieStr: string): Record<string, string> {
  return { Cookie: cookieStr }
}

/**
 * Create a test session and return its ID.
 * Uses a deterministic test keypair so failures are reproducible.
 */
export async function createTestSession(
  request: APIRequestContext,
  cookie: string,
  overrides: Record<string, any> = {},
): Promise<string> {
  const res = await request.post(`${BASE_URL}/api/sessions`, {
    headers: withCookie(cookie),
    data: {
      tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      tokenName: 'TestToken',
      walletCount: 3,
      strategy: 'INCREASE_MAKERS_VOLUME',
      solToDistribute: 0.1,
      adminKeyMode: 'generate',
      poolInfo: {
        poolId: '',
        poolType: 'AMM',
        baseMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        quoteMint: 'So11111111111111111111111111111111111111112',
      },
      ...overrides,
    },
  })
  expect(res.status()).toBe(201)
  const body = await res.json()
  expect(body.ok).toBe(true)
  return body.data.sessionId
}

/**
 * Wait for a session to reach a specific status.
 * Polls every 500ms up to timeoutMs.
 */
export async function waitForStatus(
  request: APIRequestContext,
  cookie: string,
  sessionId: string,
  targetStatus: string,
  timeoutMs = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const res = await request.get(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    if (res.ok()) {
      const body = await res.json()
      if (body.data?.status === targetStatus) return
    }
    await new Promise(r => setTimeout(r, 500))
  }
  throw new Error(`Session ${sessionId} did not reach status '${targetStatus}' within ${timeoutMs}ms`)
}

/**
 * Generates a unique cookie value for test isolation.
 * Each test should use its own userId to prevent cross-contamination.
 */
export function uniqueCookie(): string {
  return `uid=${crypto.randomBytes(16).toString('hex')}`
}
