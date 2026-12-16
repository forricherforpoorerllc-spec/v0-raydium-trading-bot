import { test, expect } from "@playwright/test"
import fs from "node:fs"
test("funding summary uses the server budget without moving funds", async ({ page }) => {
  test.setTimeout(90_000)
  fs.mkdirSync("artifacts", {recursive:true})
  await page.addInitScript(() => localStorage.setItem("rv:recovery-seen", "1"))
  await page.route("**/api/sessions", route => route.fulfill({json:{ok:true,data:[]}}))
  let balance = 0
  const address = "So11111111111111111111111111111111111111112"
  await page.route("**/api/wallet/platform-generate", route => route.fulfill({json:{ok:true,data:{wallets:[{number:1,address,privateKey:"mock-only-not-a-real-wallet-secret",generationTimestamp:"2026-12-16",platformProof:"qa-only"}]}}}))
  await page.route("**/api/wallet/preflight", route => {
    const body=route.request().postDataJSON()
    const requestedLamports=Math.round(body.solToDistribute*1e9)
    const feeLamports=Math.round(requestedLamports*0.015)
    const txFeeBufferLamports=100000
    const requiredLamports=requestedLamports+feeLamports+txFeeBufferLamports
    return route.fulfill({json:{ok:true,data:{address,balanceSol:balance,requiredSol:requiredLamports/1e9,sufficient:balance*1e9>=requiredLamports,distributionBudget:{requestedLamports,feeLamports,txFeeBufferLamports,tokenAtaReserveLamports:0,requiredLamports}}}})
  })
  await page.setViewportSize({width:1440,height:1000})
  await page.goto("/dashboard/volume")
  await expect(page.getByRole("heading",{name:"Funding Summary"})).toBeVisible()
  const form = page.getByTestId("volume-setup-fields")
  const panel = page.getByTestId("volume-funding-panel")
  const desktopForm = await form.boundingBox()
  const desktopPanel = await panel.boundingBox()
  expect(desktopForm && desktopPanel && desktopPanel.x >= desktopForm.x + desktopForm.width - 2).toBeTruthy()
  await page.screenshot({path:"artifacts/volume-setup-desktop.png",fullPage:true})
  await page.getByLabel(/I authorize recovery of remaining assets/).check()
  await page.getByRole("button",{name:"Generate Wallet",exact:true}).click()
  await expect(page.getByTestId("funding-required")).toHaveText("1.0151 SOL")
  await expect(page.getByTestId("funding-shortfall")).toHaveText("1.0151 SOL")
  await page.screenshot({path:"artifacts/volume-generated-wallet-unfunded.png",fullPage:true})
  balance=2
  await page.getByRole("region",{name:"Funding Summary"}).getByRole("button",{name:"Refresh"}).click()
  await expect(page.getByTestId("funding-shortfall")).toHaveText("0 SOL")
  await expect(page.getByRole("status").filter({hasText:"Funding verified"})).toBeVisible()
  await page.screenshot({path:"artifacts/volume-generated-wallet-funded.png",fullPage:true})
  await page.getByRole("button",{name:"Import Existing Wallet"}).click()
  await page.getByLabel("Admin wallet private key").fill("mock-imported-wallet-secret")
  await expect(page.getByTestId("funding-balance")).toHaveText("2 SOL")
  await page.screenshot({path:"artifacts/volume-import-wallet.png",fullPage:true})
  await page.setViewportSize({width:390,height:844})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2)).toBe(true)
  const mobileForm = await form.boundingBox()
  const mobilePanel = await panel.boundingBox()
  expect(mobileForm && mobilePanel && mobilePanel.y >= mobileForm.y + mobileForm.height - 2).toBeTruthy()
  await page.screenshot({path:"artifacts/volume-funding-mobile.png",fullPage:true})
})
