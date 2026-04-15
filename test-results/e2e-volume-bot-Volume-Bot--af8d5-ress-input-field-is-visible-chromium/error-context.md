# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/volume-bot.spec.ts >> Volume Bot Page >> token address input field is visible
- Location: tests/e2e/volume-bot.spec.ts:27:7

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('input[placeholder*="address"], input[placeholder*="token"], input[placeholder*="mint"]').first()
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 5000ms
  - waiting for locator('input[placeholder*="address"], input[placeholder*="token"], input[placeholder*="mint"]').first()

```

# Page snapshot

```yaml
- generic [ref=e2]: missing required error components, refreshing...
```

# Test source

```ts
  1  | /**
  2  |  * tests/e2e/volume-bot.spec.ts
  3  |  *
  4  |  * E2E tests for the Volume Bot page:
  5  |  * - Page loads and shows setup form
  6  |  * - Token address input is present
  7  |  * - Strategy selector is visible
  8  |  * - Lookup button triggers token search
  9  |  * - Session selector shows active sessions
  10 |  * - Start Session button visible in cockpit after session selected
  11 |  */
  12 | 
  13 | import { test, expect } from '@playwright/test'
  14 | 
  15 | const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3100'
  16 | 
  17 | test.describe('Volume Bot Page', () => {
  18 |   test.beforeEach(async ({ page }) => {
  19 |     await page.goto(`${BASE}/dashboard/volume`)
  20 |   })
  21 | 
  22 |   test('page loads without crash', async ({ page }) => {
  23 |     await expect(page).not.toHaveTitle(/404|Error/i)
  24 |     await expect(page.locator('body')).toBeVisible()
  25 |   })
  26 | 
  27 |   test('token address input field is visible', async ({ page }) => {
  28 |     // Token address lookup input
  29 |     const input = page.locator('input[placeholder*="address"], input[placeholder*="token"], input[placeholder*="mint"]').first()
> 30 |     await expect(input).toBeVisible()
     |                         ^ Error: expect(locator).toBeVisible() failed
  31 |   })
  32 | 
  33 |   test('search/lookup button is visible', async ({ page }) => {
  34 |     // Volume page uses debounced auto-lookup on input change — no explicit search button
  35 |     const input = page.locator('input[placeholder*="address" i], input[placeholder*="mint" i]').first()
  36 |     await expect(input).toBeVisible()
  37 |     await expect(input).toBeEnabled()
  38 |   })
  39 | 
  40 |   test('strategy selector is present', async ({ page }) => {
  41 |     const bodyText = await page.locator('body').textContent()
  42 |     const hasStrategy =
  43 |       bodyText?.toLowerCase().includes('strategy') ||
  44 |       bodyText?.toLowerCase().includes('makers') ||
  45 |       bodyText?.toLowerCase().includes('volume')
  46 |     expect(hasStrategy).toBe(true)
  47 |   })
  48 | 
  49 |   test('entering invalid token address shows error state', async ({ page }) => {
  50 |     const input = page.locator('input').first()
  51 |     await input.fill('not-a-valid-address!!')
  52 | 
  53 |     const lookupBtn = page.getByRole('button', { name: /search|lookup|find|load/i }).first()
  54 |     await lookupBtn.click()
  55 | 
  56 |     // Wait for error feedback
  57 |     await page.waitForTimeout(2000)
  58 |     const bodyText = await page.locator('body').textContent()
  59 |     // Either shows an error message or keeps the form (both are valid)
  60 |     expect(typeof bodyText).toBe('string')
  61 |   })
  62 | 
  63 |   test('entering a real token address triggers lookup (success or RPC error)', async ({ page }) => {
  64 |     const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
  65 |     const input = page.locator('input').first()
  66 |     await input.fill(USDC)
  67 | 
  68 |     const lookupBtn = page.getByRole('button', { name: /search|lookup|find|load/i }).first()
  69 |     await lookupBtn.click()
  70 | 
  71 |     // Wait for response
  72 |     await page.waitForTimeout(3000)
  73 |     const bodyText = (await page.locator('body').textContent()) || ''
  74 |     // Either shows token info or an error — but page should not crash
  75 |     await expect(page).not.toHaveTitle(/500|Error/i)
  76 |   })
  77 | 
  78 |   test('wallet count input accepts numeric values', async ({ page }) => {
  79 |     const walletInput = page.locator('input[type="number"], input[placeholder*="wallet"]').first()
  80 |     if (await walletInput.isVisible()) {
  81 |       await walletInput.fill('5')
  82 |       const val = await walletInput.inputValue()
  83 |       expect(val).toBe('5')
  84 |     }
  85 |   })
  86 | })
  87 | 
  88 | test.describe('Volume Bot — Session Cockpit', () => {
  89 |   test('session cockpit accessible via ?session= param', async ({ page }) => {
  90 |     // Navigate with a fake session ID — page should handle gracefully
  91 |     await page.goto(`${BASE}/dashboard/volume?session=fakeSessionId`)
  92 |     await page.waitForTimeout(1000)
  93 |     await expect(page).not.toHaveTitle(/500/i)
  94 |     const body = await page.locator('body').textContent()
  95 |     expect(typeof body).toBe('string')
  96 |   })
  97 | })
  98 | 
```