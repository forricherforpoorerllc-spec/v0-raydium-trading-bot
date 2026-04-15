# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/dashboard.spec.ts >> Dashboard Navigation >> clicking Volume Bot nav link navigates to /dashboard/volume
- Location: tests/e2e/dashboard.spec.ts:56:7

# Error details

```
Test timeout of 30000ms exceeded.
```

```
Error: page.waitForURL: Test timeout of 30000ms exceeded.
=========================== logs ===========================
waiting for navigation to "http://127.0.0.1:3100/dashboard/volume" until "load"
  navigated to "http://127.0.0.1:3100/dashboard"
  navigated to "http://127.0.0.1:3100/dashboard"
============================================================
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
      - banner [ref=e121]:
        - generic [ref=e123]:
          - heading "Dashboard" [level=1] [ref=e124]
          - paragraph [ref=e125]: Active operations & bot status
        - generic [ref=e126]:
          - generic [ref=e127]:
            - generic [ref=e128]: SOL
            - generic [ref=e129]: $83.48
            - generic [ref=e130]: "-3.7%"
          - generic [ref=e133]: ...
          - generic [ref=e136]: Mainnet
      - main [ref=e137]:
        - generic [ref=e138]:
          - generic [ref=e139]:
            - heading "Welcome to the Solana Volume Bot Dashboard" [level=2] [ref=e140]
            - paragraph [ref=e141]: Choose a pipeline to get started. You can always create more sessions later.
          - generic [ref=e142]:
            - link "pump.fun Launch Zero liquidity launch via pump.fun bonding curve. No SOL needed upfront." [ref=e143] [cursor=pointer]:
              - /url: /dashboard/pumpfun
              - img [ref=e145]
              - generic [ref=e147]:
                - paragraph [ref=e148]: pump.fun Launch
                - paragraph [ref=e149]: Zero liquidity launch via pump.fun bonding curve. No SOL needed upfront.
              - img [ref=e150]
            - link "Raydium Pool Mint a new SPL token and immediately deploy a Raydium CPMM pool." [ref=e153] [cursor=pointer]:
              - /url: /dashboard/create-token
              - img [ref=e155]
              - generic [ref=e158]:
                - paragraph [ref=e159]: Raydium Pool
                - paragraph [ref=e160]: Mint a new SPL token and immediately deploy a Raydium CPMM pool.
              - img [ref=e161]
            - link "Have a Token? Already have a pool? Start the multi-wallet volume bot directly." [ref=e164] [cursor=pointer]:
              - /url: /dashboard/volume
              - img [ref=e166]
              - generic [ref=e168]:
                - paragraph [ref=e169]: Have a Token?
                - paragraph [ref=e170]: Already have a pool? Start the multi-wallet volume bot directly.
              - img [ref=e171]
  - button "Open Next.js Dev Tools" [ref=e179] [cursor=pointer]:
    - img [ref=e180]
  - alert [ref=e183]
```

# Test source

