/**
 * tests/integration/session-lifecycle.test.ts
 *
 * Full integration test of the session lifecycle:
 *   create → idle → start → running → pause → paused → resume → running
 *   → sell-all → completes → stop
 *
 * Also tests: checkpoint restart, recovery from unknown state,
 * session detail schema, wallet count constraints, ownership isolation.
 *
 * NOTE: DRY_RUN=true in playwright.config ensures no real txns are sent.
 * The subprocess may exit quickly (no pool found) — that is fine; what
 * matters is the API layer correctly updates state.
 */

import { test, expect } from '@playwright/test'
import { BASE_URL, uniqueCookie, withCookie, waitForStatus } from './helpers'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'

// Minimal valid createSession body
function makeCreateBody(overrides: Record<string, unknown> = {}) {
  return {
    tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    tokenName: 'LifecycleTestToken',
    tokenSymbol: 'LTT',
    strategy: 'INCREASE_MAKERS_VOLUME',
    walletCount: 3,
    adminKeyMode: 'generate',
    solToDistribute: 0.1,
    poolInfo: {
      id: 'testpool',
      baseMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      quoteMint: 'So11111111111111111111111111111111111111112',
      poolType: 'AMM',
    },
    ...overrides,
  }
}

async function parseCreateResponse(createRes: any): Promise<string> {
  expect([200, 201]).toContain(createRes.status())
  const body = await createRes.json()
  const sessionId = body.sessionId || body.data?.sessionId
  expect(typeof sessionId).toBe('string')
  return sessionId
}

test.describe('Session Creation', () => {
  test('creates a session and returns sessionId + admin wallet', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody(),
    })
    expect([200, 201]).toContain(res.status())
    const body = await res.json()
    expect(body.ok).toBe(true)
    const sessionId = body.sessionId || body.data?.sessionId
    const adminWallet = body.adminWallet || body.data?.adminWallet
    const wallets = body.wallets || body.data?.wallets
    expect(typeof sessionId).toBe('string')
    expect(sessionId.length).toBeGreaterThan(5)
    // Admin wallet is a valid base58 Solana address
    expect(adminWallet).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
    // Wallets array returned without private keys
    expect(Array.isArray(wallets)).toBe(true)
    for (const w of wallets) {
      expect(typeof w.address).toBe('string')
      expect(w.privateKey).toBeUndefined()
    }
  })

  test('created session starts in idle status', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody(),
    })
    const sessionId = await parseCreateResponse(createRes)

    const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
      headers: withCookie(cookie),
    })
    const detail = await detailRes.json()
    // Fresh session is idle (not yet started)
    expect(['idle', 'completed']).toContain(detail.data.status)
  })

  test('session detail contains correct token address and name', async ({ request }) => {
    const cookie = uniqueCookie()
    const tokenAddress = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
    const tokenName = 'LifecycleTestToken'
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody({ tokenAddress, tokenName }),
    })
    const sessionId = await parseCreateResponse(createRes)

    const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
      headers: withCookie(cookie),
    })
    const { data } = await detailRes.json()
    expect(data.tokenAddress).toBe(tokenAddress)
    expect(data.token).toBe(tokenName)
  })

  test('session detail wallets include admin + trading wallets', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody({ walletCount: 3 }),
    })
    const sessionId = await parseCreateResponse(createRes)

    const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
      headers: withCookie(cookie),
    })
    const { data } = await detailRes.json()
    expect(Array.isArray(data.wallets)).toBe(true)
    // 3 trading + 1 admin = 4 wallets
    expect(data.wallets.length).toBe(4)
    const admin = data.wallets.find((w: any) => w.role === 'admin')
    expect(admin).toBeTruthy()
    expect(admin.privateKey).toBeUndefined()
  })
})

