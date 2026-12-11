import { test, expect } from '@playwright/test'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'

const QA_IMAGE = 'https://raw.githubusercontent.com/stancemarketingllc-del/1/main/qa/fixtures/token2022-metadata.svg'

async function completeRecoveryOnboarding(page: import('@playwright/test').Page) {
  const save = page.getByRole('button', {name: /I.ve saved it/})
  await save.waitFor({state:'visible',timeout:12_000}).catch(() => {})
  if (await save.isVisible()) await save.click()
}

async function enterTokenDetails(page: import('@playwright/test').Page) {
  await page.goto('/dashboard/pumpfun')
  await completeRecoveryOnboarding(page)
  await page.getByRole('button', {name: /Launch Token Only/}).click()
  await page.getByPlaceholder('My Token').fill('Dashboard Safe Preview')
  await page.getByPlaceholder('MYTKN').fill('DBSAFE')
  await page.getByPlaceholder('Describe what makes this token special…')
    .fill('Browser acceptance test. No live token must be created.')
  await page.getByPlaceholder('https://…').fill(QA_IMAGE)
  await page.getByRole('button', {name: /^Next/}).click()
}

test.describe('Pump.fun dashboard real browser no-broadcast acceptance', () => {
  test('full form preview reaches simulation success without creating token or active session', async ({page}) => {
    await enterTokenDetails(page)
    await page.locator('label').filter({hasText: 'Dry Run'}).locator('button').click()
    await page.getByRole('button', {name: /^Review/}).click()
    await expect(page.getByText('Preview does not require wallet funding')).toBeVisible()
    await page.getByRole('button', {name: /Simulate Launch/}).click()
    await expect(page.getByText('Simulation complete')).toBeVisible()
    await expect(page.getByText(/Preview complete. No token, trading session, or wallet distribution was created/))
      .toBeVisible()
    await expect(page.getByText('Volume Bot Active')).toHaveCount(0)
    await expect(page.getByText('Launch outcome not verified')).toHaveCount(0)
  })

  test('unfunded imported wallet cannot submit live launch after an unsuccessful balance check', async ({page}) => {
    await page.route('**/api/wallet/preflight', async route => {
      await route.fulfill({status: 200, contentType:'application/json',
        body:JSON.stringify({ok:true,data:{address:'TEST_ONLY',balanceSol:0,requiredSol:1,sufficient:false}})})
    })
    await enterTokenDetails(page)
    await page.getByRole('button', {name: 'Import existing'}).click()
    await page.getByPlaceholder('Base58 private key…')
      .fill(bs58.encode(Keypair.generate().secretKey))
    await page.getByRole('button', {name: /^Review/}).click()
    await expect(page.getByText(/Admin SOL 0.0000 \/ required 1.0000/)).toBeVisible()
    await expect(page.getByRole('button', {name: 'Launch on pump.fun'})).toBeDisabled()
  })
})
