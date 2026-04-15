# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/sessions.test.ts >> Session Creation — POST /api/sessions >> rejects invalid base58 private key
- Location: tests/integration/sessions.test.ts:89:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 400
Received: 500
```

# Test source

```ts
  2   |  * tests/integration/sessions.test.ts
  3   |  *
  4   |  * Comprehensive session CRUD tests — create, read, list, validate, isolate.
  5   |  * Covers valid and invalid session creation payloads, wallet count caps,
  6   |  * private key import validation, and session detail retrieval.
  7   |  */
  8   | 
  9   | import { test, expect } from '@playwright/test'
  10  | import { BASE_URL, uniqueCookie, createTestSession, withCookie } from './helpers'
  11  | import { Keypair } from '@solana/web3.js'
  12  | import bs58 from 'bs58'
  13  | 
  14  | test.describe('Session Creation — POST /api/sessions', () => {
  15  |   test('creates session with generated admin key', async ({ request }) => {
  16  |     const cookie = uniqueCookie()
  17  |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  18  |       headers: withCookie(cookie),
  19  |       data: {
  20  |         tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  21  |         tokenName: 'IntegTest',
  22  |         walletCount: 5,
  23  |         strategy: 'INCREASE_MAKERS_VOLUME',
  24  |         solToDistribute: 0.5,
  25  |         adminKeyMode: 'generate',
  26  |         poolInfo: {
  27  |           poolId: '',
  28  |           poolType: 'AMM',
  29  |           baseMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  30  |           quoteMint: 'So11111111111111111111111111111111111111112',
  31  |         },
  32  |       },
  33  |     })
  34  |     expect(res.status()).toBe(201)
  35  |     const body = await res.json()
  36  |     expect(body.ok).toBe(true)
  37  |     expect(typeof body.data.sessionId).toBe('string')
  38  |     expect(body.data.sessionId.length).toBeGreaterThan(5)
  39  |     expect(typeof body.data.adminWallet).toBe('string')
  40  |     // Private key must NOT appear in response
  41  |     expect(JSON.stringify(body)).not.toMatch(/privateKey/)
  42  |     expect(body.data.wallets).toHaveLength(5)
  43  |   })
  44  | 
  45  |   test('creates session with imported admin key', async ({ request }) => {
  46  |     const cookie = uniqueCookie()
  47  |     const keypair = Keypair.generate()
  48  |     const privateKey = bs58.encode(keypair.secretKey)
  49  | 
  50  |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  51  |       headers: withCookie(cookie),
  52  |       data: {
  53  |         tokenAddress: 'So11111111111111111111111111111111111111112',
  54  |         tokenName: 'ImportKeyTest',
  55  |         walletCount: 2,
  56  |         adminKeyMode: 'import',
  57  |         adminPrivateKey: privateKey,
  58  |         solToDistribute: 0.1,
  59  |         poolInfo: { poolId: '', poolType: 'AMM', baseMint: 'So11111111111111111111111111111111111111112', quoteMint: 'So11111111111111111111111111111111111111112' },
  60  |       },
  61  |     })
  62  |     expect(res.status()).toBe(201)
  63  |     const body = await res.json()
  64  |     expect(body.ok).toBe(true)
  65  |     // Admin wallet should match the imported key's pubkey
  66  |     expect(body.data.adminWallet).toBe(keypair.publicKey.toBase58())
  67  |   })
  68  | 
  69  |   test('rejects import mode without adminPrivateKey', async ({ request }) => {
  70  |     const cookie = uniqueCookie()
  71  |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  72  |       headers: withCookie(cookie),
  73  |       data: {
  74  |         tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  75  |         tokenName: 'BadImport',
  76  |         walletCount: 2,
  77  |         adminKeyMode: 'import',
  78  |         // adminPrivateKey intentionally missing
  79  |         poolInfo: { poolId: '', poolType: 'AMM', baseMint: 'X', quoteMint: 'Y' },
  80  |       },
  81  |       failOnStatusCode: false,
  82  |     })
  83  |     expect(res.status()).toBe(400)
  84  |     const body = await res.json()
  85  |     expect(body.ok).toBe(false)
  86  |     expect(body.error).toMatch(/adminPrivateKey/)
  87  |   })
  88  | 
  89  |   test('rejects invalid base58 private key', async ({ request }) => {
  90  |     const cookie = uniqueCookie()
  91  |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  92  |       headers: withCookie(cookie),
  93  |       data: {
  94  |         tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  95  |         tokenName: 'BadKey',
  96  |         adminKeyMode: 'import',
  97  |         adminPrivateKey: 'not-valid-base58-string!!!!',
  98  |         poolInfo: { poolId: '', poolType: 'AMM', baseMint: 'X', quoteMint: 'Y' },
  99  |       },
  100 |       failOnStatusCode: false,
  101 |     })
