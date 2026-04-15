# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/full-capability.test.ts >> VOLUME BOT — Session Trading >> FC-9: create session (import key) → uses provided key
- Location: tests/integration/full-capability.test.ts:457:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 201
Received: 500
```

# Test source

```ts
  378 |         startTrading: true,
  379 |         tradingStrategy: 'INCREASE_VOLUME_ONLY',
  380 |         tradingWalletCount: 15,
  381 |         tradingSolToDistribute: 1,
  382 |       },
  383 |     })
  384 |     expect(res.status()).toBe(200)
  385 |     const body = await res.json()
  386 |     expect(body.ok).toBe(true)
  387 | 
  388 |     const d = body.data
  389 |     expect(d.tradingSession).toBeTruthy()
  390 |     expect(d.tradingSession.sessionId).toBeTruthy()
  391 |     expect(d.poolId).toBeTruthy()
  392 | 
  393 |     // Verify session exists
  394 |     const sessionsRes = await request.get(`${BASE_URL}/api/sessions`, {
  395 |       headers: withCookie(cookie),
  396 |     })
  397 |     expect(sessionsRes.status()).toBe(200)
  398 |     const sessions = await sessionsRes.json()
  399 |     const list = Array.isArray(sessions.data) ? sessions.data : sessions.data?.sessions ?? []
  400 |     const found = list.find((s: any) => s.id === d.tradingSession.sessionId)
  401 |     expect(found).toBeTruthy()
  402 | 
  403 |     console.log(`  ✓ FC-7: raydium + auto-trade → session ${d.tradingSession.sessionId}, pool ${d.poolId}`)
  404 |     R.tests.FC7 = { status: 'PASS', sessionId: d.tradingSession.sessionId, poolId: d.poolId }
  405 |     flush()
  406 | 
  407 |     // Stop the subprocess so it doesn't write to the analytics file during later tests
  408 |     await request.post(`${BASE_URL}/api/sessions/${encodeURIComponent(d.tradingSession.sessionId)}/stop`, {
  409 |       headers: withCookie(cookie), failOnStatusCode: false,
  410 |     })
  411 |   })
  412 | })
  413 | 
  414 | // ══════════════════════════════════════════════════════════════════════════════
  415 | //  VOLUME BOT — Any token, any pool type
  416 | // ══════════════════════════════════════════════════════════════════════════════
  417 | test.describe('VOLUME BOT — Session Trading', () => {
  418 | 
  419 |   test('FC-8: create session (generate key) → sessionId + wallets', async ({ request }) => {
  420 |     const cookie = uniqueCookie()
  421 | 
  422 |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  423 |       headers: withCookie(cookie),
  424 |       data: {
  425 |         tokenAddress: USDC,
  426 |         tokenName: 'FC8GenSession',
  427 |         walletCount: 5,
  428 |         strategy: 'INCREASE_MAKERS_VOLUME',
  429 |         solToDistribute: 0.5,
  430 |         adminKeyMode: 'generate',
  431 |         poolInfo: {
  432 |           poolId: '', poolType: 'AMM',
  433 |           baseMint: USDC, quoteMint: 'So11111111111111111111111111111111111111112',
  434 |         },
  435 |       },
  436 |     })
  437 |     expect(res.status()).toBe(201)
  438 |     const body = await res.json()
  439 |     expect(body.ok).toBe(true)
  440 | 
  441 |     expect(body.data.sessionId).toBeTruthy()
  442 |     expect(body.data.adminWallet).toBeTruthy()
  443 |     expect(Array.isArray(body.data.wallets)).toBe(true)
  444 |     expect(body.data.wallets.length).toBe(5)
  445 | 
  446 |     // Each wallet should have an address
  447 |     for (const w of body.data.wallets) {
  448 |       expect(w.address).toBeTruthy()
  449 |       expect(typeof w.address).toBe('string')
  450 |     }
  451 | 
  452 |     console.log(`  ✓ FC-8: session created (generate) → ${body.data.sessionId}, ${body.data.wallets.length} wallets`)
  453 |     R.tests.FC8 = { status: 'PASS', sessionId: body.data.sessionId, walletCount: body.data.wallets.length }
  454 |     flush()
  455 |   })
  456 | 
  457 |   test('FC-9: create session (import key) → uses provided key', async ({ request }) => {
  458 |     const cookie = uniqueCookie()
  459 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  460 |     const expectedWallet = Keypair.fromSecretKey(bs58.decode(adminKey)).publicKey.toBase58()
  461 | 
  462 |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  463 |       headers: withCookie(cookie),
  464 |       data: {
  465 |         tokenAddress: USDC,
  466 |         tokenName: 'FC9ImportSession',
  467 |         walletCount: 3,
  468 |         strategy: 'INCREASE_VOLUME_ONLY',
  469 |         solToDistribute: 0.2,
  470 |         adminKeyMode: 'import',
  471 |         adminPrivateKey: adminKey,
  472 |         poolInfo: {
  473 |           poolId: '', poolType: 'AMM',
  474 |           baseMint: USDC, quoteMint: 'So11111111111111111111111111111111111111112',
  475 |         },
  476 |       },
  477 |     })
