import { test, expect } from "@playwright/test"
import fs from "node:fs"

// UI-only coverage. All screenshots use empty/offline form state.
// No wallet is created, no private key is supplied and no transaction is submitted.
test("dashboard guidance is accessible and token/pool creation screens render cleanly", async ({ page }) => {
  test.setTimeout(110_000)
  fs.mkdirSync("artifacts", { recursive: true })
  await page.addInitScript(() => localStorage.setItem("rv:recovery-seen", "1"))
  await page.route("**/api/sessions", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: [] }),
  }))

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/dashboard/create-token", { waitUntil: "domcontentloaded" })
  const tokenHelp = page.getByRole("button", { name: "Help: Token Program" })
  await expect(tokenHelp).toBeVisible()
  await tokenHelp.hover()
  await expect(page.getByRole("tooltip")).toContainText("Classic SPL")
  await page.mouse.move(1, 1)
  await expect(page.getByRole("tooltip")).toHaveCount(0)
  // Opening contextual help must not toggle any token-creation choices.
  const selectedBefore = await page.locator("button").filter({ hasText: /^Classic SPL$/ }).getAttribute("class")
  await tokenHelp.focus()
  await expect(page.getByRole("tooltip")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("tooltip")).toHaveCount(0)
  const selectedAfter = await page.locator("button").filter({ hasText: /^Classic SPL$/ }).getAttribute("class")
  expect(selectedAfter).toBe(selectedBefore)
  await expect(page.getByRole("heading", { name: "Create Solana Token" })).toBeVisible()
  await page.screenshot({ path: "artifacts/creation-token-desktop.png", fullPage: true })

  await page.goto("/dashboard/create-pool", { waitUntil: "domcontentloaded" })
  await expect(page.getByRole("heading", { name: "Raydium Pool Creator" })).toBeVisible()
  await expect(page.getByRole("button", { name: /Create Pool Only/ })).toBeVisible()
  await page.screenshot({ path: "artifacts/creation-pool-desktop.png", fullPage: true })

  await page.goto("/dashboard/launch", { waitUntil: "domcontentloaded" })
  await expect(page.getByRole("heading", { name: "Launch Token" })).toBeVisible()
  await expect(page.getByText("Raydium LaunchLab", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Help: Token Name" })).toBeVisible()
  await page.screenshot({ path: "artifacts/creation-launch-desktop.png", fullPage: true })

  await page.goto("/dashboard/pumpfun", { waitUntil: "domcontentloaded" })
  await expect(page.getByRole("heading", { name: /pump.fun/i }).first()).toBeVisible()
  await page.screenshot({ path: "artifacts/creation-pumpfun-desktop.png", fullPage: true })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/dashboard/create-token", { waitUntil: "domcontentloaded" })
  const mobileHelp = page.getByRole("button", { name: "Help: Token Program" })
  await mobileHelp.click()
  await expect(page.getByRole("tooltip")).toContainText("Classic SPL")
  // Click outside dismisses; the help panel never creates horizontal overflow.
  await page.locator("h1").last().click()
  await expect(page.getByRole("tooltip")).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBe(true)
  await page.screenshot({ path: "artifacts/creation-token-mobile.png", fullPage: true })

  await page.goto("/dashboard/create-pool", { waitUntil: "domcontentloaded" })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)).toBe(true)
  await page.screenshot({ path: "artifacts/creation-pool-mobile.png", fullPage: true })
})
