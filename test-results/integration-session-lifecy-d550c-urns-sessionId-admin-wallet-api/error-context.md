# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/session-lifecycle.test.ts >> Session Creation >> creates a session and returns sessionId + admin wallet
- Location: tests/integration/session-lifecycle.test.ts:50:7

# Error details

```
Error: expect(received).toContain(expected) // indexOf

Expected value: 500
Received array: [200, 201]
```

# Test source

```ts
  1   | /**
  2   |  * tests/integration/session-lifecycle.test.ts
  3   |  *
  4   |  * Full integration test of the session lifecycle:
  5   |  *   create → idle → start → running → pause → paused → resume → running
  6   |  *   → sell-all → completes → stop
  7   |  *
  8   |  * Also tests: checkpoint restart, recovery from unknown state,
  9   |  * session detail schema, wallet count constraints, ownership isolation.
  10  |  *
  11  |  * NOTE: DRY_RUN=true in playwright.config ensures no real txns are sent.
  12  |  * The subprocess may exit quickly (no pool found) — that is fine; what
  13  |  * matters is the API layer correctly updates state.
  14  |  */
  15  | 
  16  | import { test, expect } from '@playwright/test'
  17  | import { BASE_URL, uniqueCookie, withCookie, waitForStatus } from './helpers'
  18  | import { Keypair } from '@solana/web3.js'
  19  | import bs58 from 'bs58'
  20  | 
  21  | // Minimal valid createSession body
  22  | function makeCreateBody(overrides: Record<string, unknown> = {}) {
  23  |   return {
  24  |     tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  25  |     tokenName: 'LifecycleTestToken',
  26  |     tokenSymbol: 'LTT',
  27  |     strategy: 'INCREASE_MAKERS_VOLUME',
  28  |     walletCount: 3,
  29  |     adminKeyMode: 'generate',
  30  |     solToDistribute: 0.1,
  31  |     poolInfo: {
  32  |       id: 'testpool',
  33  |       baseMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  34  |       quoteMint: 'So11111111111111111111111111111111111111112',
  35  |       poolType: 'AMM',
  36  |     },
  37  |     ...overrides,
  38  |   }
  39  | }
  40  | 
  41  | async function parseCreateResponse(createRes: any): Promise<string> {
  42  |   expect([200, 201]).toContain(createRes.status())
  43  |   const body = await createRes.json()
  44  |   const sessionId = body.sessionId || body.data?.sessionId
  45  |   expect(typeof sessionId).toBe('string')
  46  |   return sessionId
  47  | }
  48  | 
  49  | test.describe('Session Creation', () => {
  50  |   test('creates a session and returns sessionId + admin wallet', async ({ request }) => {
  51  |     const cookie = uniqueCookie()
  52  |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  53  |       headers: withCookie(cookie),
  54  |       data: makeCreateBody(),
  55  |     })
> 56  |     expect([200, 201]).toContain(res.status())
      |                        ^ Error: expect(received).toContain(expected) // indexOf
  57  |     const body = await res.json()
  58  |     expect(body.ok).toBe(true)
  59  |     const sessionId = body.sessionId || body.data?.sessionId
  60  |     const adminWallet = body.adminWallet || body.data?.adminWallet
  61  |     const wallets = body.wallets || body.data?.wallets
  62  |     expect(typeof sessionId).toBe('string')
  63  |     expect(sessionId.length).toBeGreaterThan(5)
  64  |     // Admin wallet is a valid base58 Solana address
  65  |     expect(adminWallet).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
  66  |     // Wallets array returned without private keys
  67  |     expect(Array.isArray(wallets)).toBe(true)
  68  |     for (const w of wallets) {
  69  |       expect(typeof w.address).toBe('string')
  70  |       expect(w.privateKey).toBeUndefined()
  71  |     }
  72  |   })
  73  | 
  74  |   test('created session starts in idle status', async ({ request }) => {
  75  |     const cookie = uniqueCookie()
  76  |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  77  |       headers: withCookie(cookie),
  78  |       data: makeCreateBody(),
  79  |     })
  80  |     const sessionId = await parseCreateResponse(createRes)
  81  | 
  82  |     const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  83  |       headers: withCookie(cookie),
  84  |     })
  85  |     const detail = await detailRes.json()
  86  |     // Fresh session is idle (not yet started)
  87  |     expect(['idle', 'completed']).toContain(detail.data.status)
  88  |   })
  89  | 
  90  |   test('session detail contains correct token address and name', async ({ request }) => {
  91  |     const cookie = uniqueCookie()
  92  |     const tokenAddress = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
  93  |     const tokenName = 'LifecycleTestToken'
  94  |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  95  |       headers: withCookie(cookie),
  96  |       data: makeCreateBody({ tokenAddress, tokenName }),
  97  |     })
  98  |     const sessionId = await parseCreateResponse(createRes)
  99  | 
  100 |     const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  101 |       headers: withCookie(cookie),
  102 |     })
  103 |     const { data } = await detailRes.json()
  104 |     expect(data.tokenAddress).toBe(tokenAddress)
  105 |     expect(data.token).toBe(tokenName)
  106 |   })
  107 | 
  108 |   test('session detail wallets include admin + trading wallets', async ({ request }) => {
  109 |     const cookie = uniqueCookie()
  110 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  111 |       headers: withCookie(cookie),
  112 |       data: makeCreateBody({ walletCount: 3 }),
  113 |     })
  114 |     const sessionId = await parseCreateResponse(createRes)
  115 | 
  116 |     const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  117 |       headers: withCookie(cookie),
  118 |     })
  119 |     const { data } = await detailRes.json()
  120 |     expect(Array.isArray(data.wallets)).toBe(true)
  121 |     // 3 trading + 1 admin = 4 wallets
  122 |     expect(data.wallets.length).toBe(4)
  123 |     const admin = data.wallets.find((w: any) => w.role === 'admin')
  124 |     expect(admin).toBeTruthy()
  125 |     expect(admin.privateKey).toBeUndefined()
  126 |   })
  127 | })
  128 | 
  129 | test.describe('Session Start & Control', () => {
  130 |   test('start transitions session to running', async ({ request }) => {
  131 |     const cookie = uniqueCookie()
  132 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  133 |       headers: withCookie(cookie),
  134 |       data: makeCreateBody(),
  135 |     })
  136 |     const sessionId = await parseCreateResponse(createRes)
  137 | 
  138 |     const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
  139 |       headers: withCookie(cookie),
  140 |     })
  141 |     expect(startRes.status()).toBe(200)
  142 |     const startBody = await startRes.json()
  143 |     expect(startBody.ok).toBe(true)
  144 | 
  145 |     const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  146 |       headers: withCookie(cookie),
  147 |     })
  148 |     const { data } = await detailRes.json()
  149 |     // Running or completed (subprocess may exit quickly in CI)
  150 |     expect(['running', 'completed', 'idle']).toContain(data.status)
  151 |   })
  152 | 
  153 |   test('pause → verify paused state', async ({ request }) => {
  154 |     const cookie = uniqueCookie()
  155 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  156 |       headers: withCookie(cookie),
```