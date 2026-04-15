# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/full-capability.test.ts >> RAYDIUM — Create Token / Create Pool >> FC-7: raydium full launch + auto-trade → tradingSession
- Location: tests/integration/full-capability.test.ts:359:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

# Test source

```ts
  297 |         name: 'FC5MintImp',
  298 |         symbol: 'FC5',
  299 |         description: 'Raydium mint-only import key',
  300 |         adminPrivateKey: adminKey,
  301 |         totalSupply: 1_000_000_000,
  302 |         decimals: 9,
  303 |         dryRun: true,
  304 |       },
  305 |     })
  306 |     expect(res.status()).toBe(200)
  307 |     const body = await res.json()
  308 |     expect(body.ok).toBe(true)
  309 | 
  310 |     expect(body.data.generatedPrivateKey).toBeUndefined()
  311 |     expect(JSON.stringify(body)).not.toContain(adminKey)
  312 | 
  313 |     console.log(`  ✓ FC-5: raydium mint-only import → no key leaked`)
  314 |     R.tests.FC5 = { status: 'PASS' }
  315 |     flush()
  316 |   })
  317 | 
  318 |   test('FC-6: raydium full launch (mint + pool) → poolId, bundleStatus', async ({ request }) => {
  319 |     const cookie = uniqueCookie()
  320 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  321 | 
  322 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  323 |       headers: withCookie(cookie),
  324 |       data: {
  325 |         mode: 'raydium',
  326 |         createPool: true,
  327 |         name: 'FC6FullPool',
  328 |         symbol: 'FC6',
  329 |         description: 'Full Raydium launch with pool',
  330 |         adminPrivateKey: adminKey,
  331 |         totalSupply: 1_000_000_000,
  332 |         decimals: 9,
  333 |         initialLiquiditySol: 5,
  334 |         liquidityTokenPct: 20,
  335 |         snipeCount: 2,
  336 |         burnLp: false,
  337 |         dryRun: true,
  338 |       },
  339 |     })
  340 |     expect(res.status()).toBe(200)
  341 |     const body = await res.json()
  342 |     expect(body.ok).toBe(true)
  343 | 
  344 |     const d = body.data
  345 |     expect(d.dryRun).toBe(true)
  346 |     expect(d.mintAddress).toBeTruthy()
  347 |     expect(d.poolId).toBeTruthy()
  348 |     expect(d.adminWallet).toBeTruthy()
  349 |     expect(d.bundleStatus).toContain('DRY RUN')
  350 |     expect(d.snipeCount).toBe(2)
  351 |     // No generated key since we imported
  352 |     expect(d.generatedPrivateKey).toBeUndefined()
  353 | 
  354 |     console.log(`  ✓ FC-6: raydium full launch → pool=${d.poolId}, mint=${d.mintAddress}`)
  355 |     R.tests.FC6 = { status: 'PASS', poolId: d.poolId, mintAddress: d.mintAddress }
  356 |     flush()
  357 |   })
  358 | 
  359 |   test('FC-7: raydium full launch + auto-trade → tradingSession', async ({ request }) => {
  360 |     const cookie = uniqueCookie()
  361 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  362 | 
  363 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  364 |       headers: withCookie(cookie),
  365 |       data: {
  366 |         mode: 'raydium',
  367 |         createPool: true,
  368 |         name: 'FC7AutoTrade',
  369 |         symbol: 'FC7',
  370 |         description: 'Raydium launch + auto-trade',
  371 |         adminPrivateKey: adminKey,
  372 |         totalSupply: 1_000_000_000,
  373 |         decimals: 9,
  374 |         initialLiquiditySol: 5,
  375 |         liquidityTokenPct: 20,
  376 |         snipeCount: 1,
  377 |         dryRun: true,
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
> 397 |     expect(sessionsRes.status()).toBe(200)
      |                                  ^ Error: expect(received).toBe(expected) // Object.is equality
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
  478 |     expect(res.status()).toBe(201)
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
```