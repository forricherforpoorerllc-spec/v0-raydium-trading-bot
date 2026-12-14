import {test,expect} from '@playwright/test'
import {Keypair} from '@solana/web3.js'

/** Native CreateV2 read-only user-session recovery, with ALL writes captured.
 * No token mint, mainnet RPC transaction, fee or Jito bundle is submitted.
 */
const mint=Keypair.generate().publicKey.toBase58()
const curve=Keypair.generate().publicKey.toBase58()
const id='8773c4fe-f727-4fb5-a4e3-e8a7e57bfc1b'

test('Native Pump creator buy returns to confirmed original signature after a browser restart, without another launch',async({page})=>{
  let reads=0,posts=0
  await page.route('**/api/launch?requestId=*',async route=>{
    reads++
    expect(route.request().method()).toBe('GET')
    expect(new URL(route.request().url()).searchParams.get('requestId')).toBe(id)
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      ok:true,data:{
        recoveryId:id,operation:'pumpfun',platformFeeMode:'atomic-create',
        state:'confirmed',retryBlocked:false,
        mintAddress:mint,poolId:curve,bundleId:'qa-original-creator-jito',
        snipeCount:0,platformFeeStatus:'confirmed',
        note:'Original native Pump CreateV2 and creator buy verified.',
      }
    })})
  })
  await page.route('**/api/launch',async route=>{
    posts++
    await route.fulfill({status:500,contentType:'application/json',
      body:JSON.stringify({ok:false,error:'Unexpected new launch submission'})})
  })
  await page.addInitScript(value=>{
    sessionStorage.setItem('general-launch-current-id',value)
    sessionStorage.setItem('general-launch-current-nativepump','1')
  },id)
  await page.goto('/dashboard/launch')
  await expect(page.getByText('Launch Confirmed',{exact:true})).toBeVisible({timeout:15_000})
  await expect.poll(()=>reads).toBeGreaterThan(0)
  expect(posts).toBe(0)
  expect(await page.evaluate(()=>sessionStorage.getItem('general-launch-current-id'))).toBeNull()
  expect(await page.evaluate(()=>sessionStorage.getItem('general-launch-current-nativepump'))).toBeNull()
})

test('Native Pump pending receipts stay in finalizing state and never resubmit',async({page})=>{
  let reads=0,posts=0
  await page.route('**/api/launch?requestId=*',async route=>{
    reads++
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      ok:true,data:{
        recoveryId:id,operation:'pumpfun',platformFeeMode:'atomic-create',
        state:'needs_review',retryBlocked:true,mintAddress:mint,
        poolId:curve,platformFeeStatus:'needs_review',
        chainCheck:{creationProven:false,reason:'Original Jito receipts pending'},
      }
    })})
  })
  await page.route('**/api/launch',async route=>{
    posts++
    await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({
      ok:false,error:'No POST during recovery'
    })})
  })
  await page.addInitScript(value=>{
    sessionStorage.setItem('general-launch-current-id',value)
    sessionStorage.setItem('general-launch-current-nativepump','1')
  },id)
  await page.goto('/dashboard/launch')
  await expect(page.getByText(/Finalizing your Pump.fun token and creator purchase/i)).toBeVisible()
  await expect(page.getByRole('button',{name:/Finalizing original launch/})).toBeDisabled()
  await expect(page.getByText('Launch Confirmed',{exact:true})).toHaveCount(0)
  await expect.poll(()=>reads).toBeGreaterThan(0)
  expect(posts).toBe(0)
})
