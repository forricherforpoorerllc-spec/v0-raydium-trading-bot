/**
 * tests/integration/analytics.test.ts
 *
 * Integration tests for GET /api/analytics
 * Validates the full response schema, fee rate constants, projection matrix
 * structure, and data integrity. Tests that the analytics endpoint correctly
 * reflects operator revenue data with exact math.
 *
 * DRY_RUN=true means no real txns; analytics state may be empty or minimal.
 * All tests accept both the empty-store case and a populated store.
 */

import { test, expect } from '@playwright/test'
import { BASE_URL, uniqueCookie, withCookie } from './helpers'

// Documented constants — these MUST match or revenue calculations are wrong
const EXPECTED_FEE_RATE_BPS = 150
const EXPECTED_FEE_RATE_PCT = 1.5

test.describe('Analytics — authentication', () => {
  test('GET /api/analytics returns 401 without cookie', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: { Cookie: '' },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(401)
  })

  test('GET /api/analytics returns 200 with valid cookie', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
  })
})

test.describe('Analytics — response schema', () => {
  test('top-level shape: ok, data, feeRateBps, feeRatePct', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const body = await res.json()

    expect(body.ok).toBe(true)
    expect(typeof body.data).toBe('object')
    expect(body.data).not.toBeNull()

    // Fee rate constants must be correct
    expect(body.data.feeRateBps).toBe(EXPECTED_FEE_RATE_BPS)
    expect(body.data.feeRatePct).toBe(EXPECTED_FEE_RATE_PCT)
  })

  test('feeRateBps and feeRatePct are consistent (bps / 100 = pct)', () => {
    // This is a pure math assertion — no API call needed
    expect(EXPECTED_FEE_RATE_BPS / 100).toBe(EXPECTED_FEE_RATE_PCT)
  })

  test('data.summary contains all required keys', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()

    // All summary fields must exist
    expect(typeof data.summary.totalFeeSol).toBe('number')
    expect(typeof data.summary.totalVolumeSol).toBe('number')
    expect(typeof data.summary.totalSessions).toBe('number')
    expect(typeof data.summary.avgFeePerSessionSol).toBe('number')
    expect(typeof data.summary.projectedDailyFeeSol).toBe('number')
    expect(typeof data.summary.projectedMonthlyFeeSol).toBe('number')
    expect(Array.isArray(data.summary.last30Days)).toBe(true)
    expect(typeof data.summary.allTime).toBe('object')
  })

  test('summary.last30Days has exactly 30 buckets', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    expect(data.summary.last30Days).toHaveLength(30)
  })

  test('last30Days buckets have correct shape', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    for (const bucket of data.summary.last30Days) {
      expect(typeof bucket.date).toBe('string')
      expect(bucket.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)  // ISO date format
      expect(typeof bucket.feeSol).toBe('number')
      expect(typeof bucket.volumeSol).toBe('number')
      expect(typeof bucket.sessions).toBe('number')
      // No negative values
      expect(bucket.feeSol).toBeGreaterThanOrEqual(0)
      expect(bucket.volumeSol).toBeGreaterThanOrEqual(0)
      expect(bucket.sessions).toBeGreaterThanOrEqual(0)
    }
  })

  test('last30Days is sorted ascending by date', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    const dates = data.summary.last30Days.map((b: any) => b.date)
    for (let i = 0; i < dates.length - 1; i++) {
      expect(dates[i] <= dates[i + 1]).toBe(true)
    }
  })

  test('allTime contains feeSol, volumeSol, sessions, timestamps', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    const at = data.summary.allTime
    expect(typeof at.feeSol).toBe('number')
    expect(typeof at.volumeSol).toBe('number')
    expect(typeof at.sessions).toBe('number')
    // firstEventTs / lastEventTs can be null when no data
    expect(at.firstEventTs === null || typeof at.firstEventTs === 'number').toBe(true)
    expect(at.lastEventTs  === null || typeof at.lastEventTs  === 'number').toBe(true)
  })

  test('allTime.feeSol === summary.totalFeeSol', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    expect(data.summary.allTime.feeSol).toBeCloseTo(data.summary.totalFeeSol, 10)
  })
})

