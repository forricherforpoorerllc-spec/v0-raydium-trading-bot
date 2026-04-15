# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/full-capability.test.ts >> SETTINGS >> FC-26: update settings → only whitelisted keys accepted
- Location: tests/integration/full-capability.test.ts:1110:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

# Test source

```ts
  1018 | 
  1019 |   test('FC-23: sweep → validation + auth', async ({ request }) => {
  1020 |     const cookie = uniqueCookie()
  1021 |     const sessionId = await createTestSession(request, cookie, {
  1022 |       tokenName: 'FC23Sweep',
  1023 |     })
  1024 | 
  1025 |     // No auth → 401
  1026 |     const noAuth = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sweep`, {
  1027 |       data: { target: USDC },
  1028 |       failOnStatusCode: false,
  1029 |     })
  1030 |     expect(noAuth.status()).toBe(401)
  1031 | 
  1032 |     // Bad target → 400
  1033 |     const bad = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sweep`, {
  1034 |       headers: withCookie(cookie),
  1035 |       data: { target: '!!!NOT_VALID!!!' },
  1036 |       failOnStatusCode: false,
  1037 |     })
  1038 |     expect(bad.status()).toBe(400)
  1039 | 
  1040 |     // Valid target (unfunded wallets → RPC fail is OK)
  1041 |     const valid = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sweep`, {
  1042 |       headers: withCookie(cookie),
  1043 |       data: { target: Keypair.generate().publicKey.toBase58() },
  1044 |       failOnStatusCode: false,
  1045 |     })
  1046 |     expect([200, 500, 503]).toContain(valid.status())
  1047 | 
  1048 |     console.log(`  ✓ FC-23: sweep → auth enforced, bad target rejected, valid target accepted`)
  1049 |     R.tests.FC23 = { status: 'PASS' }
  1050 |     flush()
  1051 |   })
  1052 | 
  1053 |   test('FC-24: close session → burns tokens, closes accounts, deletes file', async ({ request }) => {
  1054 |     const cookie = uniqueCookie()
  1055 |     const sessionId = await createTestSession(request, cookie, {
  1056 |       tokenName: 'FC24Close',
  1057 |       walletCount: 2,
  1058 |     })
  1059 | 
  1060 |     // Close session
  1061 |     const closeRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/close`, {
  1062 |       headers: withCookie(cookie),
  1063 |       failOnStatusCode: false,
  1064 |     })
  1065 |     expect(closeRes.status()).toBe(200)
  1066 |     const closeBody = await closeRes.json()
  1067 |     expect(closeBody.ok).toBe(true)
  1068 | 
  1069 |     const d = closeBody.data
  1070 |     // DRY_RUN close returns zeroed values
  1071 |     expect(d.tokensBurned).toBeDefined()
  1072 |     expect(d.accountsClosed).toBeDefined()
  1073 |     expect(d.solRecovered).toBeDefined()
  1074 |     expect(d.txCount).toBeDefined()
  1075 | 
  1076 |     // Session file should be deleted
  1077 |     const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  1078 |       headers: withCookie(cookie),
  1079 |       failOnStatusCode: false,
  1080 |     })
  1081 |     expect(detailRes.status()).toBe(404)
  1082 | 
  1083 |     console.log(`  ✓ FC-24: close → burned=${d.tokensBurned}, closed=${d.accountsClosed}, recovered=${d.solRecovered} SOL, session deleted`)
  1084 |     R.tests.FC24 = { status: 'PASS', ...d }
  1085 |     flush()
  1086 |   })
  1087 | })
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
> 1118 |     expect(putRes.status()).toBe(200)
       |                             ^ Error: expect(received).toBe(expected) // Object.is equality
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
```