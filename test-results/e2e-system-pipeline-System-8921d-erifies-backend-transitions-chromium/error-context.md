# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/system-pipeline.spec.ts >> System pipeline - UI + backend real actions >> runs lifecycle and guardrail actions through the real UI and verifies backend transitions
- Location: tests/e2e/system-pipeline.spec.ts:35:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('button', { name: /^pause$/i })
Expected: visible
Timeout: 30000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 30000ms
  - waiting for getByRole('button', { name: /^pause$/i })

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - generic [ref=e2]:
    - complementary [ref=e3]:
      - generic [ref=e4]:
        - link "RayVolume Mainnet" [ref=e5] [cursor=pointer]:
          - /url: /
          - img [ref=e7]
          - generic [ref=e9]:
            - text: RayVolume
            - generic [ref=e12]: Mainnet
        - navigation [ref=e13]:
          - generic [ref=e14]:
            - paragraph [ref=e15]: pump.fun
            - link "Launch Token Bonding curve + Jito snipe" [ref=e17] [cursor=pointer]:
              - /url: /dashboard/pumpfun
              - img [ref=e18]
              - generic [ref=e23]:
                - generic [ref=e24]: Launch Token
                - generic [ref=e25]: Bonding curve + Jito snipe
          - generic [ref=e26]:
            - paragraph [ref=e27]: Raydium
            - generic [ref=e28]:
              - link "Create Token Mint SPL token on Solana" [ref=e29] [cursor=pointer]:
                - /url: /dashboard/create-token
                - img [ref=e30]
                - generic [ref=e35]:
                  - generic [ref=e36]: Create Token
                  - generic [ref=e37]: Mint SPL token on Solana
              - link "Create Pool Raydium CPMM liquidity" [ref=e38] [cursor=pointer]:
                - /url: /dashboard/create-pool
                - img [ref=e39]
                - generic [ref=e42]:
                  - generic [ref=e43]: Create Pool
                  - generic [ref=e44]: Raydium CPMM liquidity
          - generic [ref=e45]:
            - paragraph [ref=e46]: Grow
            - link "Volume Bot Any token, any pool type" [ref=e48] [cursor=pointer]:
              - /url: /dashboard/volume
              - img [ref=e49]
              - generic [ref=e52]:
                - generic [ref=e53]: Volume Bot
                - generic [ref=e54]: Any token, any pool type
          - generic [ref=e55]:
            - paragraph [ref=e56]: Protect
            - generic [ref=e57]:
              - link "Freeze Authority Scan + freeze holders" [ref=e58] [cursor=pointer]:
                - /url: /dashboard/freeze
                - img [ref=e59]
                - generic [ref=e64]:
                  - generic [ref=e65]: Freeze Authority
                  - generic [ref=e66]: Scan + freeze holders
              - link "Burn Tokens Permanently burn supply" [ref=e67] [cursor=pointer]:
                - /url: /dashboard/burn
                - img [ref=e68]
                - generic [ref=e70]:
                  - generic [ref=e71]: Burn Tokens
                  - generic [ref=e72]: Permanently burn supply
          - generic [ref=e73]:
            - paragraph [ref=e74]: Manage
            - generic [ref=e75]:
              - link "Sessions Browse & control sessions" [ref=e76] [cursor=pointer]:
                - /url: /dashboard/sessions
                - img [ref=e77]
                - generic [ref=e80]:
                  - generic [ref=e81]: Sessions
                  - generic [ref=e82]: Browse & control sessions
              - link "Wallets Balances & fund management" [ref=e83] [cursor=pointer]:
                - /url: /dashboard/wallets
                - img [ref=e84]
                - generic [ref=e87]:
                  - generic [ref=e88]: Wallets
                  - generic [ref=e89]: Balances & fund management
              - link "Recover Sweep, close & resume" [ref=e90] [cursor=pointer]:
                - /url: /dashboard/recover
                - img [ref=e91]
                - generic [ref=e98]:
                  - generic [ref=e99]: Recover
                  - generic [ref=e100]: Sweep, close & resume
        - generic [ref=e101]:
          - link "Dashboard" [ref=e102] [cursor=pointer]:
            - /url: /dashboard
            - img [ref=e103]
            - generic [ref=e108]: Dashboard
          - link "Settings" [ref=e109] [cursor=pointer]:
            - /url: /dashboard/settings
            - img [ref=e110]
            - generic [ref=e113]: Settings
          - generic [ref=e114]:
            - paragraph [ref=e115]: Free Forever
            - paragraph [ref=e116]: Only pay Solana gas + Jito tips
      - button [ref=e117] [cursor=pointer]:
        - img [ref=e118]
    - generic [ref=e120]:
      - banner [ref=e123]:
        - generic [ref=e125]:
          - heading "Volume Bot" [level=1] [ref=e126]
          - paragraph [ref=e127]: Generate volume on any Solana token
        - generic [ref=e128]:
          - generic [ref=e131]: ...
          - generic [ref=e134]: Mainnet
      - main [ref=e135]:
        - generic [ref=e136]:
          - generic [ref=e137]:
            - heading "Solana Volume Bot for Raydium and pump.fun" [level=1] [ref=e138]
            - paragraph [ref=e139]: Generate organic trading activity on any Solana token — Raydium AMM, CLMM, CPMM, or PumpSwap.
          - generic [ref=e140]:
            - generic [ref=e142]: Paste any Solana token address
            - textbox "Token mint address…" [ref=e144]: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
          - generic [ref=e145]:
            - generic [ref=e146]:
              - img "USDC" [ref=e147]
              - generic [ref=e148]:
                - generic [ref=e149]:
                  - generic [ref=e150]: USD Coin
                  - generic [ref=e151]: USDC
                  - generic [ref=e152]: Raydium AMM
                - generic [ref=e153]: EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
            - generic [ref=e154]:
              - generic [ref=e155]:
                - paragraph [ref=e156]: $0.999500
                - paragraph [ref=e157]: Price
              - generic [ref=e158]:
                - paragraph [ref=e159]: $4170.3K
                - paragraph [ref=e160]: Vol 24h
              - generic [ref=e161]:
                - paragraph [ref=e162]: $4784.4K
                - paragraph [ref=e163]: Liquidity
          - generic [ref=e164]:
            - generic [ref=e165]:
              - generic [ref=e166]: Strategy
              - button [ref=e168] [cursor=pointer]:
                - img [ref=e169]
            - generic [ref=e171]:
              - button "Makers + Volume Recommended Wallet fleet recycled each lap. Every wallet = unique maker. Best for growing maker count and volume simultaneously." [ref=e172] [cursor=pointer]:
                - generic [ref=e173]:
                  - paragraph [ref=e174]: Makers + Volume
                  - generic [ref=e175]: Recommended
                - paragraph [ref=e177]: Wallet fleet recycled each lap. Every wallet = unique maker. Best for growing maker count and volume simultaneously.
              - button "Volume Only Wallets loop continuously without recycling. Optimised for raw volume metrics. Fewer unique makers." [ref=e178] [cursor=pointer]:
                - paragraph [ref=e180]: Volume Only
                - paragraph [ref=e181]: Wallets loop continuously without recycling. Optimised for raw volume metrics. Fewer unique makers.
          - generic [ref=e182]:
            - generic [ref=e183]:
              - generic [ref=e184]: Wallet Count
              - button [ref=e186] [cursor=pointer]:
                - img [ref=e187]
            - generic [ref=e189]:
              - generic [ref=e190]:
                - button "1" [ref=e191] [cursor=pointer]
                - button "5" [ref=e192] [cursor=pointer]
                - button "10" [ref=e193] [cursor=pointer]
                - button "15" [ref=e194] [cursor=pointer]
                - button "20" [ref=e195] [cursor=pointer]
                - button "25" [ref=e196] [cursor=pointer]
                - button "30" [ref=e197] [cursor=pointer]
                - button "40" [ref=e198] [cursor=pointer]
                - button "50" [ref=e199] [cursor=pointer]
                - button "75" [ref=e200] [cursor=pointer]
                - button "100" [ref=e201] [cursor=pointer]
              - slider [ref=e202]: "20"
              - paragraph [ref=e203]: 20 wallets selected
          - generic [ref=e204]:
            - generic [ref=e205]:
              - generic [ref=e206]: SOL Amount
              - button [ref=e208] [cursor=pointer]:
                - img [ref=e209]
            - generic [ref=e211]:
              - spinbutton [ref=e212]: "1"
              - generic [ref=e213]: SOL
          - generic [ref=e214]:
            - generic [ref=e215]:
              - generic [ref=e216]: Admin Wallet
              - button [ref=e218] [cursor=pointer]:
                - img [ref=e219]
            - generic [ref=e221]:
              - button "Generate new" [ref=e222] [cursor=pointer]
              - button "Import existing" [ref=e223] [cursor=pointer]
            - generic [ref=e225]:
              - generic [ref=e226]:
                - paragraph [ref=e227]: Address — send SOL here
                - generic [ref=e228]:
                  - generic [ref=e229]: GKcYT55akc4e7zjtveWzmsLRL4d6UqNFbC4z1HPwn2K2
                  - button [ref=e230] [cursor=pointer]:
                    - img [ref=e231]
                  - link [ref=e234] [cursor=pointer]:
                    - /url: https://solscan.io/account/GKcYT55akc4e7zjtveWzmsLRL4d6UqNFbC4z1HPwn2K2
                    - img [ref=e235]
                - generic [ref=e239]:
                  - generic [ref=e240]: 1.0000 SOL
                  - generic [ref=e241]: on mainnet
                  - button "Refresh" [ref=e242] [cursor=pointer]
              - generic [ref=e243]:
                - paragraph [ref=e244]: Private Key — save this now
                - generic [ref=e245]:
                  - generic [ref=e246]: 4mUk62tGin4Q21jbc4Dy3nVPwyxu68FWxhxp2Pj1CBnf6vtBQ1WaFVz9unDHQ1kuceDwWHyL38g2HYJNDUZg3bck
                  - button [ref=e247] [cursor=pointer]:
                    - img [ref=e248]
                  - button [ref=e251] [cursor=pointer]:
                    - img [ref=e252]
                - generic [ref=e255] [cursor=pointer]:
                  - checkbox "I have saved my private key" [ref=e256]
                  - generic [ref=e257]: I have saved my private key
              - button "Generate a different wallet" [ref=e258] [cursor=pointer]:
                - img [ref=e259]
                - text: Generate a different wallet
          - button "Stealth Settings — funding jitter, timing, dust holders" [ref=e265] [cursor=pointer]:
            - img [ref=e266]
            - generic [ref=e269]: Stealth Settings
            - generic [ref=e270]: — funding jitter, timing, dust holders
            - img [ref=e272]
          - generic [ref=e274]:
            - img [ref=e275]
            - text: Distribution failed — check admin wallet balance. Insufficient admin balance for distribution
          - button "Start Volume Bot" [ref=e277] [cursor=pointer]:
            - img [ref=e278]
            - text: Start Volume Bot
  - button "Open Next.js Dev Tools" [ref=e286] [cursor=pointer]:
    - img [ref=e287]
  - alert [ref=e290]
