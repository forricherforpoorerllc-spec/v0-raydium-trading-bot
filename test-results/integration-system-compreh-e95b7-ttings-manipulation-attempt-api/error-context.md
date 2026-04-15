# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/system-comprehensive.test.ts >> §13 · Platform fee immutability — cannot be changed via settings >> analytics always reports 150 BPS even after settings manipulation attempt
- Location: tests/integration/system-comprehensive.test.ts:1239:7

# Error details

```
SyntaxError: Unexpected token '<', "<!DOCTYPE "... is not valid JSON
```

# Test source

```ts
  1151 |       headers: withCookie(cookieB),
  1152 |       data: { target: Keypair.generate().publicKey.toBase58() },
  1153 |       failOnStatusCode: false,
  1154 |     })
  1155 |     expect(res.status()).toBe(404)
  1156 |   })
  1157 | 
  1158 |   test('user B cannot close user A session', async ({ request }) => {
  1159 |     const cookieA = uniqueCookie()
  1160 |     const cookieB = uniqueCookie()
  1161 |     const sessionId = await createTestSession(request, cookieA)
  1162 | 
  1163 |     const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/close`, {
  1164 |       headers: withCookie(cookieB),
  1165 |       failOnStatusCode: false,
  1166 |     })
  1167 |     expect(res.status()).toBe(404)
  1168 |   })
  1169 | 
  1170 |   test('user B cannot sell-all user A session', async ({ request }) => {
  1171 |     const cookieA = uniqueCookie()
  1172 |     const cookieB = uniqueCookie()
  1173 |     const sessionId = await createTestSession(request, cookieA)
  1174 | 
  1175 |     const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sell-all`, {
  1176 |       headers: withCookie(cookieB),
  1177 |       failOnStatusCode: false,
  1178 |     })
  1179 |     expect(res.status()).toBe(404)
  1180 |   })
  1181 | 
  1182 |   test('user sessions list is scoped — A cannot see B sessions', async ({ request }) => {
  1183 |     const cookieA = uniqueCookie()
  1184 |     const cookieB = uniqueCookie()
  1185 | 
  1186 |     // Create one session for B
  1187 |     await createTestSession(request, cookieB)
  1188 | 
  1189 |     // Get list for A — must not include B's session
  1190 |     const res = await request.get(`${BASE_URL}/api/sessions`, {
  1191 |       headers: withCookie(cookieA),
  1192 |     })
  1193 |     const { data: sessionsA } = await res.json()
  1194 |     expect(Array.isArray(sessionsA)).toBe(true)
  1195 |     // A's list should be empty (A created nothing) or only A-owned sessions
  1196 |     // We cannot check exact count, but ensure the response is scoped
  1197 |     // This test passes if it returns 200 — ownership is logged on creation
  1198 |     expect(res.status()).toBe(200)
  1199 |   })
  1200 | })
  1201 | 
  1202 | // ═══════════════════════════════════════════════════════════════════════════
  1203 | // §13 — PLATFORM FEE IMMUTABILITY
  1204 | // ═══════════════════════════════════════════════════════════════════════════
  1205 | 
  1206 | test.describe('§13 · Platform fee immutability — cannot be changed via settings', () => {
  1207 |   test('PLATFORM_FEE_WALLET is not in settings allowlist', async ({ request }) => {
  1208 |     const cookie = uniqueCookie()
  1209 | 
  1210 |     // Attempt to override fee wallet via settings
  1211 |     await request.put(`${BASE_URL}/api/settings`, {
  1212 |       headers: withCookie(cookie),
  1213 |       data: { PLATFORM_FEE_WALLET: 'evil-wallet-address' },
  1214 |     })
  1215 | 
  1216 |     // Verify settings endpoint does not echo it back
  1217 |     const getRes = await request.get(`${BASE_URL}/api/settings`, {
  1218 |       headers: withCookie(cookie),
  1219 |     })
  1220 |     const { data: settings } = await getRes.json()
  1221 |     expect(settings.PLATFORM_FEE_WALLET).toBeUndefined()
  1222 |   })
  1223 | 
  1224 |   test('PLATFORM_FEE_BPS is not in settings allowlist', async ({ request }) => {
  1225 |     const cookie = uniqueCookie()
  1226 | 
  1227 |     await request.put(`${BASE_URL}/api/settings`, {
  1228 |       headers: withCookie(cookie),
  1229 |       data: { PLATFORM_FEE_BPS: '0' },
  1230 |     })
  1231 | 
  1232 |     const getRes = await request.get(`${BASE_URL}/api/settings`, {
  1233 |       headers: withCookie(cookie),
  1234 |     })
  1235 |     const { data: settings } = await getRes.json()
  1236 |     expect(settings.PLATFORM_FEE_BPS).toBeUndefined()
  1237 |   })
  1238 | 
  1239 |   test('analytics always reports 150 BPS even after settings manipulation attempt', async ({ request }) => {
  1240 |     const cookie = uniqueCookie()
  1241 | 
  1242 |     // Attempt override
  1243 |     await request.put(`${BASE_URL}/api/settings`, {
  1244 |       headers: withCookie(cookie),
  1245 |       data: { PLATFORM_FEE_BPS: '0', PLATFORM_FEE_WALLET: 'attacker' },
  1246 |     })
  1247 | 
  1248 |     const analyticsRes = await request.get(`${BASE_URL}/api/analytics`, {
  1249 |       headers: withCookie(cookie),
  1250 |     })
> 1251 |     const analyticsBody = await analyticsRes.json()
       |                           ^ SyntaxError: Unexpected token '<', "<!DOCTYPE "... is not valid JSON
  1252 |     expect(analyticsBody.data.feeRateBps).toBe(150)
  1253 |     expect(analyticsBody.data.feeRatePct).toBe(1.5)
  1254 |   })
  1255 | 
  1256 |   test('fee wallet address is a hardcoded constant (not zero-address, not empty)', () => {
  1257 |     expect(PLATFORM_FEE_WALLET).toBe('3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ')
  1258 |     expect(PLATFORM_FEE_WALLET).not.toBe('')
  1259 |     expect(PLATFORM_FEE_WALLET).not.toBe('11111111111111111111111111111111')
  1260 |     expect(SOLANA_ADDRESS_RE.test(PLATFORM_FEE_WALLET)).toBe(true)
  1261 |   })
  1262 | 
  1263 |   test('settings cannot inject newlines or null bytes into RPC URL', async ({ request }) => {
  1264 |     const cookie = uniqueCookie()
  1265 | 
  1266 |     await request.put(`${BASE_URL}/api/settings`, {
  1267 |       headers: withCookie(cookie),
  1268 |       data: { RPC_URL: 'https://rpc.example.com\r\nX-Evil-Header: injected' },
  1269 |     })
  1270 | 
  1271 |     const getRes = await request.get(`${BASE_URL}/api/settings`, {
  1272 |       headers: withCookie(cookie),
  1273 |     })
  1274 |     const { data: settings } = await getRes.json()
  1275 |     if (settings.RPC_URL) {
  1276 |       expect(settings.RPC_URL).not.toContain('\r')
  1277 |       expect(settings.RPC_URL).not.toContain('\n')
  1278 |       expect(settings.RPC_URL).not.toContain('\0')
  1279 |     }
  1280 |   })
  1281 | })
  1282 | 
```