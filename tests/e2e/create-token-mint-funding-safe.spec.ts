import {test,expect} from '@playwright/test'

async function completeRecoveryOnboarding(page: import('@playwright/test').Page) {
  const save = page.getByRole('button', {name: /I.ve saved it/})
  await save.waitFor({state:'visible',timeout:12_000}).catch(() => {})
  if (await save.isVisible()) await save.click()
}

/** Exercise the actual wallet-issuance API and its signed recovery proof.
 * Only RPC balance and original transaction status are isolated in this run.
 */
async function generateRealTemporaryWallet(page: import('@playwright/test').Page) {
  await page.getByLabel(/I authorize recovery of remaining assets/).check()
  const [res]=await Promise.all([
    page.waitForResponse(response=>
      response.url().includes('/api/wallet/platform-generate') &&
      response.request().method()==='POST'),
    page.getByRole('button',{name:/^Generate Wallet$/}).click(),
  ])
  expect(res.status(),await res.text()).toBe(200)
  const response=await res.json()
  expect(response.ok).toBe(true)
  expect(response.data.wallets).toHaveLength(1)
  expect(response.data.wallets[0].platformProof).toMatch(/^v1\\./)
  await expect(page.getByLabel('I have saved my private key somewhere safe')).toBeVisible()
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
  await generateRealTemporaryWallet(page)
  await expect(page.getByText('0.0400 SOL')).toBeVisible()
  await page.getByLabel('I have saved my private key somewhere safe').check()
  await page.getByRole('button',{name:/^Review/}).click()
  await expect(page.getByText(/Admin wallet needs at least 0.05 SOL/)).toBeVisible()
  await expect(page.getByRole('button',{name:/Mint Token/})).toHaveCount(0)
})

test('mint wizard restores confirmed mint from original UUID without sending another POST',async({page})=>{
  const id='961aa616-bcfa-4baa-a276-35b610329c15'
  const mint='8Cj8rEZmXYMGi3xM1kB8UdcGWMw2ps26DR4en1ahuScD'
  let launchPosts=0
  await page.addInitScript((rid)=>{
    sessionStorage.setItem('token-mint-current-request',rid)
    sessionStorage.setItem('token-mint-current-standard','token2022')
  },id)
  await page.route('**/api/wallet/preflight',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({ok:true,data:{address:'TEST_ONLY',balanceSol:0.50,requiredSol:0,sufficient:true}}),
  }))
  await page.route('**/api/launch?requestId=*',route=>{
    const url=new URL(route.request().url())
    expect(url.searchParams.get('requestId')).toBe(id)
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      ok:true,data:{recoveryId:id,state:'confirmed',mintAddress:mint,
        adminWallet:'TEST_ONLY',signatures:[{signature:'ORIGINAL_QA_SIGNATURE',source:'custody',state:'confirmed'}]},
    })})
  })
  await page.route('**/api/launch',route=>{
    if(route.request().method()==='POST')launchPosts++
    return route.abort('blockedbyclient')
  })
  await page.goto('/dashboard/create-token')
  await completeRecoveryOnboarding(page)
  await page.getByPlaceholder('My Token').fill('Recovered Token QA')
  await page.getByPlaceholder('MYTKN').fill('RTQA')
  await page.getByPlaceholder('https://...').fill(
    'https://raw.githubusercontent.com/stancemarketingllc-del/1/main/qa/fixtures/token2022-metadata.svg')
  await page.getByRole('button',{name:/^Next/}).click()
  await generateRealTemporaryWallet(page)
  await page.getByLabel('I have saved my private key somewhere safe').check()
  await page.getByRole('button',{name:/^Review/}).click()
  await expect(page.getByText(id)).toBeVisible()
  await page.getByRole('button',{name:/Check original mint status/}).click()
  await expect(page.getByText('Token minted successfully')).toBeVisible()
  await expect(page.getByText(mint)).toBeVisible()
  expect(launchPosts).toBe(0)
})

test('uncertain prior mint blocks duplicate send while exposing read-only recovery',async({page})=>{
  const id='961aa616-bcfa-4baa-a276-35b610329c15'
  let launchPosts=0
  await page.addInitScript((rid)=>sessionStorage.setItem('token-mint-current-request',rid),id)
  await page.route('**/api/wallet/preflight',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({ok:true,data:{address:'TEST_ONLY',balanceSol:0.50,requiredSol:0,sufficient:true}}),
  }))
  await page.route('**/api/launch?requestId=*',route=>route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify({
      ok:true,data:{state:'needs_review',mintAddress:'8Cj8rEZmXYMGi3xM1kB8UdcGWMw2ps26DR4en1ahuScD',
        retryBlocked:true,signatures:[]},
    }),
  }))
  await page.route('**/api/launch',route=>{
    if(route.request().method()==='POST')launchPosts++
    return route.abort('blockedbyclient')
  })
  await page.goto('/dashboard/create-token')
  await completeRecoveryOnboarding(page)
  await page.getByPlaceholder('My Token').fill('Uncertain Mint QA')
  await page.getByPlaceholder('MYTKN').fill('UMQA')
  await page.getByPlaceholder('https://...').fill(
    'https://raw.githubusercontent.com/stancemarketingllc-del/1/main/qa/fixtures/token2022-metadata.svg')
  await page.getByRole('button',{name:/^Next/}).click()
  await generateRealTemporaryWallet(page)
  await page.getByLabel('I have saved my private key somewhere safe').check()
  await page.getByRole('button',{name:/^Review/}).click()
  await page.getByRole('button',{name:/Check original mint status/}).click()
  await expect(page.getByText(/Existing mint status: needs_review/)).toBeVisible()
  await expect(page.getByRole('button',{name:/Mint Token/})).toBeDisabled()
  expect(launchPosts).toBe(0)
})
