# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/sessions.test.ts >> Session Retrieval >> GET /api/sessions/:id returns 404 for non-existent session
- Location: tests/integration/sessions.test.ts:182:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 404
Received: 500
```

# Test source

```ts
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
  102 |     expect(res.status()).toBe(400)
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
> 188 |     expect(res.status()).toBe(404)
      |                          ^ Error: expect(received).toBe(expected) // Object.is equality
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
  203 |     expect(admin).toBeDefined()
  204 |     expect(trading).toHaveLength(5)
  205 |     // No private keys in response
  206 |     expect(JSON.stringify(body)).not.toMatch(/privateKey/)
  207 |   })
  208 | })
  209 | 
  210 | test.describe('Session Control endpoints', () => {
  211 |   test('POST /api/sessions/:id/start returns ok for idle session', async ({ request }) => {
  212 |     const cookie = uniqueCookie()
  213 |     const sessionId = await createTestSession(request, cookie)
  214 | 
  215 |     const res = await request.post(
  216 |       `${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/start`,
  217 |       { headers: withCookie(cookie), data: {} },
  218 |     )
  219 |     expect(res.status()).toBe(200)
  220 |     const body = await res.json()
  221 |     expect(body.ok).toBe(true)
  222 |   })
  223 | 
  224 |   test('POST /api/sessions/:id/stop transitions running → completed', async ({ request }) => {
  225 |     const cookie = uniqueCookie()
  226 |     const sessionId = await createTestSession(request, cookie)
  227 | 
  228 |     // Start
  229 |     await request.post(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/start`, {
  230 |       headers: withCookie(cookie), data: {},
  231 |     })
  232 |     // Stop immediately
  233 |     const stopRes = await request.post(
  234 |       `${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/stop`,
  235 |       { headers: withCookie(cookie), data: {} },
  236 |     )
  237 |     expect(stopRes.status()).toBe(200)
  238 |     const body = await stopRes.json()
  239 |     expect(body.ok).toBe(true)
  240 |   })
  241 | 
  242 |   test('POST /api/sessions/:id/pause returns 200 for running session', async ({ request }) => {
  243 |     const cookie = uniqueCookie()
  244 |     const sessionId = await createTestSession(request, cookie)
  245 | 
  246 |     await request.post(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/start`, {
  247 |       headers: withCookie(cookie), data: {},
  248 |     })
  249 | 
  250 |     const res = await request.post(
  251 |       `${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/pause`,
  252 |       { headers: withCookie(cookie), data: {} },
  253 |     )
  254 |     expect(res.status()).toBe(200)
  255 |   })
  256 | 
  257 |   test('POST /api/sessions/:id/sell-all returns ok (invokes sell-all flag)', async ({ request }) => {
  258 |     const cookie = uniqueCookie()
  259 |     const sessionId = await createTestSession(request, cookie)
  260 | 
  261 |     await request.post(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/start`, {
  262 |       headers: withCookie(cookie), data: {},
  263 |     })
  264 | 
  265 |     const res = await request.post(
  266 |       `${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/sell-all`,
  267 |       { headers: withCookie(cookie), data: {} },
  268 |     )
  269 |     expect(res.status()).toBe(200)
  270 |     const body = await res.json()
  271 |     expect(body.ok).toBe(true)
  272 |   })
  273 | 
  274 |   test('control endpoints return 404 for non-owned sessions', async ({ request }) => {
  275 |     const ownerCookie = uniqueCookie()
  276 |     const attackerCookie = uniqueCookie()
  277 |     const sessionId = await createTestSession(request, ownerCookie)
  278 | 
  279 |     const res = await request.post(
  280 |       `${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/start`,
  281 |       { headers: withCookie(attackerCookie), data: {}, failOnStatusCode: false },
  282 |     )
  283 |     expect(res.status()).toBe(404)
  284 |   })
  285 | })
  286 | 
```