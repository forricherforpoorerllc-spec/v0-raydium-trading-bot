import { test, expect, Page } from '@playwright/test'
import * as fs from 'fs'
import * as path from 'path'

const sessionId='ui-dashboard-preview'
const mint='So11111111111111111111111111111111111111112'
const session={
  id:sessionId,fileName:sessionId+'_session.json',token:'UI Preview Token',
  symbol:'UIP',tokenAddress:mint,strategy:'INCREASE_MAKERS_VOLUME',
  status:'running',walletCount:20,lap:4,buys:148,sells:132,
  totalVolumeSol:0,adminWallet:'AdminOnlyUI1234567890',
  startedAt:'2026-12-16T12:00:00.000Z',timestamp:'2026-12-16T12:00:00.000Z',
}
async function mockSession(page: Page) {
  const clockStart = Date.now()
  const topUp = {
    enabled: true, maxSessionSol: 0.5, targetWalletSol: 0.04925,
    refillBelowSol: 0.009975, refillToSol: 0.04925,
    fundedSol: 0.025, reservedSol: 0.025, unresolvedCount: 0,
    lastSuccess: { kind: 'refilled', wallet: 5, amountSol: 0.025,
      message: 'Wallet 5 refilled with 0.0250 SOL', ts: Date.now() },
    lastIssue: null,
  }
  await page.addInitScript(() => localStorage.setItem('rv:recovery-seen','1'))
  // This fixture is a real Next.js render with mocked read-only session data.
  // It never creates a session, signs a transaction, or broadcasts to Solana.
  await page.route('**/api/sessions',route=>route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify({ok:true,data:[session]}),
  }))
  await page.route('**/api/sessions/'+sessionId,route=>route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify({ok:true,data:{
      ...session,poolInfo:{poolId:mint,poolType:'CPMM',baseMint:mint,quoteMint:mint},
      wallets:[],elapsedTradingMs:755000+Math.max(0,Date.now()-clockStart),clockRunning:true,clockAsOfMs:Date.now(),
      currentProgress:{stage:'trading',lap:4},autoTopUp:topUp,
      lastCompletedLap:{lap:3,totalSolCollected:0.8421,totalTokensCollected:8420,ts:Date.now()-60000},
    }}),
  }))
  await page.route('**/api/sessions/'+sessionId+'/auto-top-up',route=>{
    if(route.request().method()==='POST'){
      const body=route.request().postDataJSON()
      topUp.enabled=body.enabled
      topUp.maxSessionSol=body.maxSessionSol
      if (body.refillBelowSol !== undefined) topUp.refillBelowSol=body.refillBelowSol
      if (body.refillToSol !== undefined) {
        topUp.refillToSol=body.refillToSol
        topUp.targetWalletSol=body.refillToSol
      }
    }
    return route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:topUp})})
  })
  await page.route('**/api/sessions/'+sessionId+'/wallets',route=>route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify({ok:true,data:[
      {number:0,address:'AdminOnlyUI1234567890',role:'admin',sol:0.5932,tokens:0,tokenSymbol:'UIP',txCount:0},
      ...Array.from({length:20},(_,i)=>({
        number:i+1,address:'UIOnlyWallet'+String(i+1).padStart(3,'0'),role:'trading',
        sol:0.0123,tokens:1250,tokenSymbol:'UIP',txCount:3,
      })),
    ]}),
  }))
  await page.route('**/api/sessions/events?session=*',route=>route.fulfill({status:204,body:''}))
  // A third-party chart cannot be made deterministic in a CI screenshot.
  // Its iframe is retained; do not show synthetic market data as real.
  await page.route('https://dexscreener.com/**',route=>route.fulfill({
    status:200,contentType:'text/html',
    body:'<html><body style="background:#101318;color:#8c97a4;font-family:Arial;display:flex;align-items:center;justify-content:center;height:100%;margin:0"><div style="text-align:center"><b>DexScreener iframe</b><p>External market data omitted from QA screenshot</p></div></body></html>',
  }))
  return topUp
}

