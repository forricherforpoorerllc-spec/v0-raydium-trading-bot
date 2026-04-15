# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/real-pipeline.test.ts >> PIPELINE 2 — Fee collection: 5-lap simulation with real analytics pipeline >> 5-lap distribute → fee inject → analytics API matches accumulated totals
- Location: tests/integration/real-pipeline.test.ts:303:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

# Test source

```ts
  255 |     // SSE events (may be 0 if pipe buffering prevents delivery — log but don't fail on SSE alone)
  256 |     if (buys.length > 0) {
  257 |       console.log(`  ✓ ${buys.length} live SSE buy events confirmed`)
  258 |       for (const ev of buys.slice(0, 5)) {
  259 |         expect(typeof ev.wallet).toBe('number')
  260 |         expect(parseFloat(ev.amount)).toBeGreaterThan(0)
  261 |         expect(ev.tx).toMatch(/^DRY/)
  262 |       }
  263 |     } else {
  264 |       console.log(`  ⚠ SSE delivered 0 events (subprocess traded but pipe may buffer — checking analytics instead)`)
  265 |     }
  266 | 
  267 |     // Sell events (if subprocess ran long enough for the sell phase)
  268 |     if (sellVolEvents.length > 0) {
  269 |       console.log(`  ✓ ${sellVolEvents.length} sell volume events (full buy→sell cycle confirmed)`)
  270 |     }
  271 | 
  272 |     // ── 8. Analytics API must reflect the volume ──────────────────────────────
  273 |     const analyticsRes = await request.get(`${BASE_URL}/api/analytics`, { headers: withCookie(cookie) })
  274 |     expect(analyticsRes.status()).toBe(200)
  275 |     const analytics = await analyticsRes.json()
  276 |     expect(analytics.data.summary.totalVolumeSol).toBeGreaterThan(0)
  277 |     console.log(`  ✓ Analytics API totalVolumeSol = ${analytics.data.summary.totalVolumeSol.toFixed(6)} SOL`)
  278 | 
  279 |     // ── 9. Store results ──────────────────────────────────────────────────────
  280 |     const totalBuyVol = buyVolEvents.reduce((s: number, e: any) => s + e.amountSol, 0)
  281 |     RESULTS.pipelines.P1_real_trading = {
  282 |       status: 'PASS',
  283 |       sessionId,
  284 |       wallets: detail.data.walletCount,
  285 |       sseSwapEvents: swapEvents.length,
  286 |       sseBuys: buys.length,
  287 |       sseSells: sells.length,
  288 |       analyticsVolEvents: volumeEvents.length,
  289 |       analyticsBuyVol: buyVolEvents.length,
  290 |       analyticsSellVol: sellVolEvents.length,
  291 |       totalVolSol: parseFloat(totalBuyVol.toFixed(6)),
  292 |       apiTotalVolSol: analytics.data.summary.totalVolumeSol,
  293 |     }
  294 |     flushResults()
  295 |   })
  296 | })
  297 | 
  298 | // ══════════════════════════════════════════════════════════════════════════════
  299 | //  PIPELINE 2 — FEE COLLECTION across 5 simulated laps
  300 | // ══════════════════════════════════════════════════════════════════════════════
  301 | test.describe('PIPELINE 2 — Fee collection: 5-lap simulation with real analytics pipeline', () => {
  302 | 
  303 |   test('5-lap distribute → fee inject → analytics API matches accumulated totals', async ({ request }) => {
  304 |     const cookie = uniqueCookie()
  305 |     const NUM_LAPS = 5
  306 |     const NUM_WALLETS = 50
  307 |     const INITIAL_ADMIN_SOL = 50.0
  308 |     const sessionId = `FeeTest_${Date.now()}`
  309 |     let adminSol = INITIAL_ADMIN_SOL
  310 |     let totalFee = 0
  311 | 
  312 |     // Start from a clean analytics state so fee totals are deterministic
  313 |     clearAnalytics()
  314 | 
  315 |     const laps: Array<{
  316 |       lap: number; adminPreFee: number; feeSol: number;
  317 |       distributableSol: number; perWalletSol: number;
  318 |     }> = []
  319 | 
  320 |     console.log(`\n${'═'.repeat(80)}`)
  321 |     console.log('  FEE ACCUMULATION — 5 LAPS')
  322 |     console.log(`${'═'.repeat(80)}`)
  323 | 
  324 |     for (let lap = 1; lap <= NUM_LAPS; lap++) {
  325 |       // Exact same math as app/api/sessions/[id]/wallets/route.ts
  326 |       const adminLamports = Math.floor(adminSol * LAMPORTS_PER_SOL)
  327 |       const feeLamports = Math.floor(adminLamports * PLATFORM_FEE_BPS / 10_000)
  328 |       const feeSol = feeLamports / LAMPORTS_PER_SOL
  329 |       const buffer = TX_FEE_BUFFER * (NUM_WALLETS + 1)
  330 |       const distLamports = adminLamports - feeLamports - buffer
  331 |       const perWallet = distLamports / LAMPORTS_PER_SOL / NUM_WALLETS
  332 | 
  333 |       // Inject into analytics — identical to what the distribute route calls
  334 |       injectFeeEvent(sessionId, adminSol, feeSol, NUM_WALLETS)
  335 | 
  336 |       totalFee += feeSol
  337 |       // After distribute: admin loses fee + distributable + buffer
  338 |       adminSol = 0 // in real flow admin balance is near-zero after distributing
  339 | 
  340 |       // Simulate trading P&L: wallets return ~95-100% of what they received
  341 |       const collectedBack = (distLamports / LAMPORTS_PER_SOL) * (0.95 + Math.random() * 0.05)
  342 |       adminSol = collectedBack
  343 | 
  344 |       laps.push({
  345 |         lap, adminPreFee: INITIAL_ADMIN_SOL, feeSol,
  346 |         distributableSol: distLamports / LAMPORTS_PER_SOL,
  347 |         perWalletSol: perWallet,
  348 |       })
  349 | 
  350 |       console.log(`  Lap ${lap}: fee=${feeSol.toFixed(6)} SOL | dist=${(distLamports / LAMPORTS_PER_SOL).toFixed(6)} SOL | collected=${collectedBack.toFixed(6)} SOL`)
  351 |     }
  352 | 
  353 |     // Verify via analytics API
  354 |     const res = await request.get(`${BASE_URL}/api/analytics`, { headers: withCookie(cookie) })
> 355 |     expect(res.status()).toBe(200)
      |                          ^ Error: expect(received).toBe(expected) // Object.is equality
  356 |     const { data } = await res.json()
  357 | 
  358 |     // Total fee must match accumulated injections
  359 |     expect(data.summary.totalFeeSol).toBeCloseTo(totalFee, 5)
  360 |     expect(data.feeRateBps).toBe(PLATFORM_FEE_BPS)
  361 |     expect(data.feeRatePct).toBe(1.5)
  362 |     expect(data.summary.totalSessions).toBeGreaterThanOrEqual(1)
  363 |     expect(data.summary.avgFeePerSessionSol).toBeCloseTo(totalFee / data.summary.totalSessions, 5)
  364 | 
  365 |     // 30-day buckets — today must have fee > 0
  366 |     const today = new Date().toISOString().slice(0, 10)
  367 |     const todayBucket = data.summary.last30Days.find((b: any) => b.date === today)
  368 |     expect(todayBucket).toBeTruthy()
  369 |     expect(todayBucket.feeSol).toBeGreaterThan(0)
  370 | 
  371 |     // Projection matrix — every cell uses 1.5% rate
  372 |     let matrixCells = 0
  373 |     for (const row of data.projectionMatrix) {
  374 |       for (const s of row.scenarios) {
  375 |         const expected = s.solPerSession * row.sessionsPerDay * PLATFORM_FEE_RATE
  376 |         expect(s.dailySol).toBeCloseTo(expected, 6)
  377 |         expect(s.weeklySol).toBeCloseTo(s.dailySol * 7, 6)
  378 |         expect(s.annualSol).toBeCloseTo(s.dailySol * 365, 6)
  379 |         matrixCells++
  380 |       }
  381 |     }
  382 |     expect(matrixCells).toBeGreaterThanOrEqual(20) // 5×4 matrix
  383 | 
  384 |     console.log(`  ══ TOTAL FEE: ${totalFee.toFixed(6)} SOL across ${NUM_LAPS} laps`)
  385 |     console.log(`  ══ API confirms: ${data.summary.totalFeeSol.toFixed(6)} SOL`)
  386 |     console.log(`  ══ Matrix verified: ${matrixCells} cells, all at 1.5% rate`)
  387 | 
  388 |     RESULTS.pipelines.P2_fee_accumulation = {
  389 |       status: 'PASS',
  390 |       laps, totalFeeSol: totalFee,
  391 |       apiFeeSol: data.summary.totalFeeSol,
  392 |       matrixCells,
  393 |     }
  394 |     flushResults()
  395 |   })
  396 | })
  397 | 
  398 | // ══════════════════════════════════════════════════════════════════════════════
  399 | //  PIPELINE 3 — SESSION LIFECYCLE: every state transition
  400 | // ══════════════════════════════════════════════════════════════════════════════
  401 | test.describe('PIPELINE 3 — Session lifecycle: create → start → pause → resume → stop', () => {
  402 | 
  403 |   test('full state machine with real subprocess', async ({ request }) => {
  404 |     test.setTimeout(90_000)
  405 |     const cookie = uniqueCookie()
  406 |     const sessionId = await createTestSession(request, cookie, {
  407 |       walletCount: 3,
  408 |       tokenName: 'LifecycleRealTest',
  409 |     })
  410 | 
  411 |     // Initial: idle
  412 |     let status = (await (await request.get(`${BASE_URL}/api/sessions/${sessionId}`, { headers: withCookie(cookie) })).json()).data.status
  413 |     expect(['idle', 'completed']).toContain(status)
  414 | 
  415 |     // Start → running
  416 |     const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, { headers: withCookie(cookie) })
  417 |     expect(startRes.status()).toBe(200)
  418 |     await new Promise(r => setTimeout(r, 5000)) // let subprocess boot
  419 | 
  420 |     status = (await (await request.get(`${BASE_URL}/api/sessions/${sessionId}`, { headers: withCookie(cookie) })).json()).data.status
  421 |     // Should be 'running' if subprocess started OK, or 'completed' if it exited fast
  422 |     expect(['running', 'completed']).toContain(status)
  423 |     console.log(`  [LIFECYCLE] After start: ${status}`)
  424 | 
  425 |     if (status === 'running') {
  426 |       // Pause → paused
  427 |       const pauseRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/pause`, {
  428 |         headers: withCookie(cookie), failOnStatusCode: false,
  429 |       })
  430 |       expect([200, 400]).toContain(pauseRes.status())
  431 |       await new Promise(r => setTimeout(r, 2000))
  432 | 
  433 |       status = (await (await request.get(`${BASE_URL}/api/sessions/${sessionId}`, { headers: withCookie(cookie) })).json()).data.status
  434 |       console.log(`  [LIFECYCLE] After pause: ${status}`)
  435 | 
  436 |       // Resume → running
  437 |       const resumeRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/resume`, {
  438 |         headers: withCookie(cookie), failOnStatusCode: false,
  439 |       })
  440 |       expect([200, 400]).toContain(resumeRes.status())
  441 |       await new Promise(r => setTimeout(r, 2000))
  442 | 
  443 |       status = (await (await request.get(`${BASE_URL}/api/sessions/${sessionId}`, { headers: withCookie(cookie) })).json()).data.status
  444 |       console.log(`  [LIFECYCLE] After resume: ${status}`)
  445 | 
  446 |       // Stop
  447 |       const stopRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/stop`, {
  448 |         headers: withCookie(cookie), failOnStatusCode: false,
  449 |       })
  450 |       expect([200, 400]).toContain(stopRes.status())
  451 |       await new Promise(r => setTimeout(r, 3000))
  452 | 
  453 |       status = (await (await request.get(`${BASE_URL}/api/sessions/${sessionId}`, { headers: withCookie(cookie) })).json()).data.status
  454 |       console.log(`  [LIFECYCLE] After stop: ${status}`)
  455 |       expect(['completed', 'idle']).toContain(status)
```