```ts
  1   | /**
  2   |  * tests/e2e/dashboard.spec.ts
  3   |  *
  4   |  * E2E browser tests for the main Dashboard UI:
  5   |  * - Page loads successfully
  6   |  * - All nav links are present and functional
  7   |  * - Sidebar renders with correct sections
  8   |  * - Dashboard stats cards are present
  9   |  * - Session list section renders
  10  |  */
  11  | 
  12  | import { test, expect } from '@playwright/test'
  13  | 
  14  | const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3100'
  15  | 
  16  | test.describe('Dashboard Navigation', () => {
  17  |   test.beforeEach(async ({ page }) => {
  18  |     await page.goto(`${BASE}/dashboard`)
  19  |   })
  20  | 
  21  |   test('dashboard page loads without error', async ({ page }) => {
  22  |     await expect(page).not.toHaveTitle(/404|Error/i)
  23  |     // Verify no JS error on page
  24  |     const errors: string[] = []
  25  |     page.on('pageerror', (err) => errors.push(err.message))
  26  |     // Brief wait for hydration
  27  |     await page.waitForTimeout(500)
  28  |     expect(errors.filter(e => !e.includes('ERR_CONNECTION_REFUSED'))).toHaveLength(0)
  29  |   })
  30  | 
  31  |   test('sidebar is present with Raydium / pump.fun sections', async ({ page }) => {
  32  |     // Navigation sidebar should contain key sections
  33  |     await expect(page.locator('nav, [role="navigation"]').first()).toBeVisible()
  34  |   })
  35  | 
  36  |   test('Volume Bot nav link is visible', async ({ page }) => {
  37  |     const link = page.getByRole('link', { name: /volume bot/i })
  38  |     await expect(link.first()).toBeVisible()
  39  |   })
  40  | 
  41  |   test('Freeze Authority nav link is visible', async ({ page }) => {
  42  |     const link = page.getByRole('link', { name: /freeze/i })
  43  |     await expect(link.first()).toBeVisible()
  44  |   })
  45  | 
  46  |   test('Settings nav link is visible', async ({ page }) => {
  47  |     const link = page.getByRole('link', { name: /settings/i })
  48  |     await expect(link.first()).toBeVisible()
  49  |   })
  50  | 
  51  |   test('Sessions nav link is visible', async ({ page }) => {
  52  |     const link = page.getByRole('link', { name: /sessions/i })
  53  |     await expect(link.first()).toBeVisible()
  54  |   })
  55  | 
  56  |   test('clicking Volume Bot nav link navigates to /dashboard/volume', async ({ page }) => {
  57  |     const link = page.getByRole('link', { name: /volume bot/i }).first()
  58  |     await link.click()
> 59  |     await page.waitForURL(`${BASE}/dashboard/volume`)
      |                ^ Error: page.waitForURL: Test timeout of 30000ms exceeded.
  60  |     expect(page.url()).toContain('/dashboard/volume')
  61  |   })
  62  | 
  63  |   test('clicking Freeze nav link navigates to /dashboard/freeze', async ({ page }) => {
  64  |     const link = page.getByRole('link', { name: /freeze/i }).first()
  65  |     await link.click()
  66  |     await page.waitForURL(`${BASE}/dashboard/freeze`)
  67  |     expect(page.url()).toContain('/dashboard/freeze')
  68  |   })
  69  | 
  70  |   test('clicking Settings nav link navigates to /dashboard/settings', async ({ page }) => {
  71  |     const link = page.getByRole('link', { name: /settings/i }).first()
  72  |     await link.click()
  73  |     await page.waitForURL(`${BASE}/dashboard/settings`)
  74  |     expect(page.url()).toContain('/dashboard/settings')
  75  |   })
  76  | })
  77  | 
  78  | test.describe('Dashboard Home Page', () => {
  79  |   test.beforeEach(async ({ page }) => {
  80  |     await page.goto(`${BASE}/dashboard`)
  81  |   })
  82  | 
  83  |   test('stat cards render on dashboard', async ({ page }) => {
  84  |     // Stats section — looks for commonly used stat card containers
  85  |     const statsArea = page.locator('main, [data-testid="dashboard-stats"], .grid').first()
  86  |     await expect(statsArea).toBeVisible()
  87  |   })
  88  | 
  89  |   test('sessions section renders (empty state or sessions list)', async ({ page }) => {
  90  |     // Should render sessions area
  91  |     const body = page.locator('body')
  92  |     const text = await body.textContent()
  93  |     // Check for either "session" word or "no sessions" message
  94  |     expect(text?.toLowerCase()).toContain('session')
  95  |   })
  96  | 
  97  |   test('dashboard has action buttons (New Session, etc.)', async ({ page }) => {
  98  |     const bodyText = (await page.locator('body').textContent()) || ''
  99  |     // Should have some kind of create/new action
  100 |     const hasAction =
  101 |       bodyText.toLowerCase().includes('new') ||
  102 |       bodyText.toLowerCase().includes('session') ||
  103 |       bodyText.toLowerCase().includes('start')
  104 |     expect(hasAction).toBe(true)
  105 |   })
  106 | 
  107 |   test('page title visible in header', async ({ page }) => {
  108 |     // Check the main heading or brand is visible
  109 |     const heading = page.locator('h1, h2').first()
  110 |     await expect(heading).toBeVisible()
  111 |   })
  112 | })
  113 | 
  114 | test.describe('Sub-page Navigation', () => {
  115 |   const pages = [
  116 |     { path: '/dashboard/sessions',     name: 'Sessions' },
  117 |     { path: '/dashboard/settings',     name: 'Settings' },
  118 |     { path: '/dashboard/freeze',       name: 'Freeze' },
  119 |     { path: '/dashboard/volume',       name: 'Volume' },
  120 |     { path: '/dashboard/create-token', name: 'Create Token' },
  121 |     { path: '/dashboard/create-pool',  name: 'Create Pool' },
  122 |     { path: '/dashboard/recover',      name: 'Recover' },
  123 |   ]
  124 | 
  125 |   for (const { path, name } of pages) {
  126 |     test(`${name} page loads (status 200, no crash)`, async ({ page }) => {
  127 |       await page.goto(`${BASE}${path}`)
  128 |       await expect(page).not.toHaveTitle(/404|500|Error Page/i)
  129 |       const status = page.locator('body')
  130 |       await expect(status).toBeVisible()
  131 |     })
  132 |   }
  133 | })
  134 | 
```