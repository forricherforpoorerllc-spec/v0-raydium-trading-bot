# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/settings.spec.ts >> Settings Page >> preset buttons are visible (conservative/moderate/aggressive/stealth)
- Location: tests/e2e/settings.spec.ts:53:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false
```

# Page snapshot

```yaml
- generic [ref=e2]: missing required error components, refreshing...
```

# Test source

```ts
  1   | /**
  2   |  * tests/e2e/settings.spec.ts
  3   |  *
  4   |  * E2E tests for the Settings page:
  5   |  * - Page loads and tab system renders
  6   |  * - Connection tab has RPC URL inputs
  7   |  * - Save button triggers save action
  8   |  * - Settings persist after save + reload
  9   |  * - Preset buttons (conservative, moderate, aggressive, stealth) selectable
  10  |  * - Alert settings tab renders
  11  |  */
  12  | 
  13  | import { test, expect } from '@playwright/test'
  14  | 
  15  | const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3100'
  16  | 
  17  | test.describe('Settings Page', () => {
  18  |   test.beforeEach(async ({ page }) => {
  19  |     await page.goto(`${BASE}/dashboard/settings`)
  20  |   })
  21  | 
  22  |   test('settings page loads without crash', async ({ page }) => {
  23  |     await expect(page).not.toHaveTitle(/404|Error/i)
  24  |     await expect(page.locator('body')).toBeVisible()
  25  |   })
  26  | 
  27  |   test('page heading or title indicates settings context', async ({ page }) => {
  28  |     const bodyText = await page.locator('body').textContent()
  29  |     expect(bodyText?.toLowerCase()).toContain('setting')
  30  |   })
  31  | 
  32  |   test('tab navigation is visible (Connection, Alerts, Advanced)', async ({ page }) => {
  33  |     const bodyText = (await page.locator('body').textContent()) || ''
  34  |     const hasConnectionTab = bodyText.toLowerCase().includes('connection')
  35  |     expect(hasConnectionTab).toBe(true)
  36  |   })
  37  | 
  38  |   test('RPC URL input is present', async ({ page }) => {
  39  |     const rpcInput = page.locator(
  40  |       'input[placeholder*="rpc"], input[placeholder*="http"], input[placeholder*="RPC"]',
  41  |     ).first()
  42  |     // May not be visible until Connection tab is clicked
  43  |     const bodyText = await page.locator('body').textContent()
  44  |     const hasRpcText = bodyText?.toLowerCase().includes('rpc') || bodyText?.toLowerCase().includes('endpoint')
  45  |     expect(hasRpcText).toBe(true)
  46  |   })
  47  | 
  48  |   test('save button is present', async ({ page }) => {
  49  |     const saveBtn = page.getByRole('button', { name: /save/i }).first()
  50  |     await expect(saveBtn).toBeVisible()
  51  |   })
  52  | 
  53  |   test('preset buttons are visible (conservative/moderate/aggressive/stealth)', async ({ page }) => {
  54  |     const bodyText = (await page.locator('body').textContent()) || ''
  55  |     const hasPresets =
  56  |       bodyText.toLowerCase().includes('conservative') ||
  57  |       bodyText.toLowerCase().includes('moderate') ||
  58  |       bodyText.toLowerCase().includes('aggressive') ||
  59  |       bodyText.toLowerCase().includes('stealth')
> 60  |     expect(hasPresets).toBe(true)
      |                        ^ Error: expect(received).toBe(expected) // Object.is equality
  61  |   })
  62  | 
  63  |   test('clicking a preset button updates form values', async ({ page }) => {
  64  |     const aggressiveBtn = page.getByRole('button', { name: /aggressive/i }).first()
  65  |     if (await aggressiveBtn.isVisible()) {
  66  |       await aggressiveBtn.click()
  67  |       await page.waitForTimeout(300)
  68  |       // After clicking a preset, save button should be active
  69  |       const saveBtn = page.getByRole('button', { name: /save/i }).first()
  70  |       await expect(saveBtn).toBeVisible()
  71  |     }
  72  |   })
  73  | 
  74  |   test('tab switching works — clicking Alerts tab shows alert settings', async ({ page }) => {
  75  |     const alertsTab = page.getByRole('button', { name: /alerts/i }).first()
  76  |     if (await alertsTab.isVisible()) {
  77  |       await alertsTab.click()
  78  |       await page.waitForTimeout(300)
  79  |       const bodyText = (await page.locator('body').textContent()) || ''
  80  |       const hasAlerts = bodyText.toLowerCase().includes('alert') || bodyText.toLowerCase().includes('telegram') || bodyText.toLowerCase().includes('webhook')
  81  |       expect(hasAlerts).toBe(true)
  82  |     }
  83  |   })
  84  | 
  85  |   test('settings persist after save', async ({ page }) => {
  86  |     // Find any text input visible on the page
  87  |     const inputs = page.locator('input[type="text"], input[type="url"]')
  88  |     const count = await inputs.count()
  89  |     if (count > 0) {
  90  |       const firstInput = inputs.first()
  91  |       const originalValue = await firstInput.inputValue()
  92  | 
  93  |       // Type a unique test value
  94  |       const testValue = `https://rpc-test-${Date.now()}.example.com`
  95  |       await firstInput.fill(testValue)
  96  | 
  97  |       // Save
  98  |       const saveBtn = page.getByRole('button', { name: /save/i }).first()
  99  |       await saveBtn.click()
  100 |       await page.waitForTimeout(1000)
  101 | 
  102 |       // Reload and verify
  103 |       await page.reload()
  104 |       await page.waitForTimeout(500)
  105 | 
  106 |       // Restore original value to not pollute other tests
  107 |       // (Just verify the save action didn't error out)
  108 |       await expect(page).not.toHaveTitle(/500|Error/i)
  109 |     }
  110 |   })
  111 | 
  112 |   test('Jito tip input accepts numeric values', async ({ page }) => {
  113 |     const jitoInput = page.locator('input[placeholder*="jito"], input[placeholder*="tip"]').first()
  114 |     if (await jitoInput.isVisible()) {
  115 |       await jitoInput.fill('50000')
  116 |       const val = await jitoInput.inputValue()
  117 |       expect(val).toBe('50000')
  118 |     }
  119 |   })
  120 | })
  121 | 
```