# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/system-comprehensive.test.ts >> §1 · System health — all critical routes accessible >> every critical route returns 401 without auth cookie
- Location: tests/integration/system-comprehensive.test.ts:84:7

# Error details

```
Error: expect(received).toContain(expected) // indexOf

Expected value: 500
Received array: [401, 400]
```

# Test source

```ts
  1   | /**
  2   |  * tests/integration/system-comprehensive.test.ts
  3   |  *
  4   |  * ═══════════════════════════════════════════════════════════════════════════
  5   |  * COMPREHENSIVE SYSTEM-WIDE INTEGRATION TEST
  6   |  * ═══════════════════════════════════════════════════════════════════════════
  7   |  *
  8   |  * Validates the entire platform end-to-end in a single cohesive test suite:
  9   |  *
  10  |  *   1. System health (all critical API routes reachable)
  11  |  *   2. Token creation — launch DRY RUN (pump.fun + Raydium paths)
  12  |  *   3. Token lookup — DexScreener schema validation
  13  |  *   4. Session create → detail → start → pause → resume → stop → close
  14  |  *   5. Wallet distribution — fee deducted at exactly 1.5% BEFORE distribution
  15  |  *   6. Wallet sweep — schema and auth validation
  16  |  *   7. Sell-all — triggers and returns ok
  17  |  *   8. Trading simulation — bot event pipeline → volume accumulation
  18  |  *   9. Analytics API — fee rate constants, projection matrix math
  19  |  *  10. Freeze/thaw — validation, auth, action enumeration
  20  |  *  11. Security — private keys NEVER in any API response
  21  |  *  12. Ownership isolation — users cannot access each other's sessions
  22  |  *  13. Platform fee immutability — fee wallet cannot be changed via settings
  23  |  *
  24  |  * NOTE: DRY_RUN=true ensures no real on-chain transactions.
  25  |  * All math assertions run against exact constants documented in the codebase.
  26  |  */
  27  | 
  28  | import { test, expect } from '@playwright/test'
  29  | import { BASE_URL, uniqueCookie, withCookie, createTestSession, waitForStatus } from './helpers'
  30  | import { Keypair } from '@solana/web3.js'
  31  | import bs58 from 'bs58'
  32  | 
  33  | // ── Documented constants — test that these never change silently ──────────────
  34  | const PLATFORM_FEE_BPS = 150
  35  | const PLATFORM_FEE_PCT = 1.5
  36  | const PLATFORM_FEE_RATE = 0.015
  37  | const PLATFORM_FEE_WALLET = '3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ'
  38  | const TX_FEE_BUFFER = 10_000
  39  | const LAMPORTS_PER_SOL = 1_000_000_000
  40  | const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
  41  | 
  42  | function makeSessionBody(overrides: Record<string, unknown> = {}) {
  43  |   return {
  44  |     tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  45  |     tokenName: 'SystemTestToken',
  46  |     tokenSymbol: 'STT',
  47  |     strategy: 'INCREASE_MAKERS_VOLUME',
  48  |     walletCount: 4,
  49  |     adminKeyMode: 'generate',
  50  |     solToDistribute: 0.1,
  51  |     poolInfo: {
  52  |       id: 'test-pool-system',
  53  |       baseMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  54  |       quoteMint: 'So11111111111111111111111111111111111111112',
  55  |       poolType: 'AMM',
  56  |     },
  57  |     ...overrides,
  58  |   }
  59  | }
  60  | 
  61  | // ═══════════════════════════════════════════════════════════════════════════
  62  | // §1 — SYSTEM HEALTH
  63  | // ═══════════════════════════════════════════════════════════════════════════
  64  | 
  65  | test.describe('§1 · System health — all critical routes accessible', () => {
  66  |   const CRITICAL_GET_ROUTES = [
  67  |     '/api/sessions',
  68  |     '/api/settings',
  69  |     '/api/analytics',
  70  |   ]
  71  | 
  72  |   for (const route of CRITICAL_GET_ROUTES) {
  73  |     test(`GET ${route} returns 200 with ok:true`, async ({ request }) => {
  74  |       const cookie = uniqueCookie()
  75  |       const res = await request.get(`${BASE_URL}${route}`, {
  76  |         headers: withCookie(cookie),
  77  |       })
  78  |       expect(res.status()).toBe(200)
  79  |       const body = await res.json()
  80  |       expect(body.ok).toBe(true)
  81  |     })
  82  |   }
  83  | 
  84  |   test('every critical route returns 401 without auth cookie', async ({ request }) => {
  85  |     const allRoutes = [
  86  |       { method: 'GET',  path: '/api/sessions' },
  87  |       { method: 'GET',  path: '/api/settings' },
  88  |       { method: 'GET',  path: '/api/analytics' },
  89  |       { method: 'GET',  path: '/api/freeze/holders?mint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
  90  |       { method: 'POST', path: '/api/sessions' },
  91  |       { method: 'POST', path: '/api/launch' },
  92  |     ]
  93  |     for (const route of allRoutes) {
  94  |       const res = await request.fetch(`${BASE_URL}${route.path}`, {
  95  |         method: route.method,
  96  |         headers: { Cookie: '' },
  97  |         failOnStatusCode: false,
  98  |       })
> 99  |       expect([401, 400]).toContain(res.status())
      |                          ^ Error: expect(received).toContain(expected) // indexOf
  100 |     }
  101 |   })
  102 | })
  103 | 
  104 | // ═══════════════════════════════════════════════════════════════════════════
  105 | // §2 — TOKEN CREATION (Launch API) — both modes, dry run
  106 | // ═══════════════════════════════════════════════════════════════════════════
  107 | 
  108 | test.describe('§2 · Token creation — launch API (DRY RUN)', () => {
  109 |   test('pump.fun DRY RUN returns valid mint + admin wallet + no private keys', async ({ request }) => {
  110 |     const cookie = uniqueCookie()
  111 |     const keypair = Keypair.generate()
  112 |     const adminPrivateKey = bs58.encode(keypair.secretKey)
  113 | 
  114 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  115 |       headers: withCookie(cookie),
  116 |       data: {
  117 |         mode: 'pumpfun',
  118 |         name: 'SysTestPump',
  119 |         symbol: 'STP',
  120 |         description: 'System test pump.fun token',
  121 |         imageUri: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/So11111111111111111111111111111111111111112/logo.png',
  122 |         adminPrivateKey,
  123 |         devBuySol: 0.1,
  124 |         snipeCount: 2,
  125 |         dryRun: true,
  126 |       },
  127 |     })
  128 |     expect(res.status()).toBe(200)
  129 |     const body = await res.json()
  130 |     expect(body.ok).toBe(true)
  131 |     expect(body.data.dryRun).toBe(true)
  132 | 
  133 |     // Admin wallet must match provided key
  134 |     expect(body.data.adminWallet).toBe(keypair.publicKey.toBase58())
  135 |     expect(SOLANA_ADDRESS_RE.test(body.data.adminWallet)).toBe(true)
  136 |     expect(SOLANA_ADDRESS_RE.test(body.data.mintAddress)).toBe(true)
  137 | 
  138 |     // SECURITY: private key must not appear anywhere in response
  139 |     const responseStr = JSON.stringify(body)
  140 |     expect(responseStr).not.toContain(adminPrivateKey)
  141 |     expect(responseStr).not.toMatch(/secretKey|private_key|privateKey/i)
  142 |   })
  143 | 
  144 |   test('Raydium DRY RUN — with createPool:true returns poolId', async ({ request }) => {
  145 |     const cookie = uniqueCookie()
  146 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  147 |       headers: withCookie(cookie),
  148 |       data: {
  149 |         mode: 'raydium',
  150 |         name: 'SysTestRay',
  151 |         symbol: 'STR',
  152 |         description: 'System test Raydium token',
  153 |         totalSupply: 1_000_000_000,
  154 |         decimals: 9,
  155 |         initialLiquiditySol: 2.0,
  156 |         liquidityTokenPct: 30,
  157 |         createPool: true,
  158 |         burnLp: false,
  159 |         dryRun: true,
  160 |       },
  161 |     })
  162 |     expect(res.status()).toBe(200)
  163 |     const body = await res.json()
  164 |     expect(body.ok).toBe(true)
  165 |     expect(body.data.dryRun).toBe(true)
  166 |     expect(SOLANA_ADDRESS_RE.test(body.data.mintAddress)).toBe(true)
  167 |     expect(typeof body.data.poolId).toBe('string')
  168 |     expect(body.data.poolId!.length).toBeGreaterThan(0)
  169 |   })
  170 | 
  171 |   test('launch input validation — missing mode returns 400', async ({ request }) => {
  172 |     const cookie = uniqueCookie()
  173 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  174 |       headers: withCookie(cookie),
  175 |       data: { name: 'Test', symbol: 'TST', dryRun: true },
  176 |       failOnStatusCode: false,
  177 |     })
  178 |     expect(res.status()).toBe(400)
  179 |     const body = await res.json()
  180 |     expect(body.ok).toBe(false)
  181 |   })
  182 | 
  183 |   test('launch input validation — missing name returns 400', async ({ request }) => {
  184 |     const cookie = uniqueCookie()
  185 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  186 |       headers: withCookie(cookie),
  187 |       data: { mode: 'pumpfun', symbol: 'TST', dryRun: true },
  188 |       failOnStatusCode: false,
  189 |     })
  190 |     expect(res.status()).toBe(400)
  191 |     expect((await res.json()).ok).toBe(false)
  192 |   })
  193 | 
  194 |   test('launch rejects invalid adminPrivateKey', async ({ request }) => {
  195 |     const cookie = uniqueCookie()
  196 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  197 |       headers: withCookie(cookie),
  198 |       data: {
  199 |         mode: 'pumpfun', name: 'T', symbol: 'T',
```