> 478 |     expect(res.status()).toBe(201)
      |                          ^ Error: expect(received).toBe(expected) // Object.is equality
  479 |     const body = await res.json()
  480 |     expect(body.ok).toBe(true)
  481 | 
  482 |     // Admin wallet must match imported key
  483 |     expect(body.data.adminWallet).toBe(expectedWallet)
  484 | 
  485 |     console.log(`  ✓ FC-9: session created (import) → admin wallet matches provided key`)
  486 |     R.tests.FC9 = { status: 'PASS', sessionId: body.data.sessionId }
  487 |     flush()
  488 |   })
  489 | 
  490 |   test('FC-10: session lifecycle: create → start → trading → stop → completed', async ({ request }) => {
  491 |     test.setTimeout(180_000)
  492 |     clearAnalytics()
  493 | 
  494 |     const cookie = uniqueCookie()
  495 |     const sessionId = await createTestSession(request, cookie, {
  496 |       walletCount: 5,
  497 |       tokenName: 'FC10Lifecycle',
  498 |       tokenSymbol: 'FCL',
  499 |     })
  500 |     expect(sessionId.length).toBeGreaterThan(5)
  501 | 
  502 |     // Status should be idle
  503 |     const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  504 |       headers: withCookie(cookie),
  505 |     })
  506 |     expect(detailRes.status()).toBe(200)
  507 |     const detail = await detailRes.json()
  508 |     expect(['idle', 'completed']).toContain(detail.data.status)
  509 | 
  510 |     // Start trading
  511 |     const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
  512 |       headers: withCookie(cookie),
  513 |     })
  514 |     expect(startRes.status()).toBe(200)
  515 |     expect((await startRes.json()).ok).toBe(true)
  516 | 
  517 |     // Wait for trading to happen (check analytics file for proof)
  518 |     const deadline = Date.now() + 90_000
  519 |     let volEvents = 0
  520 |     while (Date.now() < deadline) {
  521 |       await new Promise(r => setTimeout(r, 5_000))
  522 |       const store = readAnalytics()
  523 |       volEvents = store.events.filter((e: any) => e.type === 'volume').length
  524 |       if (volEvents >= 3) break
  525 | 
  526 |       const statusRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  527 |         headers: withCookie(cookie), failOnStatusCode: false,
  528 |       })
  529 |       const st = statusRes.ok() ? (await statusRes.json()).data?.status : 'unknown'
  530 |       console.log(`  [FC-10 POLL] status=${st} | volEvents=${volEvents} | ${Math.round((deadline - Date.now()) / 1000)}s left`)
  531 |       if (st === 'completed') break
  532 |     }
  533 | 
  534 |     // Stop trading
  535 |     const stopRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/stop`, {
  536 |       headers: withCookie(cookie), failOnStatusCode: false,
  537 |     })
  538 |     expect([200, 409].includes(stopRes.status())).toBe(true) // 409 if already completed
  539 |     await new Promise(r => setTimeout(r, 2_000))
  540 | 
  541 |     // Verify volume events were recorded
  542 |     const finalStore = readAnalytics()
  543 |     const finalVol = finalStore.events.filter((e: any) => e.type === 'volume')
  544 |     expect(finalVol.length).toBeGreaterThan(0)
  545 | 
  546 |     console.log(`  ✓ FC-10: lifecycle complete → ${finalVol.length} volume events recorded`)
  547 |     R.tests.FC10 = { status: 'PASS', sessionId, volumeEvents: finalVol.length }
  548 |     flush()
  549 |   })
  550 | 
  551 |   test('FC-11: SSE stream delivers real-time swap events', async ({ request }) => {
  552 |     test.setTimeout(120_000)
  553 |     clearAnalytics()
  554 | 
  555 |     const cookie = uniqueCookie()
  556 |     const sessionId = await createTestSession(request, cookie, {
  557 |       walletCount: 5,
  558 |       tokenName: 'FC11SSE',
  559 |       tokenSymbol: 'SSE',
  560 |     })
  561 | 
  562 |     // Start trading
  563 |     await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
  564 |       headers: withCookie(cookie),
  565 |     })
  566 | 
  567 |     // Connect SSE
  568 |     const sseUrl = `${BASE_URL}/api/sessions/events?session=${encodeURIComponent(sessionId)}`
  569 |     const controller = new AbortController()
  570 |     const swapEvents: any[] = []
  571 | 
  572 |     const ssePromise = (async () => {
  573 |       try {
  574 |         const res = await fetch(sseUrl, {
  575 |           headers: { Cookie: cookie },
  576 |           signal: controller.signal,
  577 |         })
  578 |         if (!res.ok || !res.body) return
```