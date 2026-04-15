# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/real-pipeline.test.ts >> PIPELINE 11 — Launch-to-trade: startTrading auto-creates session >> pumpfun DRY_RUN with startTrading=true returns tradingSession
- Location: tests/integration/real-pipeline.test.ts:1113:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

# Test source

```ts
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
  1141 |     console.log('  LAUNCH 11A — Pumpfun launch-to-trade')
  1142 |     console.log(`${'═'.repeat(80)}`)
  1143 | 
  1144 |     // tradingSession should exist
  1145 |     expect(d.tradingSession).toBeTruthy()
  1146 |     expect(d.tradingSession.sessionId).toBeTruthy()
  1147 |     expect(typeof d.tradingSession.sessionId).toBe('string')
  1148 |     console.log(`  ✓ Trading session created: ${d.tradingSession.sessionId}`)
  1149 | 
  1150 |     // Verify session exists via sessions API
  1151 |     const sessionsRes = await request.get(`${BASE_URL}/api/sessions`, {
  1152 |       headers: withCookie(cookie),
  1153 |     })
> 1154 |     expect(sessionsRes.status()).toBe(200)
       |                                  ^ Error: expect(received).toBe(expected) // Object.is equality
  1155 |     const sessions = await sessionsRes.json()
  1156 |     // data is the array of SessionSummary directly
  1157 |     const sessionList = Array.isArray(sessions.data) ? sessions.data : sessions.data?.sessions ?? []
  1158 |     const found = sessionList.find((s: any) => s.id === d.tradingSession.sessionId)
  1159 |     expect(found).toBeTruthy()
  1160 |     console.log(`  ✓ Session found in sessions list: status=${found.status}`)
  1161 | 
  1162 |     // Session should have correct token info
  1163 |     expect(found.tokenAddress).toBeTruthy()
  1164 |     console.log(`  ✓ Session has token address: ${found.tokenAddress}`)
  1165 | 
  1166 |     RESULTS.pipelines.P11_launch_to_trade_pumpfun = {
  1167 |       status: 'PASS',
  1168 |       sessionId: d.tradingSession.sessionId,
  1169 |       sessionStatus: found.status,
  1170 |     }
  1171 |     flushResults()
  1172 |   })
  1173 | 
  1174 |   // 11B: raydium launch with startTrading=true → tradingSession in response
  1175 |   test('raydium DRY_RUN with startTrading=true returns tradingSession', async ({ request }) => {
  1176 |     const cookie = uniqueCookie()
  1177 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  1178 | 
  1179 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  1180 |       headers: withCookie(cookie),
  1181 |       data: {
  1182 |         mode: 'raydium',
  1183 |         name: 'AutoTradeRay',
  1184 |         symbol: 'ATR',
  1185 |         description: 'Raydium launch-to-trade test',
  1186 |         adminPrivateKey: adminKey,
  1187 |         createPool: true,
  1188 |         initialLiquiditySol: 5,
  1189 |         liquidityTokenPct: 20,
  1190 |         snipeCount: 2,
  1191 |         dryRun: true,
  1192 |         startTrading: true,
  1193 |         tradingStrategy: 'INCREASE_VOLUME_ONLY',
  1194 |         tradingWalletCount: 15,
  1195 |         tradingSolToDistribute: 1,
  1196 |       },
  1197 |     })
  1198 |     expect(res.status()).toBe(200)
  1199 |     const body = await res.json()
  1200 |     expect(body.ok).toBe(true)
  1201 | 
  1202 |     const d = body.data
  1203 |     console.log(`\n${'═'.repeat(80)}`)
  1204 |     console.log('  LAUNCH 11B — Raydium launch-to-trade')
  1205 |     console.log(`${'═'.repeat(80)}`)
  1206 | 
  1207 |     expect(d.tradingSession).toBeTruthy()
  1208 |     expect(d.tradingSession.sessionId).toBeTruthy()
  1209 |     console.log(`  ✓ Trading session created: ${d.tradingSession.sessionId}`)
  1210 |     console.log(`  ✓ Pool: ${d.poolId}`)
  1211 | 
  1212 |     // Verify session via API
  1213 |     const sessionsRes = await request.get(`${BASE_URL}/api/sessions`, {
  1214 |       headers: withCookie(cookie),
  1215 |     })
  1216 |     expect(sessionsRes.status()).toBe(200)
  1217 |     const sessions = await sessionsRes.json()
  1218 |     const sessionList = Array.isArray(sessions.data) ? sessions.data : sessions.data?.sessions ?? []
  1219 |     const found = sessionList.find((s: any) => s.id === d.tradingSession.sessionId)
  1220 |     expect(found).toBeTruthy()
  1221 |     console.log(`  ✓ Session found: status=${found.status}`)
  1222 | 
  1223 |     RESULTS.pipelines.P11_launch_to_trade_raydium = {
  1224 |       status: 'PASS',
  1225 |       sessionId: d.tradingSession.sessionId,
  1226 |       poolId: d.poolId,
  1227 |     }
  1228 |     flushResults()
  1229 |   })
  1230 | 
  1231 |   // 11C: launch with startTrading=false → no tradingSession
  1232 |   test('launch with startTrading=false returns no tradingSession', async ({ request }) => {
  1233 |     const cookie = uniqueCookie()
  1234 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  1235 | 
  1236 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  1237 |       headers: withCookie(cookie),
  1238 |       data: {
  1239 |         mode: 'pumpfun',
  1240 |         name: 'NoTradeTest',
  1241 |         symbol: 'NTT',
  1242 |         description: 'No auto-trade launch test',
  1243 |         adminPrivateKey: adminKey,
  1244 |         devBuySol: 0.5,
  1245 |         dryRun: true,
  1246 |         startTrading: false,
  1247 |       },
  1248 |     })
  1249 |     expect(res.status()).toBe(200)
  1250 |     const body = await res.json()
  1251 |     expect(body.ok).toBe(true)
  1252 | 
  1253 |     const d = body.data
  1254 |     console.log(`\n${'═'.repeat(80)}`)
```