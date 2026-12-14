import {test,expect} from '@playwright/test'
import {Keypair} from '@solana/web3.js'

/** Restored browser sessions must reconcile the ORIGINAL pool/buyer receipts.
 * Only GET requests are intercepted; no signed POST, mainnet spend or Jito send.
 */
const mint=Keypair.generate().publicKey.toBase58()
const pool=Keypair.generate().publicKey.toBase58()
const id='4f58be3c-d92e-4a7a-9971-a83cf5cc3b92'

async function mockFinalizedStatus(page:any){
  let reads=0,posts=0
  await page.route('**/api/launch?requestId=*',async(route:any)=>{
    reads++
    const requested=new URL(route.request().url()).searchParams.get('requestId')
    expect(requested).toBe(id)
    expect(route.request().method()).toBe('GET')
    await route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:{
        operation:'raydium-amm-v4',state:'confirmed',
        recoveryId:id,mintAddress:mint,poolId:pool,
        snipeCount:2,bundleId:'finalized-original-qa',
        platformFeeStatus:'confirmed',retryBlocked:false,
        note:'Original pool, initial buys and platform fee finalized.',
      }})})
  })
  await page.route('**/api/launch',async(route:any)=>{
    posts++
    await route.fulfill({status:500,contentType:'application/json',
      body:JSON.stringify({ok:false,error:'POST forbidden in recovery test'})})
  })
  return {reads:()=>reads,posts:()=>posts}
}

test('pool wizard recovers a finalized AMM v4 creation automatically after reload with zero replays',async({page})=>{
  const hits=await mockFinalizedStatus(page)
  await page.addInitScript(value=>{
    sessionStorage.setItem('raydium-pool-current-id',value)
  },id)
  await page.goto('/dashboard/create-pool')
  await expect(page.getByText('Pool Deployed',{exact:true})).toBeVisible({timeout:15_000})
  expect(hits.reads()).toBeGreaterThan(0)
  expect(hits.posts()).toBe(0)
  await expect(page.getByText(/Finalizing your pool and initial buys/)).toHaveCount(0)
  const retained=await page.evaluate(()=>sessionStorage.getItem('raydium-pool-current-id'))
  expect(retained).toBeNull()
})

test('general Raydium launcher recovers same finalized pool+buys from saved browser ID',async({page})=>{
  const hits=await mockFinalizedStatus(page)
  await page.addInitScript(value=>{
    sessionStorage.setItem('general-launch-current-id',value)
    sessionStorage.setItem('general-launch-current-ammv4','1')
  },id)
  await page.goto('/dashboard/launch')
  await expect(page.getByText('Launch Confirmed',{exact:true})).toBeVisible({timeout:15_000})
  expect(hits.reads()).toBeGreaterThan(0)
  expect(hits.posts()).toBe(0)
  expect(await page.evaluate(()=>sessionStorage.getItem('general-launch-current-id'))).toBeNull()
  expect(await page.evaluate(()=>sessionStorage.getItem('general-launch-current-ammv4'))).toBeNull()
})
