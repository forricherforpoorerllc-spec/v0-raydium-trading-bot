import { test, expect } from "@playwright/test"

test("relaunch fees and operator are visible without the obsolete terms", async ({ page }) => {
  await page.goto("/terms")
  await expect(page.getByRole("heading", { name: "Terms of Service", level: 1 })).toBeVisible()
  await expect(page.getByText("Underdog Local INC").first()).toBeVisible()
  await expect(page.getByText(/1\.5%.*initial funding charge/)).toBeVisible()
  await expect(page.getByText(/0\.5%.*fee on the SOL buy input/)).toBeVisible()
  await expect(page.getByRole("link", { name: "Privacy Notice" }).first()).toHaveAttribute("href", "/privacy")
  await expect(page.getByText("RaydiumPump")).toHaveCount(0)
})

test("privacy and help provide the same usable contact route", async ({ page, request }) => {
  await page.goto("/privacy")
  await expect(page.getByRole("heading", { name: "Privacy Notice", level: 1 })).toBeVisible()
  await expect(page.getByRole("link", { name: "underdoglocalinc@gmail.com" })).toHaveAttribute(
    "href", "mailto:underdoglocalinc@gmail.com",
  )
  await page.goto("/support")
  await expect(page.getByRole("link", { name: "Email underdoglocalinc@gmail.com" })).toHaveAttribute(
    "href", "mailto:underdoglocalinc@gmail.com",
  )
  const sitemap = await request.get("/sitemap.xml")
  expect(sitemap.ok()).toBe(true)
  expect(await sitemap.text()).toContain("https://solanalaunchtools.com/privacy")
})