> 102 |     expect(res.status()).toBe(400)
      |                          ^ Error: expect(received).toBe(expected) // Object.is equality
  103 |     const body = await res.json()
  104 |     expect(body.ok).toBe(false)
  105 |   })
  106 | 
  107 |   test('rejects session without tokenAddress', async ({ request }) => {
  108 |     const cookie = uniqueCookie()
  109 |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  110 |       headers: withCookie(cookie),
  111 |       data: { tokenName: 'NoAddress' },
  112 |       failOnStatusCode: false,
  113 |     })
  114 |     expect(res.status()).toBe(400)
  115 |     const body = await res.json()
  116 |     expect(body.ok).toBe(false)
  117 |     expect(body.error).toMatch(/tokenAddress/i)
  118 |   })
  119 | 
  120 |   test('rejects session without tokenName', async ({ request }) => {
  121 |     const cookie = uniqueCookie()
  122 |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  123 |       headers: withCookie(cookie),
  124 |       data: { tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
  125 |       failOnStatusCode: false,
  126 |     })
  127 |     expect(res.status()).toBe(400)
  128 |     const body = await res.json()
  129 |     expect(body.ok).toBe(false)
  130 |   })
  131 | 
  132 |   test('wallet count is capped at 50 (not exactly 200)', async ({ request }) => {
  133 |     const cookie = uniqueCookie()
  134 |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  135 |       headers: withCookie(cookie),
  136 |       data: {
  137 |         tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  138 |         tokenName: 'CapTest',
  139 |         walletCount: 200,
  140 |         poolInfo: { poolId: '', poolType: 'AMM', baseMint: 'X', quoteMint: 'Y' },
  141 |       },
  142 |     })
  143 |     expect(res.status()).toBe(201)
  144 |     const body = await res.json()
  145 |     expect(body.data.wallets).toHaveLength(50) // capped at 50
  146 |   })
  147 | })
  148 | 
  149 | test.describe('Session Retrieval', () => {
  150 |   test('GET /api/sessions lists only current user\'s sessions', async ({ request }) => {
  151 |     const cookie = uniqueCookie()
  152 |     // Create 2 sessions
  153 |     await createTestSession(request, cookie)
  154 |     await createTestSession(request, cookie, { tokenName: 'SecondToken' })
  155 | 
  156 |     const res = await request.get(`${BASE_URL}/api/sessions`, {
  157 |       headers: withCookie(cookie),
  158 |     })
  159 |     const body = await res.json()
  160 |     expect(body.ok).toBe(true)
  161 |     expect(body.data.length).toBeGreaterThanOrEqual(2)
  162 |     // All sessions belong to this user (we can't verify userId from response, but count confirms isolation)
  163 |   })
  164 | 
  165 |   test('GET /api/sessions/:id returns session detail', async ({ request }) => {
  166 |     const cookie = uniqueCookie()
  167 |     const sessionId = await createTestSession(request, cookie)
  168 | 
  169 |     const res = await request.get(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}`, {
  170 |       headers: withCookie(cookie),
  171 |     })
  172 |     expect(res.status()).toBe(200)
  173 |     const body = await res.json()
  174 |     expect(body.ok).toBe(true)
  175 |     expect(body.data.id).toBe(sessionId)
  176 |     expect(body.data.token).toBe('TestToken')
  177 |     expect(body.data.tokenAddress).toBe('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
  178 |     expect(body.data.status).toBe('idle')
  179 |     expect(body.data.wallets).toHaveLength(4) // 3 trading + 1 admin
  180 |   })
  181 | 
  182 |   test('GET /api/sessions/:id returns 404 for non-existent session', async ({ request }) => {
  183 |     const cookie = uniqueCookie()
  184 |     const res = await request.get(`${BASE_URL}/api/sessions/doesnotexist_00.00.0000_00.00.00am`, {
  185 |       headers: withCookie(cookie),
  186 |       failOnStatusCode: false,
  187 |     })
  188 |     expect(res.status()).toBe(404)
  189 |   })
  190 | 
  191 |   test('session detail includes admin wallet and trading wallets', async ({ request }) => {
  192 |     const cookie = uniqueCookie()
  193 |     const sessionId = await createTestSession(request, cookie, { walletCount: 5 })
  194 | 
  195 |     const res = await request.get(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}`, {
  196 |       headers: withCookie(cookie),
  197 |     })
  198 |     const body = await res.json()
  199 |     const wallets = body.data.wallets
  200 |     const admin = wallets.find((w: any) => w.role === 'admin')
  201 |     const trading = wallets.filter((w: any) => w.role === 'trading')
  202 | 
```