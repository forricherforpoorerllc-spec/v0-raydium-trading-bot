# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/full-capability.test.ts >> SECURITY >> FC-29: private key never appears in list/detail responses
- Location: tests/integration/full-capability.test.ts:1230:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 201
Received: 500
```

# Test source

```ts
  1149 | 
  1150 |     // Try to override fee
  1151 |     await request.put(`${BASE_URL}/api/settings`, {
  1152 |       headers: withCookie(cookie),
  1153 |       data: { PLATFORM_FEE_BPS: '0', PLATFORM_FEE_WALLET: 'EVIL_WALLET' },
  1154 |       failOnStatusCode: false,
  1155 |     })
  1156 | 
  1157 |     // Fee must remain 150 BPS
  1158 |     const analytics = await (await request.get(`${BASE_URL}/api/analytics`, {
  1159 |       headers: withCookie(cookie),
  1160 |     })).json()
  1161 |     expect(analytics.data.feeRateBps).toBe(150)
  1162 |     expect(analytics.data.feeRatePct).toBe(1.5)
  1163 | 
  1164 |     // Settings must not expose fee fields
  1165 |     const settings = await (await request.get(`${BASE_URL}/api/settings`, {
  1166 |       headers: withCookie(cookie),
  1167 |     })).json()
  1168 |     expect(settings.data?.PLATFORM_FEE_BPS).toBeUndefined()
  1169 |     expect(settings.data?.PLATFORM_FEE_WALLET).toBeUndefined()
  1170 | 
  1171 |     console.log(`  ✓ FC-27: fee immutable — 150 BPS, cannot be overridden via settings`)
  1172 |     R.tests.FC27 = { status: 'PASS' }
  1173 |     flush()
  1174 |   })
  1175 | })
  1176 | 
  1177 | // ══════════════════════════════════════════════════════════════════════════════
  1178 | //  ANALYTICS
  1179 | // ══════════════════════════════════════════════════════════════════════════════
  1180 | test.describe('ANALYTICS', () => {
  1181 | 
  1182 |   test('FC-28: analytics API → summary + projection matrix + fee rate', async ({ request }) => {
  1183 |     const cookie = uniqueCookie()
  1184 | 
  1185 |     const res = await request.get(`${BASE_URL}/api/analytics`, {
  1186 |       headers: withCookie(cookie),
  1187 |     })
  1188 |     expect(res.status()).toBe(200)
  1189 |     const body = await res.json()
  1190 |     expect(body.ok).toBe(true)
  1191 | 
  1192 |     const d = body.data
  1193 |     // Summary
  1194 |     expect(d.summary).toBeTruthy()
  1195 |     expect(typeof d.summary.totalVolumeSol).toBe('number')
  1196 |     expect(typeof d.summary.totalFeeSol).toBe('number')
  1197 |     expect(typeof d.summary.totalSessions).toBe('number')
  1198 |     expect(Array.isArray(d.summary.last30Days)).toBe(true)
  1199 | 
  1200 |     // Projection matrix
  1201 |     expect(Array.isArray(d.projectionMatrix)).toBe(true)
  1202 |     expect(d.projectionMatrix.length).toBeGreaterThanOrEqual(4)
  1203 |     for (const row of d.projectionMatrix) {
  1204 |       expect(row.sessionsPerDay).toBeGreaterThan(0)
  1205 |       expect(Array.isArray(row.scenarios)).toBe(true)
  1206 |       for (const s of row.scenarios) {
  1207 |         expect(s.solPerSession).toBeGreaterThan(0)
  1208 |         const expected = s.solPerSession * row.sessionsPerDay * 0.015
  1209 |         expect(s.dailySol).toBeCloseTo(expected, 6)
  1210 |         expect(s.weeklySol).toBeCloseTo(s.dailySol * 7, 6)
  1211 |         expect(s.annualSol).toBeCloseTo(s.dailySol * 365, 6)
  1212 |       }
  1213 |     }
  1214 | 
  1215 |     // Fee rate
  1216 |     expect(d.feeRateBps).toBe(150)
  1217 |     expect(d.feeRatePct).toBe(1.5)
  1218 | 
  1219 |     console.log(`  ✓ FC-28: analytics → vol=${d.summary.totalVolumeSol}, fee=${d.summary.totalFeeSol}, matrix=${d.projectionMatrix.length}x${d.projectionMatrix[0]?.scenarios?.length}`)
  1220 |     R.tests.FC28 = { status: 'PASS' }
  1221 |     flush()
  1222 |   })
  1223 | })
  1224 | 
  1225 | // ══════════════════════════════════════════════════════════════════════════════
  1226 | //  SECURITY
  1227 | // ══════════════════════════════════════════════════════════════════════════════
  1228 | test.describe('SECURITY', () => {
  1229 | 
  1230 |   test('FC-29: private key never appears in list/detail responses', async ({ request }) => {
  1231 |     const cookie = uniqueCookie()
  1232 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  1233 | 
  1234 |     // Create session with known key
  1235 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  1236 |       headers: withCookie(cookie),
  1237 |       data: {
  1238 |         tokenAddress: USDC,
  1239 |         tokenName: 'FC29Security',
  1240 |         walletCount: 3,
  1241 |         adminKeyMode: 'import',
  1242 |         adminPrivateKey: adminKey,
  1243 |         poolInfo: {
  1244 |           poolId: '', poolType: 'AMM',
  1245 |           baseMint: USDC, quoteMint: 'So11111111111111111111111111111111111111112',
  1246 |         },
  1247 |       },
  1248 |     })
> 1249 |     expect(createRes.status()).toBe(201)
       |                                ^ Error: expect(received).toBe(expected) // Object.is equality
  1250 |     const sessionId = (await createRes.json()).data.sessionId
  1251 | 
  1252 |     // List should not contain key
  1253 |     const listRes = await request.get(`${BASE_URL}/api/sessions`, {
  1254 |       headers: withCookie(cookie),
  1255 |     })
  1256 |     expect(JSON.stringify(await listRes.json())).not.toContain(adminKey)
  1257 | 
  1258 |     // Detail should not contain key
  1259 |     const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  1260 |       headers: withCookie(cookie),
  1261 |     })
  1262 |     expect(JSON.stringify(await detailRes.json())).not.toContain(adminKey)
  1263 | 
  1264 |     // Wallets should not contain key
  1265 |     const walletsRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}/wallets`, {
  1266 |       headers: withCookie(cookie),
  1267 |     })
  1268 |     expect(JSON.stringify(await walletsRes.json())).not.toContain(adminKey)
  1269 | 
  1270 |     console.log(`  ✓ FC-29: private key never appears in list/detail/wallets responses`)
  1271 |     R.tests.FC29 = { status: 'PASS' }
  1272 |     flush()
  1273 |   })
  1274 | 
  1275 |   test('FC-30: cross-user isolation → user B cannot access user A sessions', async ({ request }) => {
  1276 |     const cookieA = uniqueCookie()
  1277 |     const cookieB = uniqueCookie()
  1278 | 
  1279 |     // User A creates a session
  1280 |     const sessionId = await createTestSession(request, cookieA, { tokenName: 'FC30Isolation' })
  1281 | 
  1282 |     // User B should NOT see it
  1283 |     const listB = await request.get(`${BASE_URL}/api/sessions`, {
  1284 |       headers: withCookie(cookieB),
  1285 |     })
  1286 |     const sessionsB = Array.isArray((await listB.json()).data) ? (await listB.json()).data : []
  1287 |     // Re-read for proper parsing
  1288 |     const listBBody = await (await request.get(`${BASE_URL}/api/sessions`, {
  1289 |       headers: withCookie(cookieB),
  1290 |     })).json()
  1291 |     const listBArr = Array.isArray(listBBody.data) ? listBBody.data : listBBody.data?.sessions ?? []
  1292 |     const foundByB = listBArr.find((s: any) => s.id === sessionId)
  1293 |     expect(foundByB).toBeFalsy()
  1294 | 
  1295 |     // User B cannot access session detail
  1296 |     const detailB = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  1297 |       headers: withCookie(cookieB),
  1298 |       failOnStatusCode: false,
  1299 |     })
  1300 |     expect([403, 404]).toContain(detailB.status())
  1301 | 
  1302 |     // User B cannot start the session
  1303 |     const startB = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
  1304 |       headers: withCookie(cookieB),
  1305 |       failOnStatusCode: false,
  1306 |     })
  1307 |     expect([403, 404]).toContain(startB.status())
  1308 | 
  1309 |     // User B cannot delete the session
  1310 |     const deleteB = await request.delete(`${BASE_URL}/api/sessions/${sessionId}`, {
  1311 |       headers: withCookie(cookieB),
  1312 |       failOnStatusCode: false,
  1313 |     })
  1314 |     expect([403, 404]).toContain(deleteB.status())
  1315 | 
  1316 |     console.log(`  ✓ FC-30: user B blocked from user A's session (detail/start/delete all rejected)`)
  1317 |     R.tests.FC30 = { status: 'PASS' }
  1318 |     flush()
  1319 |   })
  1320 | 
  1321 |   test('FC-31: requests without cookie still get auto-identity from middleware + validation enforced', async ({ request }) => {
  1322 |     // The middleware auto-sets a uid cookie on every request, so true 401s
  1323 |     // only happen if getUserId can't extract identity. POST routes with
  1324 |     // empty body will fail on validation (400) rather than auth.
  1325 |     // Prime the cookie: middleware auto-sets uid on first response,
  1326 |     // so fire one throwaway request so subsequent calls carry it.
  1327 |     await request.fetch(`${BASE_URL}/api/settings`, { failOnStatusCode: false })
  1328 | 
  1329 |     const routes = [
  1330 |       { method: 'GET',  path: '/api/sessions',            expect: [200] },
  1331 |       { method: 'POST', path: '/api/sessions',            expect: [400] },       // missing tokenAddress
  1332 |       { method: 'GET',  path: '/api/sessions/fake-id',    expect: [404] },
  1333 |       { method: 'POST', path: '/api/sessions/fake-id/start', expect: [404] },
  1334 |       { method: 'POST', path: '/api/sessions/fake-id/stop',  expect: [404] },
  1335 |       { method: 'POST', path: '/api/sessions/fake-id/close', expect: [404] },
  1336 |       { method: 'POST', path: '/api/sessions/fake-id/sweep', expect: [400, 404, 500] },
  1337 |       { method: 'GET',  path: '/api/sessions/fake-id/wallets', expect: [404] },
  1338 |       { method: 'POST', path: '/api/launch',              expect: [400] },       // missing mode
  1339 |       { method: 'POST', path: '/api/freeze/action',       expect: [400] },       // missing action
  1340 |       { method: 'POST', path: '/api/burn',                expect: [400] },       // missing mint
  1341 |       { method: 'GET',  path: '/api/analytics',           expect: [200] },
  1342 |       { method: 'GET',  path: '/api/settings',            expect: [200] },
  1343 |       { method: 'PUT',  path: '/api/settings',            expect: [200] },
  1344 |     ]
  1345 | 
  1346 |     let checked = 0
  1347 |     for (const r of routes) {
  1348 |       const res = await request.fetch(`${BASE_URL}${r.path}`, {
  1349 |         method: r.method,
```