# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/system-comprehensive.test.ts >> §4 · Session lifecycle — create → start → pause → resume → stop → close >> close (DRY_RUN) — returns schema with tokensBurned, accountsClosed, solRecovered
- Location: tests/integration/system-comprehensive.test.ts:391:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 201
Received: 500
```

# Test source

```ts
  1   | /**
  2   |  * tests/integration/helpers.ts
  3   |  *
  4   |  * Shared utilities for integration tests.
  5   |  * Handles cookie acquisition, test session cleanup, and common assertions.
  6   |  */
  7   | 
  8   | import { APIRequestContext, expect } from '@playwright/test'
  9   | import * as crypto from 'crypto'
  10  | 
  11  | export const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3100'
  12  | 
  13  | /**
  14  |  * Acquire a uid cookie by hitting any authenticated endpoint.
  15  |  * The middleware sets the cookie on first visit.
  16  |  * Returns { cookieHeader } for use in subsequent requests.
  17  |  */
  18  | export async function getCookie(request: APIRequestContext): Promise<string> {
  19  |   const res = await request.get(`${BASE_URL}/api/sessions`, {
  20  |     failOnStatusCode: false,
  21  |   })
  22  |   const cookies = res.headers()['set-cookie']
  23  |   if (!cookies) {
  24  |     // Cookie may already exist in the context — try to read it
  25  |     return 'uid=' + crypto.randomBytes(16).toString('hex')
  26  |   }
  27  |   const match = cookies.match(/uid=([^;]+)/)
  28  |   return match ? `uid=${match[1]}` : ''
  29  | }
  30  | 
  31  | /**
  32  |  * Make a request with a specific cookie string override.
  33  |  */
  34  | export function withCookie(cookieStr: string): Record<string, string> {
  35  |   return { Cookie: cookieStr }
  36  | }
  37  | 
  38  | /**
  39  |  * Create a test session and return its ID.
  40  |  * Uses a deterministic test keypair so failures are reproducible.
  41  |  */
  42  | export async function createTestSession(
  43  |   request: APIRequestContext,
  44  |   cookie: string,
  45  |   overrides: Record<string, any> = {},
  46  | ): Promise<string> {
  47  |   const res = await request.post(`${BASE_URL}/api/sessions`, {
  48  |     headers: withCookie(cookie),
  49  |     data: {
  50  |       tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  51  |       tokenName: 'TestToken',
  52  |       walletCount: 3,
  53  |       strategy: 'INCREASE_MAKERS_VOLUME',
  54  |       solToDistribute: 0.1,
  55  |       adminKeyMode: 'generate',
  56  |       poolInfo: {
  57  |         poolId: '',
  58  |         poolType: 'AMM',
  59  |         baseMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  60  |         quoteMint: 'So11111111111111111111111111111111111111112',
  61  |       },
  62  |       ...overrides,
  63  |     },
  64  |   })
> 65  |   expect(res.status()).toBe(201)
      |                        ^ Error: expect(received).toBe(expected) // Object.is equality
  66  |   const body = await res.json()
  67  |   expect(body.ok).toBe(true)
  68  |   return body.data.sessionId
  69  | }
  70  | 
  71  | /**
  72  |  * Wait for a session to reach a specific status.
  73  |  * Polls every 500ms up to timeoutMs.
  74  |  */
  75  | export async function waitForStatus(
  76  |   request: APIRequestContext,
  77  |   cookie: string,
  78  |   sessionId: string,
  79  |   targetStatus: string,
  80  |   timeoutMs = 10_000,
  81  | ): Promise<void> {
  82  |   const deadline = Date.now() + timeoutMs
  83  |   while (Date.now() < deadline) {
  84  |     const res = await request.get(`${BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}`, {
  85  |       headers: withCookie(cookie),
  86  |       failOnStatusCode: false,
  87  |     })
  88  |     if (res.ok()) {
  89  |       const body = await res.json()
  90  |       if (body.data?.status === targetStatus) return
  91  |     }
  92  |     await new Promise(r => setTimeout(r, 500))
  93  |   }
  94  |   throw new Error(`Session ${sessionId} did not reach status '${targetStatus}' within ${timeoutMs}ms`)
  95  | }
  96  | 
  97  | /**
  98  |  * Generates a unique cookie value for test isolation.
  99  |  * Each test should use its own userId to prevent cross-contamination.
  100 |  */
  101 | export function uniqueCookie(): string {
  102 |   return `uid=${crypto.randomBytes(16).toString('hex')}`
  103 | }
  104 | 
```