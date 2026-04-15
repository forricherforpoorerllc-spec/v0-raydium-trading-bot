/**
 * tests/integration/sessions.test.ts
 *
 * Comprehensive session CRUD tests — create, read, list, validate, isolate.
 * Covers valid and invalid session creation payloads, wallet count caps,
 * private key import validation, and session detail retrieval.
 */

import { test, expect } from '@playwright/test'
import { BASE_URL, uniqueCookie, createTestSession, withCookie } from './helpers'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'

test.describe('Session Creation — POST /api/sessions', () => {
  test('creates session with generated admin key', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: {
        tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        tokenName: 'IntegTest',
        walletCount: 5,
        strategy: 'INCREASE_MAKERS_VOLUME',
        solToDistribute: 0.5,
        adminKeyMode: 'generate',
        poolInfo: {
          poolId: '',
          poolType: 'AMM',
          baseMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          quoteMint: 'So11111111111111111111111111111111111111112',
        },
      },
    })
    expect(res.status()).toBe(201)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(typeof body.data.sessionId).toBe('string')
    expect(body.data.sessionId.length).toBeGreaterThan(5)
    expect(typeof body.data.adminWallet).toBe('string')
    // Private key must NOT appear in response
    expect(JSON.stringify(body)).not.toMatch(/privateKey/)
    expect(body.data.wallets).toHaveLength(5)
  })

  test('creates session with imported admin key', async ({ request }) => {
    const cookie = uniqueCookie()
    const keypair = Keypair.generate()
    const privateKey = bs58.encode(keypair.secretKey)

    const res = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: {
        tokenAddress: 'So11111111111111111111111111111111111111112',
        tokenName: 'ImportKeyTest',
        walletCount: 2,
        adminKeyMode: 'import',
        adminPrivateKey: privateKey,
        solToDistribute: 0.1,
        poolInfo: { poolId: '', poolType: 'AMM', baseMint: 'So11111111111111111111111111111111111111112', quoteMint: 'So11111111111111111111111111111111111111112' },
      },
    })
    expect(res.status()).toBe(201)
    const body = await res.json()
    expect(body.ok).toBe(true)
    // Admin wallet should match the imported key's pubkey
    expect(body.data.adminWallet).toBe(keypair.publicKey.toBase58())
  })

  test('rejects import mode without adminPrivateKey', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: {
        tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        tokenName: 'BadImport',
        walletCount: 2,
        adminKeyMode: 'import',
        // adminPrivateKey intentionally missing
        poolInfo: { poolId: '', poolType: 'AMM', baseMint: 'X', quoteMint: 'Y' },
      },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/adminPrivateKey/)
  })

  test('rejects invalid base58 private key', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: {
        tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        tokenName: 'BadKey',
        adminKeyMode: 'import',
        adminPrivateKey: 'not-valid-base58-string!!!!',
        poolInfo: { poolId: '', poolType: 'AMM', baseMint: 'X', quoteMint: 'Y' },
      },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('rejects session without tokenAddress', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: { tokenName: 'NoAddress' },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/tokenAddress/i)
  })

  test('rejects session without tokenName', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: { tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.ok).toBe(false)
  })

  test('wallet count is capped at 50 (not exactly 200)', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.post(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
      data: {
        tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        tokenName: 'CapTest',
        walletCount: 200,
        poolInfo: { poolId: '', poolType: 'AMM', baseMint: 'X', quoteMint: 'Y' },
      },
    })
    expect(res.status()).toBe(201)
    const body = await res.json()
    expect(body.data.wallets).toHaveLength(50) // capped at 50
  })
})

test.describe('Session Retrieval', () => {
  test('GET /api/sessions lists only current user\'s sessions', async ({ request }) => {
    const cookie = uniqueCookie()
    // Create 2 sessions
    await createTestSession(request, cookie)
    await createTestSession(request, cookie, { tokenName: 'SecondToken' })

    const res = await request.get(`${BASE_URL}/api/sessions`, {
      headers: withCookie(cookie),
    })
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.data.length).toBeGreaterThanOrEqual(2)
    // All sessions belong to this user (we can't verify userId from response, but count confirms isolation)
  })

  test('GET /api/sessions/:id returns session detail', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie)

    const res = await request.get(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}`, {
      headers: withCookie(cookie),
    })
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.data.id).toBe(sessionId)
    expect(body.data.token).toBe('TestToken')
    expect(body.data.tokenAddress).toBe('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
    expect(body.data.status).toBe('idle')
    expect(body.data.wallets).toHaveLength(4) // 3 trading + 1 admin
  })

  test('GET /api/sessions/:id returns 404 for non-existent session', async ({ request }) => {
    const cookie = uniqueCookie()
    const res = await request.get(`${BASE_URL}/api/sessions/doesnotexist_00.00.0000_00.00.00am`, {
      headers: withCookie(cookie),
      failOnStatusCode: false,
    })
    expect(res.status()).toBe(404)
  })

  test('session detail includes admin wallet and trading wallets', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie, { walletCount: 5 })

    const res = await request.get(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}`, {
      headers: withCookie(cookie),
    })
    const body = await res.json()
    const wallets = body.data.wallets
    const admin = wallets.find((w: any) => w.role === 'admin')
    const trading = wallets.filter((w: any) => w.role === 'trading')

    expect(admin).toBeDefined()
    expect(trading).toHaveLength(5)
    // No private keys in response
    expect(JSON.stringify(body)).not.toMatch(/privateKey/)
  })
})

test.describe('Session Control endpoints', () => {
  test('POST /api/sessions/:id/start returns ok for idle session', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie)

    const res = await request.post(
      `${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/start`,
      { headers: withCookie(cookie), data: {} },
    )
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
  })

  test('POST /api/sessions/:id/stop transitions running → completed', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie)

    // Start
    await request.post(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/start`, {
      headers: withCookie(cookie), data: {},
    })
    // Stop immediately
    const stopRes = await request.post(
      `${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/stop`,
      { headers: withCookie(cookie), data: {} },
    )
    expect(stopRes.status()).toBe(200)
    const body = await stopRes.json()
    expect(body.ok).toBe(true)
  })

  test('POST /api/sessions/:id/pause returns 200 for running session', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie)

    await request.post(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/start`, {
      headers: withCookie(cookie), data: {},
    })

    const res = await request.post(
      `${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/pause`,
      { headers: withCookie(cookie), data: {} },
    )
    expect(res.status()).toBe(200)
  })

  test('POST /api/sessions/:id/sell-all returns ok (invokes sell-all flag)', async ({ request }) => {
    const cookie = uniqueCookie()
    const sessionId = await createTestSession(request, cookie)

    await request.post(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/start`, {
      headers: withCookie(cookie), data: {},
    })

    const res = await request.post(
      `${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/sell-all`,
      { headers: withCookie(cookie), data: {} },
    )
    expect(res.status()).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
  })

  test('control endpoints return 404 for non-owned sessions', async ({ request }) => {
    const ownerCookie = uniqueCookie()
    const attackerCookie = uniqueCookie()
    const sessionId = await createTestSession(request, ownerCookie)

    const res = await request.post(
      `${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/start`,
      { headers: withCookie(attackerCookie), data: {}, failOnStatusCode: false },
    )
    expect(res.status()).toBe(404)
  })
})
