# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/real-system.test.ts >> PIPELINE 12 — Freeze/thaw: validation gate for all 5 actions >> invalid inputs rejected at validation gate — exact error messages
- Location: tests/integration/real-system.test.ts:1105:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 400
Received: 500
```

# Test source

```ts
  1040 |       failOnStatusCode: false,
  1041 |     })
  1042 | 
  1043 |     // Settings GET must not show fee fields
  1044 |     const settingsRes = await request.get(`${BASE_URL}/api/settings`, { headers: withCookie(cookie) })
  1045 |     expect(settingsRes.status()).toBe(200); assertions++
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
> 1140 |     expect(noMint.status()).toBe(400); assertions++
       |                             ^ Error: expect(received).toBe(expected) // Object.is equality
  1141 | 
  1142 |     // GET holders: invalid mint
  1143 |     const badHolderMint = await request.get(`${BASE_URL}/api/freeze/holders?mint=BAD!!!`, {
  1144 |       headers: withCookie(cookie), failOnStatusCode: false,
  1145 |     })
  1146 |     expect(badHolderMint.status()).toBe(400); assertions++
  1147 | 
  1148 |     recordResult('P12_freeze_validation', 'PASS', `all bad inputs rejected`, Date.now() - t0, assertions)
  1149 |     flushResults()
  1150 |   })
  1151 | })
  1152 | 
  1153 | // ══════════════════════════════════════════════════════════════════════════════
  1154 | // FINAL: write results file
  1155 | // ══════════════════════════════════════════════════════════════════════════════
  1156 | test('write system test results to disk', async () => {
  1157 |   flushResults()
  1158 | 
  1159 |   // Print summary to console
  1160 |   const p = results.summary
  1161 |   console.log(`\n${'═'.repeat(80)}`)
  1162 |   console.log('  SYSTEM TEST RESULTS')
  1163 |   console.log(`${'═'.repeat(80)}`)
  1164 |   console.log(`  Pipelines: ${p.passed}/${p.total} passed`)
  1165 |   console.log(`  Fee accumulated:  ${p.totalFeeSolAccumulated.toFixed(6)} SOL`)
  1166 |   console.log(`  Volume simulated: ${p.totalVolumeSimulated.toFixed(6)} SOL`)
  1167 |   console.log(`  Laps simulated:   ${p.totalLapsSimulated}`)
  1168 |   if (results.feeSimulation) {
  1169 |     console.log(`\n  PER-LAP FEE BREAKDOWN:`)
  1170 |     for (const l of results.feeSimulation.laps) {
  1171 |       console.log(
  1172 |         `  Lap ${l.lap}: fee=${l.feeSol.toFixed(6)} SOL | buys=${l.buys} sells=${l.sells}` +
  1173 |         ` buyVol=${l.buyVolumeSol.toFixed(4)} sellVol=${l.sellVolumeSol.toFixed(4)}`
  1174 |       )
  1175 |     }
  1176 |     console.log(`  TOTAL FEE: ${results.feeSimulation.totalFeeSol.toFixed(6)} SOL`)
  1177 |   }
  1178 |   console.log(`\n  Results written to: ${RESULTS_FILE}`)
  1179 |   console.log(`${'═'.repeat(80)}\n`)
  1180 | 
  1181 |   expect(fs.existsSync(RESULTS_FILE)).toBe(true)
  1182 | })
  1183 | 
```