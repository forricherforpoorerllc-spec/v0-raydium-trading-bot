# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/preflight.test.ts >> Wallet Preflight — POST /api/wallet/preflight >> requiredSol correctly evaluated against balance
- Location: tests/integration/preflight.test.ts:92:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: false
Received: true
```

# Test source

```ts
  5   |  * balance checks, auth requirement, and error handling.
  6   |  */
  7   | 
  8   | import { test, expect } from '@playwright/test'
  9   | import { BASE_URL, uniqueCookie, withCookie } from './helpers'
  10  | import { Keypair } from '@solana/web3.js'
  11  | import bs58 from 'bs58'
  12  | 
  13  | test.describe('Wallet Preflight — POST /api/wallet/preflight', () => {
  14  |   test('returns 401 without cookie', async ({ request }) => {
  15  |     const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
  16  |       data: { privateKey: 'somekey' },
  17  |       failOnStatusCode: false,
  18  |     })
  19  |     expect(res.status()).toBe(401)
  20  |   })
  21  | 
  22  |   test('returns 400 when privateKey is missing', async ({ request }) => {
  23  |     const cookie = uniqueCookie()
  24  |     const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
  25  |       headers: withCookie(cookie),
  26  |       data: { requiredSol: 1 },
  27  |       failOnStatusCode: false,
  28  |     })
  29  |     expect(res.status()).toBe(400)
  30  |     const body = await res.json()
  31  |     expect(body.ok).toBe(false)
  32  |     expect(body.error).toMatch(/privateKey/i)
  33  |   })
  34  | 
  35  |   test('returns 400 for invalid base58 private key', async ({ request }) => {
  36  |     const cookie = uniqueCookie()
  37  |     const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
  38  |       headers: withCookie(cookie),
  39  |       data: { privateKey: 'not-a-valid-key!!' },
  40  |       failOnStatusCode: false,
  41  |     })
  42  |     expect(res.status()).toBe(400)
  43  |     const body = await res.json()
  44  |     expect(body.ok).toBe(false)
  45  |     expect(body.error).toMatch(/invalid|private key/i)
  46  |   })
  47  | 
  48  |   test('returns 400 for base58 that is wrong length (not 64 bytes)', async ({ request }) => {
  49  |     const cookie = uniqueCookie()
  50  |     // A valid bs58 string but only 32 bytes (public key only)
  51  |     const keypair = Keypair.generate()
  52  |     const pubkeyOnly = bs58.encode(keypair.publicKey.toBytes()) // 32 bytes
  53  | 
  54  |     const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
  55  |       headers: withCookie(cookie),
  56  |       data: { privateKey: pubkeyOnly },
  57  |       failOnStatusCode: false,
  58  |     })
  59  |     // Server will fail to construct Keypair from 32 bytes — should be 400 or 500
  60  |     expect([400, 500]).toContain(res.status())
  61  |     const body = await res.json()
  62  |     expect(body.ok).toBe(false)
  63  |   })
  64  | 
  65  |   test('valid private key returns correct public address and balance (or RPC error)', async ({ request }) => {
  66  |     const cookie = uniqueCookie()
  67  |     const keypair = Keypair.generate()
  68  |     const privateKey = bs58.encode(keypair.secretKey)
  69  |     const expectedAddress = keypair.publicKey.toBase58()
  70  | 
  71  |     const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
  72  |       headers: withCookie(cookie),
  73  |       data: { privateKey, requiredSol: 0 },
  74  |       failOnStatusCode: false,
  75  |     })
  76  | 
  77  |     if (res.status() === 200) {
  78  |       const body = await res.json()
  79  |       expect(body.ok).toBe(true)
  80  |       expect(body.data.address).toBe(expectedAddress)
  81  |       expect(typeof body.data.balanceSol).toBe('number')
  82  |       expect(typeof body.data.sufficient).toBe('boolean')
  83  |       expect(typeof body.data.requiredSol).toBe('number')
  84  |     } else if (res.status() === 500) {
  85  |       // RPC not configured in test env
  86  |       const body = await res.json()
  87  |       expect(body.ok).toBe(false)
  88  |       expect(typeof body.error).toBe('string')
  89  |     }
  90  |   })
  91  | 
  92  |   test('requiredSol correctly evaluated against balance', async ({ request }) => {
  93  |     const cookie = uniqueCookie()
  94  |     const keypair = Keypair.generate()
  95  | 
  96  |     const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
  97  |       headers: withCookie(cookie),
  98  |       data: { privateKey: bs58.encode(keypair.secretKey), requiredSol: 1000 },
  99  |       failOnStatusCode: false,
  100 |     })
  101 | 
  102 |     if (res.status() === 200) {
  103 |       const body = await res.json()
  104 |       // Freshly generated wallet has 0 SOL, so 1000 SOL requirement => insufficient
> 105 |       expect(body.data.sufficient).toBe(false)
      |                                    ^ Error: expect(received).toBe(expected) // Object.is equality
  106 |     } else {
  107 |       expect([500, 503]).toContain(res.status())
  108 |     }
  109 |   })
  110 | 
  111 |   test('trimmed private key works (whitespace stripped)', async ({ request }) => {
  112 |     const cookie = uniqueCookie()
  113 |     const keypair = Keypair.generate()
  114 |     const privateKey = '  ' + bs58.encode(keypair.secretKey) + '  '
  115 | 
  116 |     const res = await request.post(`${BASE_URL}/api/wallet/preflight`, {
  117 |       headers: withCookie(cookie),
  118 |       data: { privateKey },
  119 |       failOnStatusCode: false,
  120 |     })
  121 | 
  122 |     // Either 200 (RPC available) or 500 (RPC not configured)
  123 |     // But should NOT be 400 (which would mean whitespace wasn't trimmed)
  124 |     expect(res.status()).not.toBe(400)
  125 |   })
  126 | })
  127 | 
```