test('real volume dashboard renders verified activity, timer and wallet controls on desktop and phones',async({page})=>{
  test.setTimeout(80_000)
  fs.mkdirSync('artifacts',{recursive:true})
  const topUp=await mockSession(page)

  await page.setViewportSize({width:1440,height:900})
  await page.goto('/dashboard/volume',{waitUntil:'domcontentloaded'})
  // Preview screenshots should not include Next.js dev-only indicator overlays.
  await page.addStyleTag({content:'nextjs-portal { display: none !important }'})
  await expect(page.getByText('Session Time')).toBeVisible({timeout:30000})
  await expect(page.getByText(/Lap 3 completed/)).toBeVisible()
  await expect(page.getByText(/Collected 0.8421 SOL/)).toBeVisible()
  await expect(page.getByText('Admin SOL', {exact:true})).toBeVisible()
  await expect(page.getByText('Auto Top-Up', {exact:true})).toBeVisible()
  await expect(page.getByText('Refill below (SOL)')).toBeVisible()
  await expect(page.getByText('Refill to (SOL)')).toBeVisible()
  await expect(page.getByText('Total refill budget (SOL)')).toBeVisible()
  await expect(page.getByText(/The total budget covers all wallets and includes the 1.5% funding fee/)).toBeVisible()
  await expect(page.getByText(/Wallet 5 refilled with 0.0250 SOL/)).toBeVisible()
  const cards=page.getByTestId('session-stat-card')
  await expect(cards).toHaveCount(4)
  const metricLayout=await cards.evaluateAll(elements=>elements.map(card=>{
    const label=card.querySelector('[data-testid="session-stat-label"]')!
    const value=card.querySelector('[data-testid="session-stat-value"]')!
    const top=card.getBoundingClientRect().top
    return {
      labelOffset:Math.round(label.getBoundingClientRect().top-top),
      valueOffset:Math.round(value.getBoundingClientRect().top-top),
      fontSize:getComputedStyle(value).fontSize,
      height:Math.round(card.getBoundingClientRect().height),
    }
  }))
  expect(new Set(metricLayout.map(x=>x.labelOffset)).size).toBe(1)
  expect(new Set(metricLayout.map(x=>x.valueOffset)).size).toBe(1)
  expect(new Set(metricLayout.map(x=>x.fontSize)).size).toBe(1)
  expect(new Set(metricLayout.map(x=>x.height)).size).toBe(1)
  const toggle=page.getByRole('switch',{name:'ON'})
  await expect(toggle).toHaveAttribute('aria-checked','true')
  await toggle.click()
  await expect(page.getByRole('switch',{name:'OFF'})).toHaveAttribute('aria-checked','false')
  await page.getByRole('switch',{name:'OFF'}).click()
  await page.getByLabel('Refill trigger available buy SOL').fill('0.007')
  await page.getByLabel('Target spendable wallet SOL after refill').fill('0.05')
  await page.getByLabel('Combined Auto-refill budget for all wallets in this session').fill('0.65')
  await page.getByRole('button',{name:'Save settings',exact:true}).click()
  await expect(page.getByText(/0.0250 \/ 0.65 SOL allocated/)).toBeVisible()
  expect(topUp.refillBelowSol).toBe(0.007)
  expect(topUp.refillToSol).toBe(0.05)
  expect(topUp.maxSessionSol).toBe(0.65)
  // Both refill controls start at the same vertical baseline on desktop.
  const inputsAligned = await page.evaluate(() => {
    const below = document.querySelector('#auto-top-up-trigger')!
    const target = document.querySelector('#auto-top-up-target')!
    return Math.abs(below.getBoundingClientRect().top - target.getBoundingClientRect().top) < 2
  })
  expect(inputsAligned).toBe(true)
  await expect(page.getByText('Volume trend')).toHaveCount(0)
  await page.screenshot({path:'artifacts/volume-dashboard-desktop.png',fullPage:true})
  const walletsToggle=page.getByRole('button',{name:/Wallet Balances & Actions/})
  await walletsToggle.click()
  await expect(page.getByText('Below refill trigger').first()).toBeVisible()
  await walletsToggle.locator('xpath=..').screenshot({
    path:'artifacts/volume-dashboard-trigger-wallets.png',
  })
  await walletsToggle.click()
  const before=await page.locator('[aria-label="Session elapsed time"]').textContent()
  expect(before).toMatch(/^\d+:\d\d(?::\d\d)?$/)
  await expect.poll(async()=>page.locator('[aria-label="Session elapsed time"]').textContent(),
    {timeout:7000,intervals:[500,750,1000]}).not.toBe(before)

  await page.setViewportSize({width:390,height:844})
  await page.waitForTimeout(400)
  await expect(page.getByText('Session Time')).toBeVisible()
  await expect(page.getByText('Admin SOL', {exact:true})).toBeVisible()
  const mobileLayout=await cards.evaluateAll(elements=>elements.map(card=>{
    const value=card.querySelector('[data-testid="session-stat-value"]')!
    return {
      top:Math.round(value.getBoundingClientRect().top-card.getBoundingClientRect().top),
      size:getComputedStyle(value).fontSize,
    }
  }))
  expect(new Set(mobileLayout.map(x=>x.top)).size).toBe(1)
  expect(new Set(mobileLayout.map(x=>x.size)).size).toBe(1)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2)).toBe(true)
  await page.screenshot({path:'artifacts/volume-dashboard-mobile.png',fullPage:true})
  // On phones the Auto Top-Up card sits below the chart and stat cards.
  // Capture it directly so the label and actual controls are reviewable.
  await page.getByText('Auto Top-Up',{exact:true}).scrollIntoViewIfNeeded()
  await expect(page.getByText('Refill to (SOL)')).toBeInViewport()
  await page.getByText('Auto Top-Up',{exact:true}).locator('xpath=../../..').screenshot({
    path:'artifacts/volume-dashboard-mobile-auto-top-up.png',
  })

  await page.setViewportSize({width:320,height:720})
  await page.waitForTimeout(400)
  // Balance stays readable on narrow phones; never break the SOL amount into two rows.
  await expect(page.getByText('0.5932 SOL', {exact:true})).toHaveCSS('white-space','nowrap')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2)).toBe(true)
  await page.getByText('Admin SOL', {exact:true}).locator('xpath=../..').screenshot({
    path:'artifacts/volume-dashboard-small-phone-balance.png',
  })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({path:'artifacts/volume-dashboard-small-phone.png',fullPage:true})
})
