import {test,expect} from '@playwright/test'

async function completeRecoveryOnboarding(page: import('@playwright/test').Page) {
  const save = page.getByRole('button', {name: /I.ve saved it/})
  await save.waitFor({state:'visible',timeout:12_000}).catch(() => {})
  if (await save.isVisible()) await save.click()
}

test('SPL token mint wizard does not accept a wallet below the required launch reserve',async({page})=>{
  await page.route('**/api/wallet/preflight',async(route)=>{
    await route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:{address:'TEST_ONLY',balanceSol:0.04,requiredSol:0,sufficient:true}})})
  })
  await page.goto('/dashboard/create-token')
  await completeRecoveryOnboarding(page)
  await page.getByPlaceholder('My Token').fill('Safe Mint Preview')
  await page.getByPlaceholder('MYTKN').fill('SMP')
  await page.getByPlaceholder('https://...').fill('https://raw.githubusercontent.com/stancemarketingllc-del/1/main/qa/fixtures/token2022-metadata.svg')
  await page.getByRole('button',{name:/^Next/}).click()
  await page.getByRole('button',{name:/Generate Wallet/}).click()
  await expect(page.getByText('0.0400 SOL')).toBeVisible()
  await page.getByLabel('I have saved my private key somewhere safe').check()
  await page.getByRole('button',{name:/^Review/}).click()
  await expect(page.getByText(/Admin wallet needs at least 0.05 SOL/)).toBeVisible()
  await expect(page.getByRole('button',{name:/Mint Token/})).toHaveCount(0)
})
