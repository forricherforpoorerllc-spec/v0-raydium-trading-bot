import { test, expect, type Locator } from "@playwright/test"
import fs from "node:fs"

// SSR renders the mode buttons before React attaches their click handlers.
// Wait for the real client onClick before taking a no-spend screenshot of the next step.
async function clickAfterHydration(button: Locator) {
  await expect(button).toBeVisible()
  await expect.poll(() => button.evaluate(el =>
    Object.entries(el).some(([key, props]) =>
      key.startsWith("__reactProps$") && typeof (props as {onClick?: unknown})?.onClick === "function"
    )
  ), { timeout: 15_000 }).toBe(true)
  await button.click()
}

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
  await expect(tokenHelp).toHaveAttribute("data-help-ready", "true")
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
  // Read-only evidence of the normal CPMM pool creation form, no key or mint supplied.
  await clickAfterHydration(page.getByRole("button", { name: /Create Pool Only/ }))
  await expect(page.getByPlaceholder("Token mint address")).toBeVisible()
  await page.screenshot({ path: "artifacts/creation-pool-only-form-desktop.png", fullPage: true })


  await page.goto("/dashboard/launch", { waitUntil: "domcontentloaded" })
  await expect(page.getByRole("heading", { name: "Launch Token" })).toBeVisible()
  await expect(page.getByText("Raydium LaunchLab", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Help: Token Name" })).toBeVisible()
  await page.screenshot({ path: "artifacts/creation-launch-desktop.png", fullPage: true })

  await page.goto("/dashboard/pumpfun", { waitUntil: "domcontentloaded" })
  await expect(page.getByRole("heading", { name: /pump.fun/i }).first()).toBeVisible()
  await page.screenshot({ path: "artifacts/creation-pumpfun-desktop.png", fullPage: true })
  // Read-only evidence of the token details form; no upload, launch or signing.
  await clickAfterHydration(page.getByRole("button", { name: /Launch Token Only/ }))
  await expect(page.getByPlaceholder("My Token")).toBeVisible()
  await page.screenshot({ path: "artifacts/creation-pumpfun-token-only-form-desktop.png", fullPage: true })


  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/dashboard/create-token", { waitUntil: "domcontentloaded" })
  const mobileHelp = page.getByRole("button", { name: "Help: Token Program" })
  await expect(mobileHelp).toHaveAttribute("data-help-ready", "true")
  await mobileHelp.click()
  await expect(mobileHelp).toHaveAttribute("aria-expanded", "true")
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

// Exercise genuine touch input, not merely a desktop viewport resize.
test("contextual help opens on touch and dismisses without altering token selection", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    await page.addInitScript(() => localStorage.setItem("rv:recovery-seen", "1"))
    await page.route("**/api/sessions", route => route.fulfill({json:{ok:true,data:[]}}))
    if (!baseURL) throw new Error("Playwright baseURL required")
    await page.goto(new URL("/dashboard/create-token", baseURL).href, { waitUntil: "domcontentloaded" })
    const button = page.getByRole("button", { name: "Help: Token Program" })
    await expect(button).toHaveAttribute("data-help-ready", "true")
    const selection = page.locator("button").filter({hasText:/^Classic SPL$/})
    const before = await selection.getAttribute("class")
    await button.tap()
    await expect(page.getByRole("tooltip")).toContainText("Classic SPL")
    await page.getByRole("heading", {name:"Create Solana Token"}).tap()
    await expect(page.getByRole("tooltip")).toHaveCount(0)
    expect(await selection.getAttribute("class")).toBe(before)
  } finally { await context.close() }
})
