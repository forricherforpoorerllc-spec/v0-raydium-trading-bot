# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/system-comprehensive.test.ts >> §4 · Session lifecycle — create → start → pause → resume → stop → close >> session create returns correct schema (no private keys)
- Location: tests/integration/system-comprehensive.test.ts:269:7

# Error details

```
Error: expect(received).toContain(expected) // indexOf

Expected value: 500
Received array: [200, 201]
```

# Test source

```ts
  175 |       data: { name: 'Test', symbol: 'TST', dryRun: true },
  176 |       failOnStatusCode: false,
  177 |     })
  178 |     expect(res.status()).toBe(400)
  179 |     const body = await res.json()
  180 |     expect(body.ok).toBe(false)
  181 |   })
  182 | 
  183 |   test('launch input validation — missing name returns 400', async ({ request }) => {
  184 |     const cookie = uniqueCookie()
  185 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  186 |       headers: withCookie(cookie),
  187 |       data: { mode: 'pumpfun', symbol: 'TST', dryRun: true },
  188 |       failOnStatusCode: false,
  189 |     })
  190 |     expect(res.status()).toBe(400)
  191 |     expect((await res.json()).ok).toBe(false)
  192 |   })
  193 | 
  194 |   test('launch rejects invalid adminPrivateKey', async ({ request }) => {
  195 |     const cookie = uniqueCookie()
  196 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  197 |       headers: withCookie(cookie),
  198 |       data: {
  199 |         mode: 'pumpfun', name: 'T', symbol: 'T',
  200 |         adminPrivateKey: 'NOT!!VALID!!',
  201 |         dryRun: true,
  202 |       },
  203 |       failOnStatusCode: false,
  204 |     })
  205 |     expect([400, 500]).toContain(res.status())
  206 |     expect((await res.json()).ok).toBe(false)
  207 |   })
  208 | })
  209 | 
  210 | // ═══════════════════════════════════════════════════════════════════════════
  211 | // §3 — TOKEN LOOKUP (DexScreener integration)
  212 | // ═══════════════════════════════════════════════════════════════════════════
  213 | 
  214 | test.describe('§3 · Token lookup — validation and schema', () => {
  215 |   test('returns 400 for missing address', async ({ request }) => {
  216 |     const cookie = uniqueCookie()
  217 |     const res = await request.get(`${BASE_URL}/api/token/lookup`, {
  218 |       headers: withCookie(cookie),
  219 |       failOnStatusCode: false,
  220 |     })
  221 |     expect(res.status()).toBe(400)
  222 |     expect((await res.json()).ok).toBe(false)
  223 |   })
  224 | 
  225 |   test('returns 400 for clearly invalid address format', async ({ request }) => {
  226 |     const cookie = uniqueCookie()
  227 |     const res = await request.get(`${BASE_URL}/api/token/lookup?address=INVALID_ADDR_!@#`, {
  228 |       headers: withCookie(cookie),
  229 |       failOnStatusCode: false,
  230 |     })
  231 |     expect(res.status()).toBe(400)
  232 |     const body = await res.json()
  233 |     expect(body.ok).toBe(false)
  234 |     expect(body.error).toMatch(/invalid|format/i)
  235 |   })
  236 | 
  237 |   test('injection attempt via address param returns 400', async ({ request }) => {
  238 |     const cookie = uniqueCookie()
  239 |     const res = await request.get(
  240 |       `${BASE_URL}/api/token/lookup?address=${encodeURIComponent("'); DROP TABLE--")}`,
  241 |       { headers: withCookie(cookie), failOnStatusCode: false },
  242 |     )
  243 |     expect(res.status()).toBe(400)
  244 |   })
  245 | 
  246 |   test('valid SOL address — returns token data or external-error status', async ({ request }) => {
  247 |     const cookie = uniqueCookie()
  248 |     const res = await request.get(
  249 |       `${BASE_URL}/api/token/lookup?address=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`,
  250 |       { headers: withCookie(cookie), failOnStatusCode: false },
  251 |     )
  252 |     if (res.status() === 200) {
  253 |       const body = await res.json()
  254 |       expect(body.ok).toBe(true)
  255 |       expect(typeof body.data.token.name).toBe('string')
  256 |       expect(typeof body.data.token.symbol).toBe('string')
  257 |       expect(typeof body.data.pool.poolId).toBe('string')
  258 |     } else {
  259 |       expect([404, 502, 503]).toContain(res.status())
  260 |     }
  261 |   })
  262 | })
  263 | 
  264 | // ═══════════════════════════════════════════════════════════════════════════
  265 | // §4 — SESSION FULL LIFECYCLE
  266 | // ═══════════════════════════════════════════════════════════════════════════
  267 | 
  268 | test.describe('§4 · Session lifecycle — create → start → pause → resume → stop → close', () => {
  269 |   test('session create returns correct schema (no private keys)', async ({ request }) => {
  270 |     const cookie = uniqueCookie()
  271 |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  272 |       headers: withCookie(cookie),
  273 |       data: makeSessionBody({ walletCount: 5 }),
  274 |     })
> 275 |     expect([200, 201]).toContain(res.status())
      |                        ^ Error: expect(received).toContain(expected) // indexOf
  276 |     const body = await res.json()
  277 |     expect(body.ok).toBe(true)
  278 | 
  279 |     const sessionId = body.data.sessionId || body.sessionId
  280 |     const adminWallet = body.data.adminWallet || body.adminWallet
  281 |     const wallets = body.data.wallets || body.wallets
  282 | 
  283 |     expect(typeof sessionId).toBe('string')
  284 |     expect(sessionId.length).toBeGreaterThan(5)
  285 |     expect(SOLANA_ADDRESS_RE.test(adminWallet)).toBe(true)
  286 |     expect(Array.isArray(wallets)).toBe(true)
  287 |     expect(wallets.length).toBe(5)
  288 | 
  289 |     // SECURITY: no private keys in creation response
  290 |     const responseStr = JSON.stringify(body)
  291 |     expect(responseStr).not.toMatch(/privateKey|private_key|secretKey/i)
  292 |   })
  293 | 
  294 |   test('created session is readable and starts in idle status', async ({ request }) => {
  295 |     const cookie = uniqueCookie()
  296 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  297 |       headers: withCookie(cookie),
  298 |       data: makeSessionBody(),
  299 |     })
  300 |     expect([200, 201]).toContain(createRes.status())
  301 |     const { data } = await createRes.json()
  302 |     const sessionId = data.sessionId
  303 | 
  304 |     const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  305 |       headers: withCookie(cookie),
  306 |     })
  307 |     expect(detailRes.status()).toBe(200)
  308 |     const detail = await detailRes.json()
  309 |     expect(detail.ok).toBe(true)
  310 |     expect(['idle', 'completed']).toContain(detail.data.status)
  311 |     expect(detail.data.tokenAddress).toBe('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
  312 |   })
  313 | 
  314 |   test('session appears in list with correct metadata', async ({ request }) => {
  315 |     const cookie = uniqueCookie()
  316 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  317 |       headers: withCookie(cookie),
  318 |       data: makeSessionBody({ tokenName: 'ListVisible' }),
  319 |     })
  320 |     const { data: created } = await createRes.json()
  321 |     const sessionId = created.sessionId
  322 | 
  323 |     const listRes = await request.get(`${BASE_URL}/api/sessions`, {
  324 |       headers: withCookie(cookie),
  325 |     })
  326 |     expect(listRes.status()).toBe(200)
  327 |     const { data: sessions } = await listRes.json()
  328 |     expect(Array.isArray(sessions)).toBe(true)
  329 | 
  330 |     const found = sessions.find((s: any) => s.id === sessionId)
  331 |     expect(found).toBeTruthy()
  332 |     expect(found.tokenAddress).toBe('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
  333 |   })
  334 | 
  335 |   test('start → session transitions state (running/completed/idle)', async ({ request }) => {
  336 |     const cookie = uniqueCookie()
  337 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  338 |       headers: withCookie(cookie),
  339 |       data: makeSessionBody(),
  340 |     })
  341 |     const { data: created } = await createRes.json()
  342 |     const sessionId = created.sessionId
  343 | 
  344 |     const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
  345 |       headers: withCookie(cookie),
  346 |     })
  347 |     expect(startRes.status()).toBe(200)
  348 |     expect((await startRes.json()).ok).toBe(true)
  349 | 
  350 |     const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  351 |       headers: withCookie(cookie),
  352 |     })
  353 |     const { data } = await detailRes.json()
  354 |     expect(['running', 'completed', 'idle']).toContain(data.status)
  355 |   })
  356 | 
  357 |   test('stop → session transitions (no error if already stopped)', async ({ request }) => {
  358 |     const cookie = uniqueCookie()
  359 |     const sessionId = await createTestSession(request, cookie)
  360 | 
  361 |     await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
  362 |       headers: withCookie(cookie),
  363 |     })
  364 | 
  365 |     const stopRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/stop`, {
  366 |       headers: withCookie(cookie),
  367 |       failOnStatusCode: false,
  368 |     })
  369 |     expect([200, 400]).toContain(stopRes.status())
  370 |     const body = await stopRes.json()
  371 |     if (stopRes.status() === 200) {
  372 |       expect(body.ok).toBe(true)
  373 |     }
  374 |   })
  375 | 
```