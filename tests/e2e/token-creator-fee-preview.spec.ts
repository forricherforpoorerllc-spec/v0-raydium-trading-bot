import {test,expect} from '@playwright/test'

/** No spend: the generated wallet and balance are mocked, and /api/launch is blocked. */
for(const [standard,platformFee,fundingGuide] of [
  ['Classic SPL','0.10','0.15'],
  ['Token-2022','0.15','0.20'],
] as const){
  test(`${standard} creator shows its platform fee before minting`,async({page})=>{
    await page.addInitScript(()=>localStorage.setItem('rv:recovery-seen','1'))
    let launchCalls=0
    await page.route('**/api/launch',route=>{
      launchCalls++
      return route.abort('blockedbyclient')
    })
    await page.route('**/api/wallet/platform-generate',route=>route.fulfill({
      status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:{wallets:[{
        address:'TEST_ONLY_NOT_A_REAL_WALLET',
        privateKey:'TEST_ONLY_NOT_A_PRIVATE_KEY',
        platformProof:'v1.MOCK_NO_SPEND'
      }]}})
    }))
    await page.route('**/api/wallet/preflight',route=>route.fulfill({
      status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:{address:'TEST_ONLY_NOT_A_REAL_WALLET',balanceSol:0.25,requiredSol:0,sufficient:true}})
    }))
    await page.goto('/dashboard/create-token')
    await page.getByRole('button',{name:standard,exact:true}).click()
    await page.getByPlaceholder('My Token').fill('Mint Fee Preview')
    await page.getByPlaceholder('MYTKN').fill('MFP')
    await page.getByPlaceholder('https://...').fill('https://example.com/token.png')
    await page.getByRole('button',{name:/^Next/}).click()
    await expect(page.getByText('A temporary platform wallet will be generated.',{exact:false})).toContainText('about '+fundingGuide+' SOL')
    await page.getByLabel(/I authorize recovery of remaining assets/).check()
    await page.getByRole('button',{name:/^Generate Wallet$/}).click()
    await expect(page.getByText('Wallet Address — send about '+fundingGuide+' SOL here before minting')).toBeVisible()
    await page.getByLabel('I have saved my private key somewhere safe').check()
    await page.getByRole('button',{name:/^Review/}).click()
    await expect(page.locator('p').filter({hasText:'Platform creation fee:'})).toContainText(platformFee+' SOL')
    await expect(page.getByRole('button',{name:/Mint Token/})).toBeVisible()
    expect(launchCalls).toBe(0)
  })
}
