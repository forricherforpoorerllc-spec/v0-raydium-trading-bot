# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/full-capability.test.ts >> ANALYTICS >> FC-28: analytics API → summary + projection matrix + fee rate
- Location: tests/integration/full-capability.test.ts:1182:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

# Test source

```ts
  1088 | 
  1089 | // ══════════════════════════════════════════════════════════════════════════════
  1090 | //  SETTINGS
  1091 | // ══════════════════════════════════════════════════════════════════════════════
  1092 | test.describe('SETTINGS', () => {
  1093 | 
  1094 |   test('FC-25: read settings → data object', async ({ request }) => {
  1095 |     const cookie = uniqueCookie()
  1096 | 
  1097 |     const res = await request.get(`${BASE_URL}/api/settings`, {
  1098 |       headers: withCookie(cookie),
  1099 |     })
  1100 |     expect(res.status()).toBe(200)
  1101 |     const body = await res.json()
  1102 |     expect(body.ok).toBe(true)
  1103 |     expect(typeof body.data).toBe('object')
  1104 | 
  1105 |     console.log(`  ✓ FC-25: settings read → ${Object.keys(body.data).length} keys`)
  1106 |     R.tests.FC25 = { status: 'PASS', keyCount: Object.keys(body.data).length }
  1107 |     flush()
  1108 |   })
  1109 | 
  1110 |   test('FC-26: update settings → only whitelisted keys accepted', async ({ request }) => {
  1111 |     const cookie = uniqueCookie()
  1112 | 
  1113 |     // Valid key (loopInterval is the correct whitelisted key name)
  1114 |     const putRes = await request.put(`${BASE_URL}/api/settings`, {
  1115 |       headers: withCookie(cookie),
  1116 |       data: { loopInterval: '3000' },
  1117 |     })
  1118 |     expect(putRes.status()).toBe(200)
  1119 | 
  1120 |     // Read back
  1121 |     const getRes = await request.get(`${BASE_URL}/api/settings`, {
  1122 |       headers: withCookie(cookie),
  1123 |     })
  1124 |     const body = await getRes.json()
  1125 |     expect(body.data.loopInterval).toBe('3000')
  1126 | 
  1127 |     // Invalid key should be silently ignored (not crash)
  1128 |     const badRes = await request.put(`${BASE_URL}/api/settings`, {
  1129 |       headers: withCookie(cookie),
  1130 |       data: { HACK_THE_PLANET: 'yes', loopInterval: '5000' },
  1131 |       failOnStatusCode: false,
  1132 |     })
  1133 |     expect(badRes.status()).toBe(200)
  1134 | 
  1135 |     // HACK_THE_PLANET should not persist
  1136 |     const readBack = await (await request.get(`${BASE_URL}/api/settings`, {
  1137 |       headers: withCookie(cookie),
  1138 |     })).json()
  1139 |     expect(readBack.data.HACK_THE_PLANET).toBeUndefined()
  1140 |     expect(readBack.data.loopInterval).toBe('5000')
  1141 | 
  1142 |     console.log(`  ✓ FC-26: settings update → whitelisted keys accepted, invalid keys rejected`)
  1143 |     R.tests.FC26 = { status: 'PASS' }
  1144 |     flush()
  1145 |   })
  1146 | 
  1147 |   test('FC-27: fee immutability → BPS/wallet cannot be overridden', async ({ request }) => {
  1148 |     const cookie = uniqueCookie()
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
> 1188 |     expect(res.status()).toBe(200)
       |                          ^ Error: expect(received).toBe(expected) // Object.is equality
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
  1249 |     expect(createRes.status()).toBe(201)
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
```