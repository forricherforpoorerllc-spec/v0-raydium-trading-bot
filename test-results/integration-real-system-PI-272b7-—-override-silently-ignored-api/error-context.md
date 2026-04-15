# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/real-system.test.ts >> PIPELINE 11 — Platform fee immutability: cannot be changed via settings >> PLATFORM_FEE_BPS not in settings allowlist — override silently ignored
- Location: tests/integration/real-system.test.ts:1031:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

# Test source

```ts
  945  |     const sessionId = await createTestSession(request, cookie)
  946  | 
  947  |     const endpoints: Array<{ method: 'GET' | 'POST' | 'PUT'; path: string; data?: any }> = [
  948  |       { method: 'GET',  path: `/api/sessions` },
  949  |       { method: 'GET',  path: `/api/sessions/${sessionId}` },
  950  |       { method: 'GET',  path: `/api/analytics` },
  951  |       { method: 'GET',  path: `/api/settings` },
  952  |       { method: 'POST', path: `/api/sessions/${sessionId}/start`, data: {} },
  953  |       { method: 'POST', path: `/api/sessions/${sessionId}/stop`,  data: {} },
  954  |       { method: 'POST', path: `/api/sessions/${sessionId}/wallets`, data: { action: 'distribute' } },
  955  |     ]
  956  | 
  957  |     for (const ep of endpoints) {
  958  |       let res: any
  959  |       if (ep.method === 'GET') {
  960  |         res = await request.get(`${BASE_URL}${ep.path}`, {
  961  |           headers: withCookie(cookie), failOnStatusCode: false,
  962  |         })
  963  |       } else {
  964  |         res = await request.post(`${BASE_URL}${ep.path}`, {
  965  |           headers: withCookie(cookie), data: ep.data || {}, failOnStatusCode: false,
  966  |         })
  967  |       }
  968  |       const body = await res.text()
  969  |       expect(body).not.toMatch(/privateKey|private_key|secretKey/i)
  970  |       assertions++
  971  |     }
  972  |     recordResult('P9_security', 'PASS', `${endpoints.length} endpoints checked`, Date.now() - t0, assertions)
  973  |     flushResults()
  974  |   })
  975  | })
  976  | 
  977  | // ══════════════════════════════════════════════════════════════════════════════
  978  | // PIPELINE 10 — OWNERSHIP ISOLATION
  979  | // ══════════════════════════════════════════════════════════════════════════════
  980  | test.describe('PIPELINE 10 — Ownership isolation: User B cannot touch User A sessions', () => {
  981  |   test('all session routes blocked for wrong user', async ({ request }) => {
  982  |     const t0 = Date.now()
  983  |     let assertions = 0
  984  |     const cookieA = uniqueCookie()
  985  |     const cookieB = uniqueCookie()
  986  |     const sessionId = await createTestSession(request, cookieA)
  987  | 
  988  |     const blockedOps: Array<{ method: 'GET' | 'POST'; path: string; data?: any }> = [
  989  |       { method: 'GET',  path: `/api/sessions/${sessionId}` },
  990  |       { method: 'POST', path: `/api/sessions/${sessionId}/start`, data: {} },
  991  |       { method: 'POST', path: `/api/sessions/${sessionId}/stop`,  data: {} },
  992  |       { method: 'POST', path: `/api/sessions/${sessionId}/sweep`, data: { target: Keypair.generate().publicKey.toBase58() } },
  993  |       { method: 'POST', path: `/api/sessions/${sessionId}/sell-all`, data: {} },
  994  |       { method: 'POST', path: `/api/sessions/${sessionId}/close`, data: {} },
  995  |     ]
  996  | 
  997  |     for (const op of blockedOps) {
  998  |       let res: any
  999  |       if (op.method === 'GET') {
  1000 |         res = await request.get(`${BASE_URL}${op.path}`, {
  1001 |           headers: withCookie(cookieB), failOnStatusCode: false,
  1002 |         })
  1003 |       } else {
  1004 |         res = await request.post(`${BASE_URL}${op.path}`, {
  1005 |           headers: withCookie(cookieB), data: op.data || {}, failOnStatusCode: false,
  1006 |         })
  1007 |       }
  1008 |       expect([403, 404]).toContain(res.status())
  1009 |       assertions++
  1010 |     }
  1011 | 
  1012 |     // User B's own session list must not contain user A's session
  1013 |     const listB = await request.get(`${BASE_URL}/api/sessions`, {
  1014 |       headers: withCookie(cookieB), failOnStatusCode: false,
  1015 |     })
  1016 |     if (listB.status() === 200) {
  1017 |       const { data } = await listB.json()
  1018 |       const ids = (data || []).map((s: any) => s.id)
  1019 |       expect(ids).not.toContain(sessionId); assertions++
  1020 |     }
  1021 | 
  1022 |     recordResult('P10_ownership', 'PASS', `${blockedOps.length} routes blocked for wrong user`, Date.now() - t0, assertions)
  1023 |     flushResults()
  1024 |   })
  1025 | })
  1026 | 
  1027 | // ══════════════════════════════════════════════════════════════════════════════
  1028 | // PIPELINE 11 — FEE IMMUTABILITY
  1029 | // ══════════════════════════════════════════════════════════════════════════════
  1030 | test.describe('PIPELINE 11 — Platform fee immutability: cannot be changed via settings', () => {
  1031 |   test('PLATFORM_FEE_BPS not in settings allowlist — override silently ignored', async ({ request }) => {
  1032 |     const t0 = Date.now()
  1033 |     let assertions = 0
  1034 |     const cookie = uniqueCookie()
  1035 | 
  1036 |     // Attempt to override fee via settings
  1037 |     await request.put(`${BASE_URL}/api/settings`, {
  1038 |       headers: withCookie(cookie),
  1039 |       data: { PLATFORM_FEE_BPS: '0', PLATFORM_FEE_WALLET: 'attacker_wallet_11111111111111111111111111111' },
  1040 |       failOnStatusCode: false,
  1041 |     })
  1042 | 
  1043 |     // Settings GET must not show fee fields
  1044 |     const settingsRes = await request.get(`${BASE_URL}/api/settings`, { headers: withCookie(cookie) })
> 1045 |     expect(settingsRes.status()).toBe(200); assertions++
       |                                  ^ Error: expect(received).toBe(expected) // Object.is equality
  1046 |     const { data: settings } = await settingsRes.json()
  1047 |     expect(settings.PLATFORM_FEE_BPS).toBeUndefined(); assertions++
  1048 |     expect(settings.PLATFORM_FEE_WALLET).toBeUndefined(); assertions++
  1049 | 
  1050 |     // Analytics must still return 150 BPS — hardcoded
  1051 |     const analyticsRes = await request.get(`${BASE_URL}/api/analytics`, { headers: withCookie(cookie) })
  1052 |     const { data: aData } = await analyticsRes.json()
  1053 |     expect(aData.feeRateBps).toBe(150); assertions++
  1054 |     expect(aData.feeRatePct).toBe(1.5); assertions++
  1055 | 
  1056 |     // Hardcoded wallet constant is correct
  1057 |     expect(PLATFORM_FEE_WALLET).toBe('3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ'); assertions++
  1058 |     expect(SOLANA_ADDR_RE.test(PLATFORM_FEE_WALLET)).toBe(true); assertions++
  1059 | 
  1060 |     recordResult('P11_fee_immutability', 'PASS', 'fee BPS and wallet cannot be overridden', Date.now() - t0, assertions)
  1061 |     flushResults()
  1062 |   })
  1063 | })
  1064 | 
  1065 | // ══════════════════════════════════════════════════════════════════════════════
  1066 | // PIPELINE 12 — FREEZE / THAW
  1067 | // ══════════════════════════════════════════════════════════════════════════════
  1068 | test.describe('PIPELINE 12 — Freeze/thaw: validation gate for all 5 actions', () => {
  1069 |   const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
  1070 | 
  1071 |   test('all 5 valid actions pass validation (fail only at RPC/authority, not 400)', async ({ request }) => {
  1072 |     const t0 = Date.now()
  1073 |     let assertions = 0
  1074 |     const cookie = uniqueCookie()
  1075 |     const keypair = Keypair.generate()
  1076 |     const dummyAccount = Keypair.generate().publicKey.toBase58()
  1077 |     const validActions = ['freeze', 'thaw', 'freeze_all', 'thaw_all', 'freeze_whales']
  1078 | 
  1079 |     for (const action of validActions) {
  1080 |       let res: any
  1081 |       try {
  1082 |         res = await request.post(`${BASE_URL}/api/freeze/action`, {
  1083 |           headers: withCookie(cookie),
  1084 |           data: {
  1085 |             action,
  1086 |             mint: USDC,
  1087 |             adminPrivateKey: bs58.encode(keypair.secretKey),
  1088 |             ...(action === 'freeze' || action === 'thaw' ? { tokenAccount: dummyAccount } : {}),
  1089 |           },
  1090 |           failOnStatusCode: false,
  1091 |           timeout: 12_000,
  1092 |         })
  1093 |       } catch {
  1094 |         continue  // RPC timeout without mainnet — acceptable
  1095 |       }
  1096 |       // 400 = validation rejected bad input — MUST NOT happen with valid inputs
  1097 |       expect(res.status()).not.toBe(400); assertions++
  1098 |       // 403/404/500/503 = authority/RPC failure — acceptable
  1099 |     }
  1100 | 
  1101 |     recordResult('P12_freeze_valid_actions', 'PASS', `${validActions.length} valid actions cleared validation`, Date.now() - t0, assertions)
  1102 |     flushResults()
  1103 |   })
  1104 | 
  1105 |   test('invalid inputs rejected at validation gate — exact error messages', async ({ request }) => {
  1106 |     const t0 = Date.now()
  1107 |     let assertions = 0
  1108 |     const cookie = uniqueCookie()
  1109 |     const keypair = Keypair.generate()
  1110 | 
  1111 |     // Invalid action name
  1112 |     const badAction = await request.post(`${BASE_URL}/api/freeze/action`, {
  1113 |       headers: withCookie(cookie),
  1114 |       data: { action: 'DRAIN_ALL', mint: USDC, adminPrivateKey: bs58.encode(keypair.secretKey) },
  1115 |       failOnStatusCode: false,
  1116 |     })
  1117 |     expect(badAction.status()).toBe(400); assertions++
  1118 |     expect((await badAction.json()).error).toMatch(/invalid.*action/i); assertions++
  1119 | 
  1120 |     // Invalid mint
  1121 |     const badMint = await request.post(`${BASE_URL}/api/freeze/action`, {
  1122 |       headers: withCookie(cookie),
  1123 |       data: { action: 'freeze_all', mint: 'NOT_A_MINT!!', adminPrivateKey: bs58.encode(keypair.secretKey) },
  1124 |       failOnStatusCode: false,
  1125 |     })
  1126 |     expect(badMint.status()).toBe(400); assertions++
  1127 | 
  1128 |     // Missing required fields
  1129 |     const missingFields = await request.post(`${BASE_URL}/api/freeze/action`, {
  1130 |       headers: withCookie(cookie),
  1131 |       data: { action: 'freeze' },  // mint + adminPrivateKey missing
  1132 |       failOnStatusCode: false,
  1133 |     })
  1134 |     expect(missingFields.status()).toBe(400); assertions++
  1135 | 
  1136 |     // GET holders: missing mint
  1137 |     const noMint = await request.get(`${BASE_URL}/api/freeze/holders`, {
  1138 |       headers: withCookie(cookie), failOnStatusCode: false,
  1139 |     })
  1140 |     expect(noMint.status()).toBe(400); assertions++
  1141 | 
  1142 |     // GET holders: invalid mint
  1143 |     const badHolderMint = await request.get(`${BASE_URL}/api/freeze/holders?mint=BAD!!!`, {
  1144 |       headers: withCookie(cookie), failOnStatusCode: false,
  1145 |     })
```