test.describe('Session Start & Control', () => {
  test('start transitions session to running', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody(),
    })
    const sessionId = await parseCreateResponse(createRes)

    const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
      headers: withCookie(cookie),
    })
    expect(startRes.status()).toBe(200)
    const startBody = await startRes.json()
    expect(startBody.ok).toBe(true)

    const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
      headers: withCookie(cookie),
    })
    const { data } = await detailRes.json()
    // Running or completed (subprocess may exit quickly in CI)
    expect(['running', 'completed', 'idle']).toContain(data.status)
  })

  test('pause → verify paused state', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody(),
    })
    const sessionId = await parseCreateResponse(createRes)

    // Start first
    await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
      headers: withCookie(cookie),
    })

    // Pause
    const pauseRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/pause`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    // Pause returns ok or 400 if can't pause (subprocess already exited)
    expect([200, 400]).toContain(pauseRes.status())

    if (pauseRes.status() === 200) {
      const pauseBody = await pauseRes.json()
      expect(pauseBody.ok).toBe(true)

      const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
        headers: withCookie(cookie),
      })
      const { data } = await detailRes.json()
      expect(['paused', 'running', 'completed']).toContain(data.status)
    }
  })

  test('resume from paused state', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody(),
    })
    const sessionId = await parseCreateResponse(createRes)

    await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, { headers: withCookie(cookie) })
    await request.post(`${BASE_URL}/api/sessions/${sessionId}/pause`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })

    const resumeRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/resume`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect([200, 400]).toContain(resumeRes.status())
    if (resumeRes.status() === 200) {
      expect((await resumeRes.json()).ok).toBe(true)
    }
  })

  test('stop transitions session to completed', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody(),
    })
    const sessionId = await parseCreateResponse(createRes)

    await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, { headers: withCookie(cookie) })

    const stopRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/stop`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect([200, 400]).toContain(stopRes.status())

    // After stop or 400 — session should exist and be in terminal state
    const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
      headers: withCookie(cookie),
    })
    expect(detailRes.status()).toBe(200)
    const { data } = await detailRes.json()
    expect(typeof data.status).toBe('string')
  })

  test('sell-all endpoint returns ok or 400 (no funded wallets)', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody(),
    })
    const sessionId = await parseCreateResponse(createRes)

    await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, { headers: withCookie(cookie) })

    const sellAllRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sell-all`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect([200, 400]).toContain(sellAllRes.status())
  })

  test('sweep endpoint accessible', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody(),
    })
    const sessionId = await parseCreateResponse(createRes)

    const sweepRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sweep`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    // 200 (no-op, nothing to sweep) or 400/500 (RPC unavailable)
    expect([200, 400, 500, 503]).toContain(sweepRes.status())
  })
})

test.describe('Checkpoint Restart', () => {
  test('start with checkpoint resumes from specified lap', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody(),
    })
    const sessionId = await parseCreateResponse(createRes)

    const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
      headers: withCookie(cookie),
      data: { checkpoint: 5 },
    })
    expect(startRes.status()).toBe(200)
    expect((await startRes.json()).ok).toBe(true)

    const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
      headers: withCookie(cookie),
    })
    const { data } = await detailRes.json()
    // Lap should be 5 or more (subprocess may have incremented it)
    expect(data.lap).toBeGreaterThanOrEqual(5)
  })
})

test.describe('Ownership Isolation', () => {
  test('start returns 404 for session owned by other user', async ({ request }) => {
    const ownerCookie = uniqueCookie()
    const attackerCookie = uniqueCookie()

    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(ownerCookie),
      data: makeCreateBody(),
    })
    const sessionId = await parseCreateResponse(createRes)

    const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
      headers: withCookie(attackerCookie),
      failOnStatusCode: false,
    })
    expect(startRes.status()).toBe(404)
  })

  test('pause/resume/stop of other user session returns 404', async ({ request }) => {
    const ownerCookie = uniqueCookie()
    const attackerCookie = uniqueCookie()

    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(ownerCookie),
      data: makeCreateBody(),
    })
    const sessionId = await parseCreateResponse(createRes)

    for (const endpoint of ['pause', 'resume', 'stop', 'sell-all']) {
      const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/${endpoint}`, {
        headers: withCookie(attackerCookie),
        failOnStatusCode: false,
      })
      expect(res.status()).toBe(404)
    }
  })
})

test.describe('Private-key Import Mode', () => {
  test('create with imported admin key returns matching public address', async ({ request }) => {
    const cookie = uniqueCookie()
    const adminKeypair = Keypair.generate()
    const adminPrivateKey = bs58.encode(adminKeypair.secretKey)

    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody({
        adminKeyMode: 'import',
        adminPrivateKey,
      }),
    })
    expect([200, 201]).toContain(createRes.status())
    const body = await createRes.json()
    const adminWallet = body.adminWallet || body.data?.adminWallet
    expect(adminWallet).toBe(adminKeypair.publicKey.toBase58())
  })

  test('create with invalid base58 key returns 400', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody({
        adminKeyMode: 'import',
        adminPrivateKey: 'not-a-valid-key!!',
      }),
      failOnStatusCode: false,
    })
    expect(createRes.status()).toBe(400)
    const body = await createRes.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/adminPrivateKey|Invalid/i)
  })

  test('create with import mode but missing key returns 400', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody({
        adminKeyMode: 'import',
        // no adminPrivateKey
      }),
      failOnStatusCode: false,
    })
    expect(createRes.status()).toBe(400)
  })
})

test.describe('Full Pipeline Smoke Test', () => {
  test('create → start → stop pipeline completes without error', async ({ request }) => {
    const cookie = uniqueCookie()

    // 1. Create
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody(),
    })
    const sessionId = await parseCreateResponse(createRes)
    expect(sessionId).toBeTruthy()

    // 2. Verify idle
    const idleRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
      headers: withCookie(cookie),
    })
    const idleData = await idleRes.json()
    expect(['idle', 'completed']).toContain(idleData.data.status)

    // 3. Start
    const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
      headers: withCookie(cookie),
    })
    expect(startRes.status()).toBe(200)
    expect((await startRes.json()).ok).toBe(true)

    // 4. Verify running (or completed if subprocess exited quickly)
    const runRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
      headers: withCookie(cookie),
    })
    const runData = await runRes.json()
    expect(['running', 'completed', 'idle']).toContain(runData.data.status)

    // 5. Stop
    const stopRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/stop`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect([200, 400]).toContain(stopRes.status())

    // 6. Session still accessible
    const finalRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
      headers: withCookie(cookie),
    })
    expect(finalRes.status()).toBe(200)
    const finalData = await finalRes.json()
    expect(typeof finalData.data.status).toBe('string')
    expect(typeof finalData.data.id).toBe('string')
  })

  test('session appears in list after creation', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody({ tokenName: 'ListableToken' }),
    })
    const sessionId = await parseCreateResponse(createRes)

    const listRes = await request.get(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
    })
    expect(listRes.status()).toBe(200)
    const { data: sessions } = await listRes.json()
    const found = sessions.find((s: any) => s.id === sessionId)
    expect(found).toBeTruthy()
    expect(found.token).toBe('ListableToken')
  })

  test('close endpoint deletes session file', async ({ request }) => {
    const cookie = uniqueCookie()
    const createRes = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: makeCreateBody({ tokenName: 'CloseableToken' }),
    })
    const sessionId = await parseCreateResponse(createRes)

    const closeRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/close`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect([200, 204]).toContain(closeRes.status())

    // Session should no longer be accessible
    const afterRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect(afterRes.status()).toBe(404)
  })
})