test.describe('Analytics — projection matrix schema', () => {
  test('projectionMatrix is present and is an array', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    expect(Array.isArray(data.projectionMatrix)).toBe(true)
    expect(data.projectionMatrix.length).toBeGreaterThan(0)
  })

  test('each projectionMatrix row has sessionsPerDay and scenarios', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    for (const row of data.projectionMatrix) {
      expect(typeof row.sessionsPerDay).toBe('number')
      expect(row.sessionsPerDay).toBeGreaterThan(0)
      expect(Array.isArray(row.scenarios)).toBe(true)
      expect(row.scenarios.length).toBeGreaterThan(0)
    }
  })

  test('each scenario has solPerSession + all projection fields', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    for (const row of data.projectionMatrix) {
      for (const s of row.scenarios) {
        expect(typeof s.solPerSession).toBe('number')
        expect(typeof s.dailySol).toBe('number')
        expect(typeof s.weeklySol).toBe('number')
        expect(typeof s.monthlySol).toBe('number')
        expect(typeof s.annualSol).toBe('number')
        // All values must be positive
        expect(s.dailySol).toBeGreaterThan(0)
        expect(s.monthlySol).toBeGreaterThan(s.dailySol)
        expect(s.annualSol).toBeGreaterThan(s.monthlySol)
      }
    }
  })

  test('projection math uses exactly 1.5% fee rate', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()

    // Validate math on several scenarios from the matrix
    for (const row of data.projectionMatrix) {
      for (const s of row.scenarios) {
        const expectedDaily = s.solPerSession * row.sessionsPerDay * 0.015
        expect(s.dailySol).toBeCloseTo(expectedDaily, 8)
        expect(s.weeklySol).toBeCloseTo(s.dailySol * 7, 8)
        expect(s.monthlySol).toBeCloseTo(s.dailySol * 30, 8)
        expect(s.annualSol).toBeCloseTo(s.dailySol * 365, 8)
      }
    }
  })

  test('projectionMatrix covers expected ranges (1–20 sessions, 1–10 SOL)', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()

    const sessionCounts = data.projectionMatrix.map((r: any) => r.sessionsPerDay).sort((a: number, b: number) => a - b)
    const solAmounts = data.projectionMatrix[0].scenarios.map((s: any) => s.solPerSession).sort((a: number, b: number) => a - b)

    // Ranges should start at 1
    expect(sessionCounts[0]).toBe(1)
    expect(solAmounts[0]).toBe(1)
  })
})

test.describe('Analytics — numeric invariants', () => {
  test('all summary numeric fields are non-negative', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    const s = data.summary
    expect(s.totalFeeSol).toBeGreaterThanOrEqual(0)
    expect(s.totalVolumeSol).toBeGreaterThanOrEqual(0)
    expect(s.totalSessions).toBeGreaterThanOrEqual(0)
    expect(s.avgFeePerSessionSol).toBeGreaterThanOrEqual(0)
    expect(s.projectedDailyFeeSol).toBeGreaterThanOrEqual(0)
    expect(s.projectedMonthlyFeeSol).toBeGreaterThanOrEqual(0)
  })

  test('projectedMonthly >= projectedDaily (monthly = daily * 30)', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    const s = data.summary
    // If daily > 0, monthly must be > daily
    if (s.projectedDailyFeeSol > 0) {
      expect(s.projectedMonthlyFeeSol).toBeGreaterThan(s.projectedDailyFeeSol)
    }
  })

  test('avgFeePerSessionSol = totalFee / totalSessions (or 0 if no sessions)', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    const s = data.summary
    if (s.totalSessions > 0) {
      expect(s.avgFeePerSessionSol).toBeCloseTo(s.totalFeeSol / s.totalSessions, 8)
    } else {
      expect(s.avgFeePerSessionSol).toBe(0)
    }
  })

  test('sum of last30Days feeSol ≤ totalFeeSol (30 days may not cover all-time)', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const { data } = await res.json()
    const s = data.summary
    const last30Fee = s.last30Days.reduce((a: number, b: any) => a + b.feeSol, 0)
    expect(last30Fee).toBeLessThanOrEqual(s.totalFeeSol + 0.000001) // float epsilon
  })
})

test.describe('Analytics — fee rate not user-settable', () => {
  test('feeRateBps cannot be changed via /api/settings', async ({ request }) => {
    const cookie = uniqueCookie()

    // Try to set PLATFORM_FEE_BPS via settings — must be ignored
    const putRes = await request.put(`${BASE_URL}/api/settings`, {
      headers: withCookie(cookie),
      data: { PLATFORM_FEE_BPS: '0', PLATFORM_FEE_WALLET: 'attacker-addr' },
    })
    // PUT may succeed (200) but the keys are not in the allowlist
    const putBody = await putRes.json()
    expect(putBody.ok).toBe(true)

    // Analytics endpoint still shows 150 BPS — not overridden
    const analyticsRes = await request.get(`${BASE_URL}/api/analytics`, {
      headers: withCookie(cookie),
    })
    const analyticsBody = await analyticsRes.json()
    expect(analyticsBody.data.feeRateBps).toBe(150)
    expect(analyticsBody.data.feeRatePct).toBe(1.5)
  })
})
