# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/real-system.test.ts >> PIPELINE 6 — Analytics API: schema, buckets, session count >> multi-session fee tracking: each session counted separately
- Location: tests/integration/real-system.test.ts:716:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

# Test source

```ts
  639 |     recordResult('P3_P4_trading_fee_accumulation', 'PASS',
  640 |       `5 laps | fee=${feeSimResults.totalFeeSol.toFixed(6)} SOL | vol=${feeSimResults.totalVolumeSol.toFixed(4)} SOL | ${feeSimResults.laps.reduce((s,l)=>s+l.buys,0)} buys ${feeSimResults.laps.reduce((s,l)=>s+l.sells,0)} sells`,
  641 |       Date.now() - t0, assertions)
  642 |     flushResults()
  643 |   })
  644 | })
  645 | 
  646 | // ══════════════════════════════════════════════════════════════════════════════
  647 | // PIPELINE 5 — COLLECTION
  648 | // ══════════════════════════════════════════════════════════════════════════════
  649 | test.describe('PIPELINE 5 — Collection: sweep schema + auth + inline math', () => {
  650 |   test('collect inline math: all wallet SOL returns to admin minus keepSol', () => {
  651 |     const t0 = Date.now()
  652 |     let assertions = 0
  653 |     const admin = { sol: 0 }
  654 |     const wallets: SimWallet[] = Array.from({ length: 10 }, (_, i) => ({
  655 |       number: i + 1, solBalance: 0.1, tokenBalance: 50_000, buys: 5, sells: 3, buyVolume: 0.1,
  656 |     }))
  657 |     const { collectedSol, collectedTokens } = simCollect(admin, wallets)
  658 |     expect(collectedSol).toBeGreaterThan(0); assertions++
  659 |     expect(collectedTokens).toBeGreaterThan(0); assertions++
  660 |     expect(admin.sol).toBeGreaterThan(0); assertions++
  661 |     // Each wallet retains only keepSol
  662 |     const keepSol = (50_000 + 900_000) / LAMPORTS_PER_SOL
  663 |     for (const w of wallets) {
  664 |       expect(w.solBalance).toBeCloseTo(keepSol, 4); assertions++
  665 |       expect(w.tokenBalance).toBe(0); assertions++
  666 |     }
  667 |     recordResult('P5_collect_math', 'PASS', `collected ${collectedSol.toFixed(6)} SOL + ${collectedTokens.toFixed(0)} tokens`, Date.now() - t0, assertions)
  668 |   })
  669 | 
  670 |   test('sweep API: auth, invalid address, valid schema', async ({ request }) => {
  671 |     const t0 = Date.now()
  672 |     let assertions = 0
  673 |     const cookie = uniqueCookie()
  674 |     const sessionId = await createTestSession(request, cookie)
  675 | 
  676 |     // Auth guard
  677 |     const noAuth = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sweep`, {
  678 |       data: { target: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
  679 |       failOnStatusCode: false,
  680 |     })
  681 |     expect(noAuth.status()).toBe(401); assertions++
  682 | 
  683 |     // Invalid target
  684 |     const badTarget = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sweep`, {
  685 |       headers: withCookie(cookie),
  686 |       data: { target: 'NOT_A_SOLANA_ADDRESS!!!!' },
  687 |       failOnStatusCode: false,
  688 |     })
  689 |     expect(badTarget.status()).toBe(400); assertions++
  690 |     expect((await badTarget.json()).ok).toBe(false); assertions++
  691 | 
  692 |     // Valid target (unfunded — will fail at RPC level, not validation)
  693 |     const validTarget = Keypair.generate().publicKey.toBase58()
  694 |     const validRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sweep`, {
  695 |       headers: withCookie(cookie),
  696 |       data: { target: validTarget },
  697 |       failOnStatusCode: false,
  698 |     })
  699 |     expect([200, 500, 503]).toContain(validRes.status()); assertions++
  700 |     if (validRes.status() === 200) {
  701 |       const body = await validRes.json()
  702 |       expect(body.ok).toBe(true); assertions++
  703 |       expect(typeof body.data.amount).toBe('number'); assertions++
  704 |       expect(Array.isArray(body.data.txs)).toBe(true); assertions++
  705 |     }
  706 | 
  707 |     recordResult('P5_sweep_api', 'PASS', `auth+validation verified`, Date.now() - t0, assertions)
  708 |     flushResults()
  709 |   })
  710 | })
  711 | 
  712 | // ══════════════════════════════════════════════════════════════════════════════
  713 | // PIPELINE 6 — ANALYTICS API (already partially covered in P3+P4 — deeper check)
  714 | // ══════════════════════════════════════════════════════════════════════════════
  715 | test.describe('PIPELINE 6 — Analytics API: schema, buckets, session count', () => {
  716 |   test('multi-session fee tracking: each session counted separately', async ({ request }) => {
  717 |     const t0 = Date.now()
  718 |     let assertions = 0
  719 | 
  720 |     // Inject fees for 3 different sessions
  721 |     const sessions = ['SessionAlpha', 'SessionBeta', 'SessionGamma']
  722 |     let expectedTotal = 0
  723 |     for (const sid of sessions) {
  724 |       const feeSol = 0.015 * (1 + Math.random())  // 0.015–0.030 SOL each
  725 |       injectFeeEvent({
  726 |         type: 'fee',
  727 |         ts: Date.now(),
  728 |         sessionId: sid,
  729 |         adminBalanceSol: feeSol / PLATFORM_FEE_RATE,
  730 |         feeSol,
  731 |         walletCount: 10,
  732 |         txHash: crypto.randomBytes(32).toString('hex'),
  733 |       })
  734 |       expectedTotal += feeSol
  735 |     }
  736 | 
  737 |     const cookie = uniqueCookie()
  738 |     const res = await request.get(`${BASE_URL}/api/analytics`, { headers: withCookie(cookie) })
> 739 |     expect(res.status()).toBe(200); assertions++
      |                          ^ Error: expect(received).toBe(expected) // Object.is equality
  740 |     const { data } = await res.json()
  741 |     expect(data.summary.totalSessions).toBeGreaterThanOrEqual(3); assertions++
  742 |     expect(data.summary.totalFeeSol).toBeGreaterThan(0); assertions++
  743 |     expect(data.summary.avgFeePerSessionSol).toBeGreaterThan(0); assertions++
  744 |     // avgFeePerSession = totalFee / totalSessions
  745 |     expect(data.summary.avgFeePerSessionSol).toBeCloseTo(
  746 |       data.summary.totalFeeSol / data.summary.totalSessions, 5
  747 |     ); assertions++
  748 |     // 30-day buckets — today's bucket should have fee > 0
  749 |     const today = new Date().toISOString().slice(0, 10)
  750 |     const todayBucket = data.summary.last30Days.find((b: any) => b.date === today)
  751 |     expect(todayBucket).toBeTruthy(); assertions++
  752 |     expect(todayBucket.feeSol).toBeGreaterThan(0); assertions++
  753 | 
  754 |     recordResult('P6_analytics_multi_session', 'PASS', `${sessions.length} sessions tracked`, Date.now() - t0, assertions)
  755 |     flushResults()
  756 |   })
  757 | })
  758 | 
  759 | // ══════════════════════════════════════════════════════════════════════════════
  760 | // PIPELINE 7 — SESSION LIFECYCLE
  761 | // ══════════════════════════════════════════════════════════════════════════════
  762 | test.describe('PIPELINE 7 — Session lifecycle: full state machine', () => {
  763 |   test('create → start → pause → resume → stop → close — all transitions work', async ({ request }) => {
  764 |     const t0 = Date.now()
  765 |     let assertions = 0
  766 |     const cookie = uniqueCookie()
  767 |     const sessionId = await createTestSession(request, cookie)
  768 | 
  769 |     // Initial state: idle
  770 |     const initial = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, { headers: withCookie(cookie) })
  771 |     expect(initial.status()).toBe(200); assertions++
  772 |     expect(['idle', 'completed']).toContain((await initial.json()).data.status); assertions++
  773 | 
  774 |     // Start
  775 |     const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
  776 |       headers: withCookie(cookie),
  777 |     })
  778 |     expect(startRes.status()).toBe(200); assertions++
  779 |     expect((await startRes.json()).ok).toBe(true); assertions++
  780 | 
  781 |     // After start: running, completed, or idle (subprocess may exit quickly in CI)
  782 |     const afterStart = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, { headers: withCookie(cookie) })
  783 |     expect(['running', 'completed', 'idle']).toContain((await afterStart.json()).data.status); assertions++
  784 | 
  785 |     // Pause
  786 |     const pauseRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/pause`, {
  787 |       headers: withCookie(cookie), failOnStatusCode: false,
  788 |     })
  789 |     expect([200, 400]).toContain(pauseRes.status()); assertions++
  790 | 
  791 |     // Resume
  792 |     const resumeRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/resume`, {
  793 |       headers: withCookie(cookie), failOnStatusCode: false,
  794 |     })
  795 |     expect([200, 400]).toContain(resumeRes.status()); assertions++
  796 | 
  797 |     // Stop
  798 |     const stopRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/stop`, {
  799 |       headers: withCookie(cookie), failOnStatusCode: false,
  800 |     })
  801 |     expect([200, 400]).toContain(stopRes.status()); assertions++
  802 | 
  803 |     // Close — DRY_RUN returns zeros with correct schema
  804 |     const closeRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/close`, {
  805 |       headers: withCookie(cookie), failOnStatusCode: false,
  806 |     })
  807 |     if (closeRes.status() === 200) {
  808 |       const body = await closeRes.json()
  809 |       expect(body.ok).toBe(true); assertions++
  810 |       expect(typeof body.data.tokensBurned).toBe('number'); assertions++
  811 |       expect(typeof body.data.accountsClosed).toBe('number'); assertions++
  812 |       expect(typeof body.data.solRecovered).toBe('number'); assertions++
  813 |     } else {
  814 |       expect([400, 404, 500]).toContain(closeRes.status()); assertions++
  815 |     }
  816 | 
  817 |     recordResult('P7_lifecycle', 'PASS', `create→start→pause→resume→stop→close`, Date.now() - t0, assertions)
  818 |     flushResults()
  819 |   })
  820 | 
  821 |   test('sell-all: starts liquidation, returns ok or 400 (state-dependent)', async ({ request }) => {
  822 |     const t0 = Date.now()
  823 |     let assertions = 0
  824 |     const cookie = uniqueCookie()
  825 |     const sessionId = await createTestSession(request, cookie)
  826 | 
  827 |     // Start first so there's a subprocess to sell-all
  828 |     await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, { headers: withCookie(cookie) })
  829 | 
  830 |     const sellAllRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sell-all`, {
  831 |       headers: withCookie(cookie), failOnStatusCode: false,
  832 |     })
  833 |     expect([200, 400]).toContain(sellAllRes.status()); assertions++
  834 |     const body = await sellAllRes.json()
  835 |     expect(typeof body.ok).toBe('boolean'); assertions++
  836 | 
  837 |     recordResult('P7_sell_all', 'PASS', `status=${sellAllRes.status()}`, Date.now() - t0, assertions)
  838 |     flushResults()
  839 |   })
```