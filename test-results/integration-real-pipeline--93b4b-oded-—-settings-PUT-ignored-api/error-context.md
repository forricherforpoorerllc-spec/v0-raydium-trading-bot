# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/real-pipeline.test.ts >> PIPELINE 7 — Fee immutability: cannot be changed via settings >> fee BPS and wallet are hardcoded — settings PUT ignored
- Location: tests/integration/real-pipeline.test.ts:631:7

# Error details

```
SyntaxError: Unexpected token '<', "<!DOCTYPE "... is not valid JSON
```

# Test source

```ts
  542 |   })
  543 | })
  544 | 
  545 | // ══════════════════════════════════════════════════════════════════════════════
  546 | //  PIPELINE 5 — SECURITY: no private keys in any response, ever
  547 | // ══════════════════════════════════════════════════════════════════════════════
  548 | test.describe('PIPELINE 5 — Security: private key never leaks', () => {
  549 | 
  550 |   test('10 API responses — zero private key leakage', async ({ request }) => {
  551 |     const cookie = uniqueCookie()
  552 |     const sessionId = await createTestSession(request, cookie)
  553 | 
  554 |     const endpoints: Array<{ m: 'GET' | 'POST'; p: string; d?: any }> = [
  555 |       { m: 'GET',  p: `/api/sessions` },
  556 |       { m: 'GET',  p: `/api/sessions/${sessionId}` },
  557 |       { m: 'GET',  p: `/api/analytics` },
  558 |       { m: 'GET',  p: `/api/settings` },
  559 |       { m: 'POST', p: `/api/sessions/${sessionId}/start` },
  560 |       { m: 'POST', p: `/api/sessions/${sessionId}/stop` },
  561 |       { m: 'POST', p: `/api/sessions/${sessionId}/pause` },
  562 |       { m: 'POST', p: `/api/sessions/${sessionId}/resume` },
  563 |       { m: 'POST', p: `/api/sessions/${sessionId}/wallets`, d: { action: 'distribute' } },
  564 |       { m: 'POST', p: `/api/sessions/${sessionId}/wallets`, d: { action: 'collect' } },
  565 |     ]
  566 | 
  567 |     let checked = 0
  568 |     for (const ep of endpoints) {
  569 |       const res = ep.m === 'GET'
  570 |         ? await request.get(`${BASE_URL}${ep.p}`, { headers: withCookie(cookie), failOnStatusCode: false })
  571 |         : await request.post(`${BASE_URL}${ep.p}`, { headers: withCookie(cookie), data: ep.d || {}, failOnStatusCode: false })
  572 | 
  573 |       const body = await res.text()
  574 |       expect(body).not.toMatch(/privateKey|private_key|secretKey/i)
  575 |       checked++
  576 |     }
  577 | 
  578 |     console.log(`  ✓ ${checked} endpoints verified — zero key leakage`)
  579 |     RESULTS.pipelines.P5_security = { status: 'PASS', endpointsChecked: checked }
  580 |     flushResults()
  581 |   })
  582 | })
  583 | 
  584 | // ══════════════════════════════════════════════════════════════════════════════
  585 | //  PIPELINE 6 — OWNERSHIP ISOLATION
  586 | // ══════════════════════════════════════════════════════════════════════════════
  587 | test.describe('PIPELINE 6 — Ownership: user B cannot access user A sessions', () => {
  588 | 
  589 |   test('all session routes blocked for wrong user', async ({ request }) => {
  590 |     const cookieA = uniqueCookie()
  591 |     const cookieB = uniqueCookie()
  592 |     const sessionId = await createTestSession(request, cookieA)
  593 | 
  594 |     const ops: Array<{ m: 'GET' | 'POST'; p: string; d?: any }> = [
  595 |       { m: 'GET',  p: `/api/sessions/${sessionId}` },
  596 |       { m: 'POST', p: `/api/sessions/${sessionId}/start` },
  597 |       { m: 'POST', p: `/api/sessions/${sessionId}/stop` },
  598 |       { m: 'POST', p: `/api/sessions/${sessionId}/sweep`, d: { target: Keypair.generate().publicKey.toBase58() } },
  599 |       { m: 'POST', p: `/api/sessions/${sessionId}/sell-all` },
  600 |       { m: 'POST', p: `/api/sessions/${sessionId}/close` },
  601 |     ]
  602 | 
  603 |     let blocked = 0
  604 |     for (const op of ops) {
  605 |       const res = op.m === 'GET'
  606 |         ? await request.get(`${BASE_URL}${op.p}`, { headers: withCookie(cookieB), failOnStatusCode: false })
  607 |         : await request.post(`${BASE_URL}${op.p}`, { headers: withCookie(cookieB), data: op.d || {}, failOnStatusCode: false })
  608 |       expect([403, 404]).toContain(res.status())
  609 |       blocked++
  610 |     }
  611 | 
  612 |     // User B's session list must not contain user A's session
  613 |     const listB = await request.get(`${BASE_URL}/api/sessions`, { headers: withCookie(cookieB), failOnStatusCode: false })
  614 |     if (listB.status() === 200) {
  615 |       const { data } = await listB.json()
  616 |       const ids = (data || []).map((s: any) => s.id)
  617 |       expect(ids).not.toContain(sessionId)
  618 |     }
  619 | 
  620 |     console.log(`  ✓ ${blocked} routes blocked for wrong user`)
  621 |     RESULTS.pipelines.P6_ownership = { status: 'PASS', routesBlocked: blocked }
  622 |     flushResults()
  623 |   })
  624 | })
  625 | 
  626 | // ══════════════════════════════════════════════════════════════════════════════
  627 | //  PIPELINE 7 — FEE IMMUTABILITY
  628 | // ══════════════════════════════════════════════════════════════════════════════
  629 | test.describe('PIPELINE 7 — Fee immutability: cannot be changed via settings', () => {
  630 | 
  631 |   test('fee BPS and wallet are hardcoded — settings PUT ignored', async ({ request }) => {
  632 |     const cookie = uniqueCookie()
  633 | 
  634 |     // Try to override fee via settings
  635 |     await request.put(`${BASE_URL}/api/settings`, {
  636 |       headers: withCookie(cookie),
  637 |       data: { PLATFORM_FEE_BPS: '0', PLATFORM_FEE_WALLET: 'ATTACKER_WALLET' },
  638 |       failOnStatusCode: false,
  639 |     })
  640 | 
  641 |     // Settings must not show fee fields
> 642 |     const settings = await (await request.get(`${BASE_URL}/api/settings`, { headers: withCookie(cookie) })).json()
      |                      ^ SyntaxError: Unexpected token '<', "<!DOCTYPE "... is not valid JSON
  643 |     expect(settings.data?.PLATFORM_FEE_BPS).toBeUndefined()
  644 |     expect(settings.data?.PLATFORM_FEE_WALLET).toBeUndefined()
  645 | 
  646 |     // Analytics must still return 150 BPS
  647 |     const analytics = await (await request.get(`${BASE_URL}/api/analytics`, { headers: withCookie(cookie) })).json()
  648 |     expect(analytics.data.feeRateBps).toBe(150)
  649 |     expect(analytics.data.feeRatePct).toBe(1.5)
  650 | 
  651 |     console.log(`  ✓ Fee BPS immutable (150), wallet immutable (${PLATFORM_FEE_WALLET.slice(0, 8)}…)`)
  652 |     RESULTS.pipelines.P7_fee_immutability = { status: 'PASS' }
  653 |     flushResults()
  654 |   })
  655 | })
  656 | 
  657 | // ══════════════════════════════════════════════════════════════════════════════
  658 | //  PIPELINE 8 — FREEZE / THAW VALIDATION
  659 | // ══════════════════════════════════════════════════════════════════════════════
  660 | test.describe('PIPELINE 8 — Freeze/thaw validation gates', () => {
  661 |   const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
  662 | 
  663 |   test('valid freeze actions pass validation, bad inputs rejected', async ({ request }) => {
  664 |     const cookie = uniqueCookie()
  665 |     const keypair = Keypair.generate()
  666 |     const dummyAccount = Keypair.generate().publicKey.toBase58()
  667 | 
  668 |     // Valid actions should NOT return 400 (validation failure)
  669 |     const validActions = ['freeze', 'thaw', 'freeze_all', 'thaw_all', 'freeze_whales']
  670 |     let validationsCleared = 0
  671 |     for (const action of validActions) {
  672 |       try {
  673 |         const res = await request.post(`${BASE_URL}/api/freeze/action`, {
  674 |           headers: withCookie(cookie),
  675 |           data: {
  676 |             action, mint: USDC,
  677 |             adminPrivateKey: bs58.encode(keypair.secretKey),
  678 |             ...(action === 'freeze' || action === 'thaw' ? { tokenAccount: dummyAccount } : {}),
  679 |           },
  680 |           failOnStatusCode: false,
  681 |           timeout: 12_000,
  682 |         })
  683 |         expect(res.status()).not.toBe(400)
  684 |         validationsCleared++
  685 |       } catch { /* RPC timeout — acceptable */ }
  686 |     }
  687 | 
  688 |     // Bad inputs MUST return 400
  689 |     const badAction = await request.post(`${BASE_URL}/api/freeze/action`, {
  690 |       headers: withCookie(cookie),
  691 |       data: { action: 'DRAIN_ALL', mint: USDC, adminPrivateKey: bs58.encode(keypair.secretKey) },
  692 |       failOnStatusCode: false,
  693 |     })
  694 |     expect(badAction.status()).toBe(400)
  695 | 
  696 |     const badMint = await request.post(`${BASE_URL}/api/freeze/action`, {
  697 |       headers: withCookie(cookie),
  698 |       data: { action: 'freeze_all', mint: 'NOT_VALID!!', adminPrivateKey: bs58.encode(keypair.secretKey) },
  699 |       failOnStatusCode: false,
  700 |     })
  701 |     expect(badMint.status()).toBe(400)
  702 | 
  703 |     const missingFields = await request.post(`${BASE_URL}/api/freeze/action`, {
  704 |       headers: withCookie(cookie),
  705 |       data: { action: 'freeze' },
  706 |       failOnStatusCode: false,
  707 |     })
  708 |     expect(missingFields.status()).toBe(400)
  709 | 
  710 |     console.log(`  ✓ ${validationsCleared}/${validActions.length} valid actions cleared, bad inputs rejected`)
  711 |     RESULTS.pipelines.P8_freeze = { status: 'PASS', validationsCleared }
  712 |     flushResults()
  713 |   })
  714 | })
  715 | 
  716 | // ══════════════════════════════════════════════════════════════════════════════
  717 | //  PIPELINE 9 — TOKEN LAUNCH + SNIPE + FEE (full DRY_RUN pipeline)
  718 | // ══════════════════════════════════════════════════════════════════════════════
  719 | test.describe('PIPELINE 9 — Token launch + snipe + fee: pumpfun & raydium DRY_RUN', () => {
  720 |   const LAUNCH_FEE_SOL = 0.05 // swapConfig.LAUNCH_PLATFORM_FEE_SOL default
  721 |   const PLATFORM_FEE_BPS = 150
  722 | 
  723 |   // ── 9A: pump.fun DRY_RUN launch — full response shape + fee math ────────
  724 |   test('pump.fun DRY_RUN launch: response shape, snipe count, fee confirmation, no key leak', async ({ request }) => {
  725 |     const cookie = uniqueCookie()
  726 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  727 | 
  728 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  729 |       headers: withCookie(cookie),
  730 |       data: {
  731 |         mode: 'pumpfun',
  732 |         name: 'LaunchTestPump',
  733 |         symbol: 'LTP',
  734 |         description: 'Real launch pipeline test — pump.fun path',
  735 |         imageUri: 'https://via.placeholder.com/128.png',
  736 |         adminPrivateKey: adminKey,
  737 |         devBuySol: 0.5,
  738 |         snipeCount: 3,
  739 |         snipeSolPerWallet: 0.5,
  740 |         jitoTipLamports: 100_000,
  741 |         dryRun: true,
  742 |       },
```