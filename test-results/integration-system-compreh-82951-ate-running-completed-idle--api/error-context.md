# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/system-comprehensive.test.ts >> §4 · Session lifecycle — create → start → pause → resume → stop → close >> start → session transitions state (running/completed/idle)
- Location: tests/integration/system-comprehensive.test.ts:335:7

# Error details

```
SyntaxError: Unexpected token '<', "<!DOCTYPE "... is not valid JSON
```

# Test source

```ts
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
  275 |     expect([200, 201]).toContain(res.status())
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
> 341 |     const { data: created } = await createRes.json()
      |                               ^ SyntaxError: Unexpected token '<', "<!DOCTYPE "... is not valid JSON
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
  376 |   test('pause returns ok or 400 (subprocess may have exited early in CI)', async ({ request }) => {
  377 |     const cookie = uniqueCookie()
  378 |     const sessionId = await createTestSession(request, cookie)
  379 | 
  380 |     await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
  381 |       headers: withCookie(cookie),
  382 |     })
  383 | 
  384 |     const pauseRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/pause`, {
  385 |       headers: withCookie(cookie),
  386 |       failOnStatusCode: false,
  387 |     })
  388 |     expect([200, 400]).toContain(pauseRes.status())
  389 |   })
  390 | 
  391 |   test('close (DRY_RUN) — returns schema with tokensBurned, accountsClosed, solRecovered', async ({ request }) => {
  392 |     const cookie = uniqueCookie()
  393 |     const sessionId = await createTestSession(request, cookie)
  394 | 
  395 |     const closeRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/close`, {
  396 |       headers: withCookie(cookie),
  397 |       failOnStatusCode: false,
  398 |     })
  399 |     // In DRY_RUN=true: close immediately deletes session file and returns zeros
  400 |     if (closeRes.status() === 200) {
  401 |       const body = await closeRes.json()
  402 |       expect(body.ok).toBe(true)
  403 |       expect(typeof body.data.tokensBurned).toBe('number')
  404 |       expect(typeof body.data.accountsClosed).toBe('number')
  405 |       expect(typeof body.data.solRecovered).toBe('number')
  406 |       expect(Array.isArray(body.data.txs)).toBe(true)
  407 |     } else {
  408 |       // RPC failure or unfunded wallet — acceptable
  409 |       expect([400, 500, 503]).toContain(closeRes.status())
  410 |     }
  411 |   })
  412 | 
  413 |   test('wallet count capped at 50', async ({ request }) => {
  414 |     const cookie = uniqueCookie()
  415 |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  416 |       headers: withCookie(cookie),
  417 |       data: makeSessionBody({ walletCount: 999 }),
  418 |     })
  419 |     expect([200, 201]).toContain(res.status())
  420 |     const body = await res.json()
  421 |     expect(body.ok).toBe(true)
  422 |     const wallets = body.data.wallets || body.wallets
  423 |     expect(wallets.length).toBeLessThanOrEqual(50)
  424 |   })
  425 | })
  426 | 
  427 | // ═══════════════════════════════════════════════════════════════════════════
  428 | // §5 — WALLET DISTRIBUTION + FEE MATH
  429 | // ═══════════════════════════════════════════════════════════════════════════
  430 | 
  431 | test.describe('§5 · Wallet distribution — fee math validation', () => {
  432 |   test('distribute returns 400 with insufficient admin balance (no funded wallet in test env)', async ({ request }) => {
  433 |     const cookie = uniqueCookie()
  434 |     const sessionId = await createTestSession(request, cookie)
  435 | 
  436 |     const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
  437 |       headers: withCookie(cookie),
  438 |       data: { action: 'distribute' },
  439 |       failOnStatusCode: false,
  440 |     })
  441 |     // Without real funded wallet: 400 (insufficient balance) or 500 (RPC error)
```