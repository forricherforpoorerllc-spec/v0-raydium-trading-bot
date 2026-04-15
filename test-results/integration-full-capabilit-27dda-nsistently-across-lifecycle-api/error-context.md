# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/full-capability.test.ts >> ADMIN KEY THREADING >> FC-33: import key flow — same key used consistently across lifecycle
- Location: tests/integration/full-capability.test.ts:1423:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

# Test source

```ts
  1360 |   })
  1361 | })
  1362 | 
  1363 | // ══════════════════════════════════════════════════════════════════════════════
  1364 | //  ADMIN KEY THREADING — Generated key flows across pipeline
  1365 | // ══════════════════════════════════════════════════════════════════════════════
  1366 | test.describe('ADMIN KEY THREADING', () => {
  1367 | 
  1368 |   test('FC-32: generated key flow — launch → use returned key to create session', async ({ request }) => {
  1369 |     const cookie = uniqueCookie()
  1370 | 
  1371 |     // 1. Launch with generated key
  1372 |     const launchRes = await request.post(`${BASE_URL}/api/launch`, {
  1373 |       headers: withCookie(cookie),
  1374 |       data: {
  1375 |         mode: 'raydium',
  1376 |         createPool: false,
  1377 |         name: 'FC32KeyThread',
  1378 |         symbol: 'KT32',
  1379 |         description: 'Key threading test',
  1380 |         totalSupply: 1_000_000_000,
  1381 |         decimals: 9,
  1382 |         dryRun: true,
  1383 |       },
  1384 |     })
  1385 |     expect(launchRes.status()).toBe(200)
  1386 |     const launchBody = await launchRes.json()
  1387 |     const generatedKey = launchBody.data.generatedPrivateKey
  1388 |     const mintAddress = launchBody.data.mintAddress
  1389 |     const adminWallet = launchBody.data.adminWallet
  1390 | 
  1391 |     expect(generatedKey).toBeTruthy()
  1392 |     expect(mintAddress).toBeTruthy()
  1393 | 
  1394 |     // 2. Use the generated key to create a trading session (simulating the pipeline)
  1395 |     const sessionRes = await request.post(`${BASE_URL}/api/sessions`, {
  1396 |       headers: withCookie(cookie),
  1397 |       data: {
  1398 |         tokenAddress: mintAddress,
  1399 |         tokenName: 'FC32KeyThread',
  1400 |         tokenSymbol: 'KT32',
  1401 |         walletCount: 5,
  1402 |         strategy: 'INCREASE_MAKERS_VOLUME',
  1403 |         solToDistribute: 0.5,
  1404 |         adminKeyMode: 'import',
  1405 |         adminPrivateKey: generatedKey, // The key from the launch response
  1406 |         poolInfo: {
  1407 |           poolId: '', poolType: 'AMM',
  1408 |           baseMint: mintAddress, quoteMint: 'So11111111111111111111111111111111111111112',
  1409 |         },
  1410 |       },
  1411 |     })
  1412 |     expect(sessionRes.status()).toBe(201)
  1413 |     const sessionBody = await sessionRes.json()
  1414 | 
  1415 |     // Session admin wallet must match the generated key's wallet
  1416 |     expect(sessionBody.data.adminWallet).toBe(adminWallet)
  1417 | 
  1418 |     console.log(`  ✓ FC-32: generated key threaded → launch wallet matches session wallet (${adminWallet})`)
  1419 |     R.tests.FC32 = { status: 'PASS', adminWallet }
  1420 |     flush()
  1421 |   })
  1422 | 
  1423 |   test('FC-33: import key flow — same key used consistently across lifecycle', async ({ request }) => {
  1424 |     const cookie = uniqueCookie()
  1425 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  1426 |     const expectedWallet = Keypair.fromSecretKey(bs58.decode(adminKey)).publicKey.toBase58()
  1427 | 
  1428 |     // 1. Launch with imported key
  1429 |     const launchRes = await request.post(`${BASE_URL}/api/launch`, {
  1430 |       headers: withCookie(cookie),
  1431 |       data: {
  1432 |         mode: 'pumpfun',
  1433 |         name: 'FC33ImportThread',
  1434 |         symbol: 'IT33',
  1435 |         description: 'Import key consistency test',
  1436 |         adminPrivateKey: adminKey,
  1437 |         devBuySol: 0.5,
  1438 |         dryRun: true,
  1439 |         startTrading: true,
  1440 |         tradingStrategy: 'INCREASE_MAKERS_VOLUME',
  1441 |         tradingWalletCount: 5,
  1442 |         tradingSolToDistribute: 0.5,
  1443 |       },
  1444 |     })
  1445 |     expect(launchRes.status()).toBe(200)
  1446 |     const launchBody = await launchRes.json()
  1447 | 
  1448 |     // Admin wallet from launch must match imported key
  1449 |     expect(launchBody.data.adminWallet).toBe(expectedWallet)
  1450 |     // No generated key since we imported
  1451 |     expect(launchBody.data.generatedPrivateKey).toBeUndefined()
  1452 | 
  1453 |     // 2. The auto-created trading session should use the same admin wallet
  1454 |     const sessionId = launchBody.data.tradingSession?.sessionId
  1455 |     expect(sessionId).toBeTruthy()
  1456 | 
  1457 |     const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  1458 |       headers: withCookie(cookie),
  1459 |     })
> 1460 |     expect(detailRes.status()).toBe(200)
       |                                ^ Error: expect(received).toBe(expected) // Object.is equality
  1461 |     const detail = await detailRes.json()
  1462 |     expect(detail.data.adminWallet).toBe(expectedWallet)
  1463 | 
  1464 |     console.log(`  ✓ FC-33: imported key consistent → launch + session both use ${expectedWallet}`)
  1465 |     R.tests.FC33 = { status: 'PASS', wallet: expectedWallet }
  1466 |     flush()
  1467 |   })
  1468 | })
  1469 | 
  1470 | // ══════════════════════════════════════════════════════════════════════════════
  1471 | //  FINAL — Write results report
  1472 | // ══════════════════════════════════════════════════════════════════════════════
  1473 | test('FINAL — write full capability results to disk', async () => {
  1474 |   flush()
  1475 | 
  1476 |   const testCount = Object.keys(R.tests).length
  1477 |   const passed = Object.values(R.tests).filter((t: any) => t.status === 'PASS').length
  1478 | 
  1479 |   console.log(`\n${'═'.repeat(80)}`)
  1480 |   console.log('  FULL CAPABILITY TEST RESULTS')
  1481 |   console.log(`${'═'.repeat(80)}`)
  1482 |   console.log(`  Tests run: ${testCount} | Passed: ${passed} | Failed: ${testCount - passed}`)
  1483 |   console.log(`${'─'.repeat(80)}`)
  1484 | 
  1485 |   for (const [name, data] of Object.entries(R.tests)) {
  1486 |     const d = data as any
  1487 |     console.log(`  ${d.status === 'PASS' ? '✓' : '✗'} ${name}`)
  1488 |   }
  1489 | 
  1490 |   console.log(`\n  Results: ${RESULTS_FILE}`)
  1491 |   console.log(`${'═'.repeat(80)}\n`)
  1492 | 
  1493 |   expect(fs.existsSync(RESULTS_FILE)).toBe(true)
  1494 |   expect(passed).toBe(testCount)
  1495 | })
  1496 | 
```