# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/system-comprehensive.test.ts >> §4 · Session lifecycle — create → start → pause → resume → stop → close >> wallet count capped at 50
- Location: tests/integration/system-comprehensive.test.ts:413:7

# Error details

```
Error: expect(received).toContain(expected) // indexOf

Expected value: 500
Received array: [200, 201]
```

# Test source

```ts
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
> 419 |     expect([200, 201]).toContain(res.status())
      |                        ^ Error: expect(received).toContain(expected) // indexOf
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
  442 |     expect([400, 500, 503]).toContain(res.status())
  443 |     if (res.status() === 400) {
  444 |       const body = await res.json()
  445 |       expect(body.ok).toBe(false)
  446 |       expect(body.error).toMatch(/insufficient|balance|fund/i)
  447 |     }
  448 |   })
  449 | 
  450 |   test('collect returns 400 "no wallets" or RPC error — not 200 with empty session', async ({ request }) => {
  451 |     const cookie = uniqueCookie()
  452 |     const sessionId = await createTestSession(request, cookie)
  453 | 
  454 |     const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
  455 |       headers: withCookie(cookie),
  456 |       data: { action: 'collect' },
  457 |       failOnStatusCode: false,
  458 |     })
  459 |     expect([200, 400, 500, 503]).toContain(res.status())
  460 |   })
  461 | 
  462 |   test('distribute action validation — invalid action returns 400', async ({ request }) => {
  463 |     const cookie = uniqueCookie()
  464 |     const sessionId = await createTestSession(request, cookie)
  465 | 
  466 |     const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
  467 |       headers: withCookie(cookie),
  468 |       data: { action: 'INVALID_ACTION' },
  469 |       failOnStatusCode: false,
  470 |     })
  471 |     expect(res.status()).toBe(400)
  472 |     const body = await res.json()
  473 |     expect(body.ok).toBe(false)
  474 |     expect(body.error).toMatch(/invalid action/i)
  475 |   })
  476 | 
  477 |   test('missing action body returns 400', async ({ request }) => {
  478 |     const cookie = uniqueCookie()
  479 |     const sessionId = await createTestSession(request, cookie)
  480 | 
  481 |     const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
  482 |       headers: withCookie(cookie),
  483 |       data: {},
  484 |       failOnStatusCode: false,
  485 |     })
  486 |     expect([400]).toContain(res.status())
  487 |     expect((await res.json()).ok).toBe(false)
  488 |   })
  489 | 
  490 |   // ── Pure fee math invariants verified round-trip ──────────────────────────
  491 |   test('fee math: 1.5% of 1 SOL = 0.015 SOL deducted first', () => {
  492 |     const adminLamports = LAMPORTS_PER_SOL
  493 |     const feeLamports = Math.floor(adminLamports * PLATFORM_FEE_BPS / 10_000)
  494 |     const walletCount = 10
  495 |     const buffer = TX_FEE_BUFFER * (walletCount + 1)
  496 |     const distributable = adminLamports - feeLamports - buffer
  497 | 
  498 |     expect(feeLamports).toBe(15_000_000)
  499 |     expect(feeLamports / LAMPORTS_PER_SOL).toBeCloseTo(PLATFORM_FEE_RATE, 10)
  500 |     expect(distributable + feeLamports + buffer).toBe(adminLamports)
  501 |   })
  502 | 
  503 |   test('fee math: larger balance scales correctly (10 SOL = 0.15 SOL fee)', () => {
  504 |     const adminLamports = 10 * LAMPORTS_PER_SOL
  505 |     const feeLamports = Math.floor(adminLamports * PLATFORM_FEE_BPS / 10_000)
  506 |     expect(feeLamports).toBe(150_000_000)  // 0.15 SOL
  507 |     expect(feeLamports / adminLamports).toBeCloseTo(0.015, 10)
  508 |   })
  509 | 
  510 |   test('fee is always deducted first — distributable < admin - buffer', () => {
  511 |     for (const sol of [0.5, 1, 2, 5]) {
  512 |       const admin = Math.floor(sol * LAMPORTS_PER_SOL)
  513 |       for (const wallets of [5, 10, 20]) {
  514 |         const fee = Math.floor(admin * PLATFORM_FEE_BPS / 10_000)
  515 |         const buffer = TX_FEE_BUFFER * (wallets + 1)
  516 |         const dist = admin - fee - buffer
  517 |         expect(dist).toBeLessThan(admin - buffer)  // fee was taken
  518 |         if (dist > 0) {
  519 |           expect(dist / admin).toBeLessThan(1 - PLATFORM_FEE_RATE)  // never full amount
```