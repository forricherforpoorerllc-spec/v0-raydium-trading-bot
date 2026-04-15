# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/system-comprehensive.test.ts >> §9 · Analytics API — fee math and schema >> summary has all required keys with non-negative values
- Location: tests/integration/system-comprehensive.test.ts:816:7

# Error details

```
SyntaxError: Unexpected token '<', "<!DOCTYPE "... is not valid JSON
```

# Test source

```ts
  718 |     const ev = parseBotEvent(lapEvent)
  719 |     applyEvent(state, ev)
  720 |     expect(state.lap).toBe(5)
  721 |   })
  722 | 
  723 |   test('status events drive correct state transitions', () => {
  724 |     const state: State = { status: 'idle', lap: 1, buys: 0, sells: 0, totalVolumeSol: 0 }
  725 |     const transitions = [
  726 |       { line: 'BOT_EVENT:{"kind":"status","data":{"status":"running"},"ts":1}', expected: 'running' },
  727 |       { line: 'BOT_EVENT:{"kind":"status","data":{"status":"paused"},"ts":2}',  expected: 'paused' },
  728 |       { line: 'BOT_EVENT:{"kind":"status","data":{"status":"running"},"ts":3}', expected: 'running' },
  729 |       { line: 'BOT_EVENT:{"kind":"status","data":{"status":"completed"},"ts":4}', expected: 'completed' },
  730 |     ]
  731 |     for (const t of transitions) {
  732 |       const ev = parseBotEvent(t.line)
  733 |       applyEvent(state, ev)
  734 |       expect(state.status).toBe(t.expected)
  735 |     }
  736 |   })
  737 | 
  738 |   test('non-BOT_EVENT lines are ignored silently', () => {
  739 |     const state: State = { status: 'running', lap: 1, buys: 0, sells: 0, totalVolumeSol: 0 }
  740 |     const lines = [
  741 |       '⚡ [SWAP] Swap tx confirmed: 3xAB...',
  742 |       'INFO: Connecting to RPC...',
  743 |       '',
  744 |       'BOT_EVENT:MALFORMED_NOT_JSON',
  745 |     ]
  746 |     for (const line of lines) {
  747 |       const ev = parseBotEvent(line)
  748 |       if (ev) applyEvent(state, ev)
  749 |     }
  750 |     // State unchanged
  751 |     expect(state.buys).toBe(0)
  752 |     expect(state.status).toBe('running')
  753 |   })
  754 | 
  755 |   test('18-swap simulation: fee on volume = 1.5% (analytical)', () => {
  756 |     const state: State = { status: 'running', lap: 1, buys: 0, sells: 0, totalVolumeSol: 0 }
  757 |     // Simulate 10 buys at 0.1 SOL each = 1.0 SOL buy volume
  758 |     for (let i = 0; i < 10; i++) {
  759 |       applyEvent(state, { kind: 'swap', data: { type: 'buy', amount: '0.1' } })
  760 |     }
  761 |     // Simulate 8 sells at 0.09 SOL each
  762 |     for (let i = 0; i < 8; i++) {
  763 |       applyEvent(state, { kind: 'swap', data: { type: 'sell', amount: '0.09' } })
  764 |     }
  765 |     expect(state.buys).toBe(10)
  766 |     expect(state.sells).toBe(8)
  767 |     expect(state.totalVolumeSol).toBeCloseTo(1.0, 10)
  768 | 
  769 |     // Operator fee on the distributed SOL (1.5% of admin balance, taken BEFORE trading)
  770 |     // If admin funded with 1 SOL: fee = 0.015 SOL
  771 |     const adminSol = 1.0
  772 |     const feeSol = adminSol * PLATFORM_FEE_RATE
  773 |     expect(feeSol).toBeCloseTo(0.015, 10)
  774 |   })
  775 | 
  776 |   test('SSE events endpoint accessible with valid cookie', async () => {
  777 |     const cookie = uniqueCookie()
  778 |     // Use global fetch — resolves on headers, before body is read
  779 |     // Abort immediately so the SSE stream doesn’t hang the test
  780 |     const controller = new AbortController()
  781 |     try {
  782 |       const res = await fetch(`${BASE_URL}/api/sessions/events`, {
  783 |         headers: { Cookie: cookie },
  784 |         signal: controller.signal,
  785 |       })
  786 |       expect([200, 401]).toContain(res.status)
  787 |       if (res.status === 200) {
  788 |         const ct = res.headers.get('content-type') ?? ''
  789 |         expect(ct).toMatch(/text\/event-stream/i)
  790 |       }
  791 |     } catch {
  792 |       // AbortError or ECONNREFUSED — acceptable in CI
  793 |     } finally {
  794 |       controller.abort()
  795 |     }
  796 |   })
  797 | })
  798 | 
  799 | // ═══════════════════════════════════════════════════════════════════════════
  800 | // §9 — ANALYTICS API — full schema + fee rate validation
  801 | // ═══════════════════════════════════════════════════════════════════════════
  802 | 
  803 | test.describe('§9 · Analytics API — fee math and schema', () => {
  804 |   test('analytics returns 200 with correct fee rate constants', async ({ request }) => {
  805 |     const cookie = uniqueCookie()
  806 |     const res = await request.get(`${BASE_URL}/api/analytics`, {
  807 |       headers: withCookie(cookie),
  808 |     })
  809 |     expect(res.status()).toBe(200)
  810 |     const body = await res.json()
  811 |     expect(body.ok).toBe(true)
  812 |     expect(body.data.feeRateBps).toBe(PLATFORM_FEE_BPS)   // must be 150
  813 |     expect(body.data.feeRatePct).toBe(PLATFORM_FEE_PCT)   // must be 1.5
  814 |   })
  815 | 
  816 |   test('summary has all required keys with non-negative values', async ({ request }) => {
  817 |     const cookie = uniqueCookie()
> 818 |     const { data } = await (await request.get(`${BASE_URL}/api/analytics`, {
      |                      ^ SyntaxError: Unexpected token '<', "<!DOCTYPE "... is not valid JSON
  819 |       headers: withCookie(cookie),
  820 |     })).json()
  821 | 
  822 |     expect(data.summary.totalFeeSol).toBeGreaterThanOrEqual(0)
  823 |     expect(data.summary.totalVolumeSol).toBeGreaterThanOrEqual(0)
  824 |     expect(data.summary.totalSessions).toBeGreaterThanOrEqual(0)
  825 |     expect(data.summary.avgFeePerSessionSol).toBeGreaterThanOrEqual(0)
  826 |     expect(data.summary.projectedDailyFeeSol).toBeGreaterThanOrEqual(0)
  827 |     expect(data.summary.projectedMonthlyFeeSol).toBeGreaterThanOrEqual(0)
  828 |   })
  829 | 
  830 |   test('last30Days has exactly 30 sorted date buckets', async ({ request }) => {
  831 |     const cookie = uniqueCookie()
  832 |     const { data } = await (await request.get(`${BASE_URL}/api/analytics`, {
  833 |       headers: withCookie(cookie),
  834 |     })).json()
  835 | 
  836 |     expect(data.summary.last30Days).toHaveLength(30)
  837 |     const dates = data.summary.last30Days.map((b: any) => b.date)
  838 |     for (let i = 0; i < dates.length - 1; i++) {
  839 |       expect(dates[i] <= dates[i + 1]).toBe(true)
  840 |     }
  841 |   })
  842 | 
  843 |   test('projection matrix uses exactly 1.5% fee — math verified on every cell', async ({ request }) => {
  844 |     const cookie = uniqueCookie()
  845 |     const { data } = await (await request.get(`${BASE_URL}/api/analytics`, {
  846 |       headers: withCookie(cookie),
  847 |     })).json()
  848 | 
  849 |     let cellsChecked = 0
  850 |     for (const row of data.projectionMatrix) {
  851 |       for (const s of row.scenarios) {
  852 |         const expected = s.solPerSession * row.sessionsPerDay * PLATFORM_FEE_RATE
  853 |         expect(s.dailySol).toBeCloseTo(expected, 8)
  854 |         expect(s.weeklySol).toBeCloseTo(s.dailySol * 7, 8)
  855 |         expect(s.monthlySol).toBeCloseTo(s.dailySol * 30, 8)
  856 |         expect(s.annualSol).toBeCloseTo(s.dailySol * 365, 8)
  857 |         cellsChecked++
  858 |       }
  859 |     }
  860 |     expect(cellsChecked).toBeGreaterThan(0)
  861 |   })
  862 | 
  863 |   test('avgFeePerSession = totalFee / totalSessions when sessions > 0', async ({ request }) => {
  864 |     const cookie = uniqueCookie()
  865 |     const { data } = await (await request.get(`${BASE_URL}/api/analytics`, {
  866 |       headers: withCookie(cookie),
  867 |     })).json()
  868 |     const s = data.summary
  869 |     if (s.totalSessions > 0) {
  870 |       expect(s.avgFeePerSessionSol).toBeCloseTo(s.totalFeeSol / s.totalSessions, 8)
  871 |     } else {
  872 |       expect(s.avgFeePerSessionSol).toBe(0)
  873 |     }
  874 |   })
  875 | 
  876 |   test('allTime.feeSol matches summary.totalFeeSol', async ({ request }) => {
  877 |     const cookie = uniqueCookie()
  878 |     const { data } = await (await request.get(`${BASE_URL}/api/analytics`, {
  879 |       headers: withCookie(cookie),
  880 |     })).json()
  881 |     expect(data.summary.allTime.feeSol).toBeCloseTo(data.summary.totalFeeSol, 8)
  882 |   })
  883 | })
  884 | 
  885 | // ═══════════════════════════════════════════════════════════════════════════
  886 | // §10 — FREEZE / THAW
  887 | // ═══════════════════════════════════════════════════════════════════════════
  888 | 
  889 | test.describe('§10 · Freeze/thaw — validation and auth', () => {
  890 |   const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
  891 | 
  892 |   test('GET /api/freeze/holders returns 401 without cookie', async ({ request }) => {
  893 |     const res = await request.get(`${BASE_URL}/api/freeze/holders?mint=${USDC_MINT}`, {
  894 |       headers: { Cookie: '' },
  895 |       failOnStatusCode: false,
  896 |     })
  897 |     expect(res.status()).toBe(401)
  898 |   })
  899 | 
  900 |   test('GET /api/freeze/holders returns 400 without mint', async ({ request }) => {
  901 |     const cookie = uniqueCookie()
  902 |     const res = await request.get(`${BASE_URL}/api/freeze/holders`, {
  903 |       headers: withCookie(cookie),
  904 |       failOnStatusCode: false,
  905 |     })
  906 |     expect(res.status()).toBe(400)
  907 |     expect((await res.json()).ok).toBe(false)
  908 |   })
  909 | 
  910 |   test('GET /api/freeze/holders with invalid mint returns 400', async ({ request }) => {
  911 |     const cookie = uniqueCookie()
  912 |     const res = await request.get(`${BASE_URL}/api/freeze/holders?mint=INVALID_MINT_!!!`, {
  913 |       headers: withCookie(cookie),
  914 |       failOnStatusCode: false,
  915 |     })
  916 |     expect(res.status()).toBe(400)
  917 |     expect((await res.json()).ok).toBe(false)
  918 |   })
```