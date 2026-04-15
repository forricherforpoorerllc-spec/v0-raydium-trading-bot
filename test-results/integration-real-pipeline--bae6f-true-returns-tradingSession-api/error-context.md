# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/real-pipeline.test.ts >> PIPELINE 11 — Launch-to-trade: startTrading auto-creates session >> raydium DRY_RUN with startTrading=true returns tradingSession
- Location: tests/integration/real-pipeline.test.ts:1175:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

# Test source

```ts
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
  1154 |     expect(sessionsRes.status()).toBe(200)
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
> 1216 |     expect(sessionsRes.status()).toBe(200)
       |                                  ^ Error: expect(received).toBe(expected) // Object.is equality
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
  1255 |     console.log('  LAUNCH 11C — No auto-trade')
  1256 |     console.log(`${'═'.repeat(80)}`)
  1257 | 
  1258 |     expect(d.tradingSession).toBeUndefined()
  1259 |     console.log(`  ✓ No tradingSession in response (startTrading=false)`)
  1260 | 
  1261 |     RESULTS.pipelines.P11_no_auto_trade = { status: 'PASS' }
  1262 |     flushResults()
  1263 |   })
  1264 | })
  1265 | 
  1266 | // ══════════════════════════════════════════════════════════════════════════════
  1267 | //  FINAL — Write comprehensive results report
  1268 | // ══════════════════════════════════════════════════════════════════════════════
  1269 | test('FINAL — write pipeline results to disk', async () => {
  1270 |   flushResults()
  1271 | 
  1272 |   const pipelineCount = Object.keys(RESULTS.pipelines).length
  1273 |   console.log(`\n${'═'.repeat(80)}`)
  1274 |   console.log('  REAL PIPELINE TEST RESULTS')
  1275 |   console.log(`${'═'.repeat(80)}`)
  1276 |   console.log(`  Pipelines verified: ${pipelineCount}`)
  1277 |   for (const [name, data] of Object.entries(RESULTS.pipelines)) {
  1278 |     const d = data as any
  1279 |     const extra = d.buys ? ` | ${d.buys} buys, ${d.sells} sells, ${d.totalBuyVolSol} SOL vol` :
  1280 |                   d.totalFeeSol ? ` | ${d.totalFeeSol.toFixed(6)} SOL fee` :
  1281 |                   d.totalRevenueSol ? ` | ${d.totalRevenueSol.toFixed(6)} SOL total revenue` :
  1282 |                   d.routesBlocked ? ` | ${d.routesBlocked} routes blocked` :
  1283 |                   d.endpointsChecked ? ` | ${d.endpointsChecked} endpoints` :
  1284 |                   d.poolId ? ` | pool: ${d.poolId}` :
  1285 |                   d.snipeCount ? ` | ${d.snipeCount} snipes` : ''
  1286 |     console.log(`  ${d.status === 'PASS' ? '✓' : '✗'} ${name}${extra}`)
  1287 |   }
  1288 |   console.log(`\n  Results: ${RESULTS_FILE}`)
  1289 |   console.log(`${'═'.repeat(80)}\n`)
  1290 | 
  1291 |   expect(fs.existsSync(RESULTS_FILE)).toBe(true)
  1292 | })
  1293 | 
```