```

# Test source

```ts
  1   | import { test, expect, type APIRequestContext } from '@playwright/test'
  2   | 
  3   | const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3100'
  4   | const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
  5   | 
  6   | async function getSessionStatus(api: APIRequestContext, sessionId: string): Promise<string> {
  7   |   const res = await api.get(`${BASE}/api/sessions/${encodeURIComponent(sessionId)}`, {
  8   |     failOnStatusCode: false,
  9   |   })
  10  |   expect(res.status()).toBe(200)
  11  |   const body = await res.json()
  12  |   expect(body.ok).toBe(true)
  13  |   return body.data.status
  14  | }
  15  | 
  16  | async function waitForSessionStatus(
  17  |   api: APIRequestContext,
  18  |   sessionId: string,
  19  |   allowed: string[],
  20  |   timeoutMs = 20_000,
  21  | ): Promise<string> {
  22  |   const deadline = Date.now() + timeoutMs
  23  |   while (Date.now() < deadline) {
  24  |     const status = await getSessionStatus(api, sessionId)
  25  |     if (allowed.includes(status)) return status
  26  |     await new Promise((r) => setTimeout(r, 500))
  27  |   }
  28  | 
  29  |   throw new Error(`Session ${sessionId} did not reach one of [${allowed.join(', ')}] in ${timeoutMs}ms`)
  30  | }
  31  | 
  32  | test.describe('System pipeline - UI + backend real actions', () => {
  33  |   test.setTimeout(180_000)
  34  | 
  35  |   test('runs lifecycle and guardrail actions through the real UI and verifies backend transitions', async ({ page, context }) => {
  36  |     const api = context.request
  37  | 
  38  |     await page.goto(`${BASE}/dashboard/volume`)
  39  |     await page.waitForLoadState('domcontentloaded')
  40  | 
  41  |     const tokenInput = page
  42  |       .locator('input[placeholder*="address" i], input[placeholder*="token" i], input[placeholder*="mint" i]')
  43  |       .first()
  44  |     await expect(tokenInput).toBeVisible()
  45  |     await tokenInput.fill(USDC_MINT)
  46  |     // Auto-lookup is triggered by input change (debounced 600 ms)
  47  | 
  48  |     const startButton = page.getByRole('button', { name: /start volume bot/i })
  49  |     await expect(startButton).toBeVisible({ timeout: 15_000 })
  50  |     await expect(startButton).toBeEnabled()
  51  |     await startButton.click()
  52  | 
  53  |     const pauseButton = page.getByRole('button', { name: /^pause$/i })
  54  |     const stopButton = page.getByRole('button', { name: /^stop$/i })
> 55  |     await expect(pauseButton).toBeVisible({ timeout: 30_000 })
      |                               ^ Error: expect(locator).toBeVisible() failed
  56  |     await expect(stopButton).toBeVisible()
  57  | 
  58  |     const listRes = await api.get(`${BASE}/api/sessions`, { failOnStatusCode: false })
  59  |     expect(listRes.status()).toBe(200)
  60  |     const listBody = await listRes.json()
  61  |     expect(listBody.ok).toBe(true)
  62  | 
  63  |     const sessions = Array.isArray(listBody.data) ? listBody.data : []
  64  |     const active = sessions.find((s: any) => s.tokenAddress === USDC_MINT && ['running', 'paused'].includes(s.status))
  65  |     expect(active).toBeTruthy()
  66  |     const sessionId = active.id as string
  67  | 
  68  |     const distributeWhileRunningResponse = page.waitForResponse((res) => {
  69  |       return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/wallets`)
  70  |     })
  71  |     await page.getByRole('button', { name: /^distribute sol$/i }).click()
  72  |     const distributeRes = await distributeWhileRunningResponse
  73  |     expect(distributeRes.status()).toBe(409)
  74  | 
  75  |     const collectWhileRunningResponse = page.waitForResponse((res) => {
  76  |       return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/wallets`)
  77  |     })
  78  |     await page.getByRole('button', { name: /^collect sol$/i }).click()
  79  |     const collectRes = await collectWhileRunningResponse
  80  |     expect(collectRes.status()).toBe(409)
  81  | 
  82  |     await page.getByRole('button', { name: /wallet balances\s*&\s*actions/i }).click()
  83  | 
  84  |     const sweepWhileRunningResponse = page.waitForResponse((res) => {
  85  |       return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/sweep`)
  86  |     })
  87  |     await page.getByRole('button', { name: /^sweep$/i }).click()
  88  |     const sweepRes = await sweepWhileRunningResponse
  89  |     expect(sweepRes.status()).toBe(409)
  90  | 
  91  |     await page.getByRole('button', { name: /close session\s*&\s*burn tokens/i }).click()
  92  |     const closeWhileRunningResponse = page.waitForResponse((res) => {
  93  |       return res.request().method() === 'POST' && res.url().includes(`/api/sessions/${sessionId}/close`)
  94  |     })
  95  |     await page.getByRole('button', { name: /^confirm$/i }).click()
  96  |     const closeRes = await closeWhileRunningResponse
  97  |     expect(closeRes.status()).toBe(409)
  98  | 
  99  |     await pauseButton.click()
  100 |     await expect(page.getByRole('button', { name: /^resume$/i })).toBeVisible({ timeout: 10_000 })
  101 |     const paused = await waitForSessionStatus(api, sessionId, ['paused'])
  102 |     expect(paused).toBe('paused')
  103 | 
  104 |     await page.getByRole('button', { name: /^resume$/i }).click()
  105 |     await expect(pauseButton).toBeVisible({ timeout: 10_000 })
  106 |     const running = await waitForSessionStatus(api, sessionId, ['running'])
  107 |     expect(running).toBe('running')
  108 | 
  109 |     await stopButton.click()
  110 |     await waitForSessionStatus(api, sessionId, ['completed', 'idle', 'paused'], 30_000)
  111 | 
  112 |     const collectAfterStop = await api.post(`${BASE}/api/sessions/${sessionId}/wallets`, {
  113 |       data: { action: 'collect' },
  114 |       failOnStatusCode: false,
  115 |     })
  116 |     expect(collectAfterStop.status()).not.toBe(409)
  117 | 
  118 |     const sweepAfterStop = await api.post(`${BASE}/api/sessions/${sessionId}/sweep`, {
  119 |       data: {},
  120 |       failOnStatusCode: false,
  121 |     })
  122 |     expect(sweepAfterStop.status()).not.toBe(409)
  123 | 
  124 |     const closeAfterStop = await api.post(`${BASE}/api/sessions/${sessionId}/close`, {
  125 |       data: {},
  126 |       failOnStatusCode: false,
  127 |     })
  128 |     expect(closeAfterStop.status()).not.toBe(409)
  129 |   })
  130 | })
  131 | 
```