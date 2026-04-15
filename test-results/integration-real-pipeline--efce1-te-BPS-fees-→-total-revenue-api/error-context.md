# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/real-pipeline.test.ts >> PIPELINE 9 — Token launch + snipe + fee: pumpfun & raydium DRY_RUN >> full fee pipeline: launch fee → distribute BPS fees → total revenue
- Location: tests/integration/real-pipeline.test.ts:967:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

# Test source

```ts
  940  | 
  941  |     RESULTS.pipelines.P9_snipe_limit = { status: 'PASS' }
  942  |     flushResults()
  943  |   })
  944  | 
  945  |   // ── 9E: Validation — missing fields ────────────────────────────────────
  946  |   test('launch validation: missing required fields → 400', async ({ request }) => {
  947  |     const cookie = uniqueCookie()
  948  |     const badCases = [
  949  |       { mode: 'pumpfun' },                    // missing name + symbol
  950  |       { name: 'Token', symbol: 'T' },         // missing mode
  951  |       { mode: 'raydium', name: 'Token' },     // missing symbol
  952  |       { mode: 'pumpfun', symbol: 'T' },       // missing name
  953  |     ]
  954  |     for (const data of badCases) {
  955  |       const res = await request.post(`${BASE_URL}/api/launch`, {
  956  |         headers: withCookie(cookie), data, failOnStatusCode: false,
  957  |       })
  958  |       expect(res.status()).toBe(400)
  959  |     }
  960  |     console.log(`  ✓ All ${badCases.length} invalid payloads → 400`)
  961  | 
  962  |     RESULTS.pipelines.P9_launch_validation = { status: 'PASS', badCases: badCases.length }
  963  |     flushResults()
  964  |   })
  965  | 
  966  |   // ── 9F: Fee flow simulation — launch fee + ongoing 1.5% BPS fee ────────
  967  |   test('full fee pipeline: launch fee → distribute BPS fees → total revenue', async ({ request }) => {
  968  |     const cookie = uniqueCookie()
  969  | 
  970  |     console.log(`\n${'═'.repeat(80)}`)
  971  |     console.log('  LAUNCH 9F — FULL FEE PIPELINE SIMULATION')
  972  |     console.log(`${'═'.repeat(80)}`)
  973  | 
  974  |     // Scenario: User launches on pumpfun, then runs volume for 5 laps
  975  |     // Revenue = launch fee + (1.5% × admin balance) per lap
  976  | 
  977  |     const ADMIN_SOL = 50.0 // 50 SOL admin wallet (50 wallets × 1 SOL)
  978  |     const NUM_LAPS = 5
  979  |     const NUM_WALLETS = 50
  980  | 
  981  |     // 1. Launch fee (flat)
  982  |     const launchFee = LAUNCH_FEE_SOL
  983  |     console.log(`  Launch fee: ${launchFee} SOL`)
  984  | 
  985  |     // 2. Simulate 5 distribution laps with 1.5% fee each
  986  |     // Exact same math as app/api/sessions/[id]/wallets/route.ts
  987  |     let adminSol = ADMIN_SOL
  988  |     let totalDistFee = 0
  989  |     const TX_FEE_BUFFER = 10_000
  990  |     const laps: Array<{ lap: number; adminSol: number; feeSol: number; distSol: number; collected: number }> = []
  991  | 
  992  |     for (let lap = 1; lap <= NUM_LAPS; lap++) {
  993  |       const adminLamports = Math.floor(adminSol * 1e9)
  994  |       const feeLamports = Math.floor(adminLamports * PLATFORM_FEE_BPS / 10_000)
  995  |       const feeSol = feeLamports / 1e9
  996  |       const buffer = TX_FEE_BUFFER * (NUM_WALLETS + 1)
  997  |       const distLamports = adminLamports - feeLamports - buffer
  998  |       const distSol = distLamports / 1e9
  999  | 
  1000 |       totalDistFee += feeSol
  1001 | 
  1002 |       // Simulate: wallets return ~95-100%
  1003 |       const collectedBack = distSol * (0.95 + Math.random() * 0.05)
  1004 |       laps.push({ lap, adminSol, feeSol, distSol, collected: collectedBack })
  1005 |       adminSol = collectedBack
  1006 | 
  1007 |       console.log(`  Lap ${lap}: fee=${feeSol.toFixed(6)} | dist=${distSol.toFixed(6)} | collected=${collectedBack.toFixed(6)}`)
  1008 |     }
  1009 | 
  1010 |     const totalRevenue = launchFee + totalDistFee
  1011 |     console.log(`\n  Launch fee:     ${launchFee.toFixed(6)} SOL`)
  1012 |     console.log(`  Dist fees (5×): ${totalDistFee.toFixed(6)} SOL`)
  1013 |     console.log(`  ── TOTAL REVENUE: ${totalRevenue.toFixed(6)} SOL ──`)
  1014 | 
  1015 |     // ── Verify fee math correctness ─────────────────────────────────────────
  1016 |     // Each lap's fee must be exactly floor(adminLamports * 150 / 10000) / 1e9
  1017 |     for (const l of laps) {
  1018 |       const expectedFee = Math.floor(Math.floor(l.adminSol * 1e9) * PLATFORM_FEE_BPS / 10_000) / 1e9
  1019 |       expect(l.feeSol).toBeCloseTo(expectedFee, 9)
  1020 |     }
  1021 |     console.log(`  ✓ All ${NUM_LAPS} laps have correct fee = floor(admin × 150/10000) lamports`)
  1022 | 
  1023 |     // ── Verify fee rate is always 1.5% ──────────────────────────────────────
  1024 |     for (const l of laps) {
  1025 |       const effectiveRate = l.feeSol / l.adminSol
  1026 |       expect(effectiveRate).toBeGreaterThanOrEqual(0.0149) // floor rounding
  1027 |       expect(effectiveRate).toBeLessThanOrEqual(0.015)
  1028 |     }
  1029 |     console.log(`  ✓ Effective rate: 1.49-1.50% every lap (lamport floor rounding)`)
  1030 | 
  1031 |     // ── Verify total revenue is substantial ─────────────────────────────────
  1032 |     // 50 SOL admin × 1.5% × 5 laps (with ~2.5% decay) ≈ 3.5 SOL dist fees + 0.05 launch
  1033 |     expect(totalDistFee).toBeGreaterThan(3.0)
  1034 |     expect(totalRevenue).toBeGreaterThan(3.0)
  1035 |     console.log(`  ✓ Total dist fee > 3.0 SOL confirmed`)
  1036 |     console.log(`  ✓ Total revenue > 3.0 SOL confirmed`)
  1037 | 
  1038 |     // ── Verify analytics API returns valid fee rate ─────────────────────────
  1039 |     const res = await request.get(`${BASE_URL}/api/analytics`, { headers: withCookie(cookie) })
> 1040 |     expect(res.status()).toBe(200)
       |                          ^ Error: expect(received).toBe(expected) // Object.is equality
  1041 |     const { data } = await res.json()
  1042 |     expect(data.feeRateBps).toBe(PLATFORM_FEE_BPS)
  1043 |     expect(data.feeRatePct).toBe(1.5)
  1044 |     console.log(`  ✓ Analytics API: feeRateBps=${data.feeRateBps}, feeRatePct=${data.feeRatePct}`)
  1045 | 
  1046 |     // ── Verify projection matrix uses correct rate ──────────────────────────
  1047 |     let matrixCells = 0
  1048 |     for (const row of data.projectionMatrix) {
  1049 |       for (const s of row.scenarios) {
  1050 |         const expected = s.solPerSession * row.sessionsPerDay * 0.015
  1051 |         expect(s.dailySol).toBeCloseTo(expected, 6)
  1052 |         matrixCells++
  1053 |       }
  1054 |     }
  1055 |     expect(matrixCells).toBeGreaterThanOrEqual(20)
  1056 |     console.log(`  ✓ Projection matrix: ${matrixCells} cells verified at 1.5%`)
  1057 | 
  1058 |     RESULTS.pipelines.P9_fee_pipeline = {
  1059 |       status: 'PASS',
  1060 |       launchFeeSol: launchFee,
  1061 |       distFeeSol: parseFloat(totalDistFee.toFixed(6)),
  1062 |       totalRevenueSol: parseFloat(totalRevenue.toFixed(6)),
  1063 |       laps: NUM_LAPS,
  1064 |       wallets: NUM_WALLETS,
  1065 |       adminStartSol: ADMIN_SOL,
  1066 |     }
  1067 |     flushResults()
  1068 |   })
  1069 | })
  1070 | 
  1071 | // ══════════════════════════════════════════════════════════════════════════════
  1072 | //  PIPELINE 10 — SWEEP (emergency fund recovery)
  1073 | // ══════════════════════════════════════════════════════════════════════════════
  1074 | test.describe('PIPELINE 10 — Sweep: auth + validation', () => {
  1075 | 
  1076 |   test('sweep: auth required, bad address rejected, valid address accepted', async ({ request }) => {
  1077 |     const cookie = uniqueCookie()
  1078 |     const sessionId = await createTestSession(request, cookie)
  1079 | 
  1080 |     // No auth → 401
  1081 |     const noAuth = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sweep`, {
  1082 |       data: { target: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
  1083 |       failOnStatusCode: false,
  1084 |     })
  1085 |     expect(noAuth.status()).toBe(401)
  1086 | 
  1087 |     // Bad address → 400
  1088 |     const bad = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sweep`, {
  1089 |       headers: withCookie(cookie),
  1090 |       data: { target: 'NOT_VALID!!!!' },
  1091 |       failOnStatusCode: false,
  1092 |     })
  1093 |     expect(bad.status()).toBe(400)
  1094 | 
  1095 |     // Valid address (unfunded → RPC fail but not 400 validation error)
  1096 |     const valid = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sweep`, {
  1097 |       headers: withCookie(cookie),
  1098 |       data: { target: Keypair.generate().publicKey.toBase58() },
  1099 |       failOnStatusCode: false,
  1100 |     })
  1101 |     expect([200, 500, 503]).toContain(valid.status())
  1102 | 
  1103 |     RESULTS.pipelines.P10_sweep = { status: 'PASS' }
  1104 |     flushResults()
  1105 |   })
  1106 | })
  1107 | 
  1108 | // ══════════════════════════════════════════════════════════════════════════════
  1109 | //  PIPELINE 11 — LAUNCH-TO-TRADE: auto-session creation after launch
  1110 | // ══════════════════════════════════════════════════════════════════════════════
  1111 | test.describe('PIPELINE 11 — Launch-to-trade: startTrading auto-creates session', () => {
  1112 |   // 11A: pumpfun launch with startTrading=true → tradingSession in response
  1113 |   test('pumpfun DRY_RUN with startTrading=true returns tradingSession', async ({ request }) => {
  1114 |     const cookie = uniqueCookie()
  1115 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  1116 | 
  1117 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  1118 |       headers: withCookie(cookie),
  1119 |       data: {
  1120 |         mode: 'pumpfun',
  1121 |         name: 'AutoTradeTest',
  1122 |         symbol: 'ATT',
  1123 |         description: 'Launch-to-trade pipeline test',
  1124 |         adminPrivateKey: adminKey,
  1125 |         devBuySol: 0.5,
  1126 |         snipeCount: 1,
  1127 |         jitoTipLamports: 100_000,
  1128 |         dryRun: true,
  1129 |         startTrading: true,
  1130 |         tradingStrategy: 'INCREASE_MAKERS_VOLUME',
  1131 |         tradingWalletCount: 10,
  1132 |         tradingSolToDistribute: 0.5,
  1133 |       },
  1134 |     })
  1135 |     expect(res.status()).toBe(200)
  1136 |     const body = await res.json()
  1137 |     expect(body.ok).toBe(true)
  1138 | 
  1139 |     const d = body.data
  1140 |     console.log(`\n${'═'.repeat(80)}`)
```