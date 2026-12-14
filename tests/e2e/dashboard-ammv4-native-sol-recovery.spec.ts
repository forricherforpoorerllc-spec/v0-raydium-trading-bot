import {test,expect} from '@playwright/test'
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'

const mint=Keypair.generate().publicKey.toBase58()

test('Create Pool & Snipe submits AMM v4 native SOL request exactly once and preserves pending recovery',async({page})=>{
  let posts=0
  let submitted:any
  await page.route('**/api/wallet/preflight',async route=>{
    await route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:{
        address:Keypair.generate().publicKey.toBase58(),
        balanceSol:500,requiredSol:4,sufficient:true,
      }})})
  })
  await page.route('**/api/launch?requestId=*',async route=>{
    await route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:{
        recoveryId:new URL(route.request().url()).searchParams.get('requestId'),
        state:'needs_review',retryBlocked:true,
        chainCheck:{creationProven:false,reason:'Same-slot original bundle not yet verified'},
      }})})
  })
  await page.route('**/api/launch',async route=>{
    if(route.request().method()!=='POST')throw Error('Unexpected non-POST launch request')
    posts++
    submitted=route.request().postDataJSON()
    await route.fulfill({status:202,contentType:'application/json',
      body:JSON.stringify({ok:false,pending:true,retryBlocked:true,
        error:'Original signed Jito bundle has not been verified. Do not resubmit.',
        data:{recoveryId:submitted.requestId,bundleStatus:'failed'},
      })})
  })

  await page.goto('/dashboard/create-pool')
  const onboarding=page.getByRole('button',{name:/I.ve saved it/i})
  if(await onboarding.isVisible())await onboarding.click()
  await page.getByRole('button',{name:/Create Pool & Snipe/}).click()
  await expect(page.getByText(/native SOL wrapped automatically/i)).toBeVisible()
  await page.getByPlaceholder('Token mint address').fill(mint)
  await page.getByRole('button',{name:'Next',exact:true}).click()

  await expect(page.getByText('Snipe Wallets',{exact:true})).toBeVisible()
  await expect(page.getByRole('checkbox',{name:'Burn LP tokens after pool creation'})).toHaveCount(0)
  await page.getByRole('button',{name:'2',exact:true}).click()
  await page.getByPlaceholder('Base58 private key')
    .fill(bs58.encode(Keypair.generate().secretKey))
  await page.getByRole('button',{name:'Review',exact:true}).click()

  await expect(page.getByText(/2 × 0.10 SOL \(native SOL automatically wrapped\)/)).toBeVisible()
  await page.getByRole('button',{name:'Create Pool & Buy (Jito)'}).click()
  await expect.poll(()=>posts).toBe(1)
  expect(submitted).toMatchObject({
    mode:'raydium',existingMintAddress:mint,createPool:true,
    snipeCount:2,snipeSolPerWallet:0.1,
    startTrading:false,burnLp:false,
    revokeMint:false,revokeFreeze:false,tokenStandard:'spl',
    jitoTipLamports:100000,
  })
  expect(submitted.requestId).toMatch(/^[a-f0-9-]{36}$/)
  expect(submitted).not.toHaveProperty('wsolAccount')
  await expect(page.getByText(/Original recovery reference:/i)).toBeVisible()
  await expect(page.getByText(/Do not resubmit/)).toBeVisible()
  await page.getByRole('button',{name:'Check pool status'}).click()
  await expect(page.getByText(/Original pool attempt: needs_review/)).toBeVisible()
  expect(posts).toBe(1)
  await expect(page.getByText('Pool Deployed',{exact:true})).toHaveCount(0)
})
