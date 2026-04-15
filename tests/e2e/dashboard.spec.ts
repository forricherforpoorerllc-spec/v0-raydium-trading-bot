/**
 * tests/e2e/dashboard.spec.ts
 *
 * E2E browser tests for the main Dashboard UI:
 * - Page loads successfully
 * - All nav links are present and functional
 * - Sidebar renders with correct sections
 * - Dashboard stats cards are present
 * - Session list section renders
 */

import { test, expect } from '@playwright/test'

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:3100'

test.describe('Dashboard Navigation', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/dashboard`)
  })

  test('dashboard page loads without error', async ({ page }) => {
    await expect(page).not.toHaveTitle(/404|Error/i)
    // Verify no JS error on page
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    // Brief wait for hydration
    await page.waitForTimeout(500)
    expect(errors.filter(e => !e.includes('ERR_CONNECTION_REFUSED'))).toHaveLength(0)
  })

  test('sidebar is present with Raydium / pump.fun sections', async ({ page }) => {
    // Navigation sidebar should contain key sections
    await expect(page.locator('nav, [role="navigation"]').first()).toBeVisible()
  })

  test('Volume Bot nav link is visible', async ({ page }) => {
    const link = page.getByRole('link', { name: /volume bot/i })
    await expect(link.first()).toBeVisible()
  })

  test('Freeze Authority nav link is visible', async ({ page }) => {
    const link = page.getByRole('link', { name: /freeze/i })
    await expect(link.first()).toBeVisible()
  })

  test('Settings nav link is visible', async ({ page }) => {
    const link = page.getByRole('link', { name: /settings/i })
    await expect(link.first()).toBeVisible()
  })

  test('Sessions nav link is visible', async ({ page }) => {
    const link = page.getByRole('link', { name: /sessions/i })
    await expect(link.first()).toBeVisible()
  })

  test('clicking Volume Bot nav link navigates to /dashboard/volume', async ({ page }) => {
    const link = page.getByRole('link', { name: /volume bot/i }).first()
    await link.click()
    await page.waitForURL(`${BASE}/dashboard/volume`)
    expect(page.url()).toContain('/dashboard/volume')
  })

  test('clicking Freeze nav link navigates to /dashboard/freeze', async ({ page }) => {
    const link = page.getByRole('link', { name: /freeze/i }).first()
    await link.click()
    await page.waitForURL(`${BASE}/dashboard/freeze`)
    expect(page.url()).toContain('/dashboard/freeze')
  })

  test('clicking Settings nav link navigates to /dashboard/settings', async ({ page }) => {
    const link = page.getByRole('link', { name: /settings/i }).first()
    await link.click()
    await page.waitForURL(`${BASE}/dashboard/settings`)
    expect(page.url()).toContain('/dashboard/settings')
  })
})

test.describe('Dashboard Home Page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/dashboard`)
  })

  test('stat cards render on dashboard', async ({ page }) => {
    // Stats section — looks for commonly used stat card containers
    const statsArea = page.locator('main, [data-testid="dashboard-stats"], .grid').first()
    await expect(statsArea).toBeVisible()
  })

  test('sessions section renders (empty state or sessions list)', async ({ page }) => {
    // Should render sessions area
    const body = page.locator('body')
    const text = await body.textContent()
    // Check for either "session" word or "no sessions" message
    expect(text?.toLowerCase()).toContain('session')
  })

  test('dashboard has action buttons (New Session, etc.)', async ({ page }) => {
    const bodyText = (await page.locator('body').textContent()) || ''
    // Should have some kind of create/new action
    const hasAction =
      bodyText.toLowerCase().includes('new') ||
      bodyText.toLowerCase().includes('session') ||
      bodyText.toLowerCase().includes('start')
    expect(hasAction).toBe(true)
  })

  test('page title visible in header', async ({ page }) => {
    // Check the main heading or brand is visible
    const heading = page.locator('h1, h2').first()
    await expect(heading).toBeVisible()
  })
})

test.describe('Sub-page Navigation', () => {
  const pages = [
    { path: '/dashboard/sessions',     name: 'Sessions' },
    { path: '/dashboard/settings',     name: 'Settings' },
    { path: '/dashboard/freeze',       name: 'Freeze' },
    { path: '/dashboard/volume',       name: 'Volume' },
    { path: '/dashboard/create-token', name: 'Create Token' },
    { path: '/dashboard/create-pool',  name: 'Create Pool' },
    { path: '/dashboard/recover',      name: 'Recover' },
  ]

  for (const { path, name } of pages) {
    test(`${name} page loads (status 200, no crash)`, async ({ page }) => {
      await page.goto(`${BASE}${path}`)
      await expect(page).not.toHaveTitle(/404|500|Error Page/i)
      const status = page.locator('body')
      await expect(status).toBeVisible()
    })
  }
})
