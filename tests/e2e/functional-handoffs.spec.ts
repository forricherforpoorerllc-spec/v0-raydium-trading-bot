import { test, expect, type Page } from '@playwright/test'

const tokenA='8Cj8rEZmXYMGi3xM1kB8UdcGWMw2ps26DR4en1ahuScD'
const tokenB='EidfYgAViMWNd1tCXsJ1cqKFEfSPecoiANdPFqAW2kts'
const tokenC='So11111111111111111111111111111111111111112'
const sessions=[
  {id:'qa-session-a',fileName:'qa-session-a_session.json',token:'Token Alpha',symbol:'ALPHA',
    tokenAddress:tokenA,strategy:'INCREASE_VOLUME_ONLY',status:'running',walletCount:2,
    lap:1,buys:2,sells:1,totalVolumeSol:0.5,adminWallet:tokenC,startedAt:'2026-12-14T00:00:00Z',timestamp:'2026-12-14T00:00:00Z'},
  {id:'qa-session-b',fileName:'qa-session-b_session.json',token:'Token Beta',symbol:'BETA',
    tokenAddress:tokenB,strategy:'INCREASE_MAKERS_VOLUME',status:'running',walletCount:2,
    lap:2,buys:3,sells:2,totalVolumeSol:0.9,adminWallet:tokenC,startedAt:'2026-12-14T00:00:01Z',timestamp:'2026-12-14T00:00:01Z'},
]
async function stubSessions(page:Page){
  await page.route('**/api/sessions',route=>route.fulfill({
    status:200,contentType:'application/json',body:JSON.stringify({ok:true,data:sessions}),
  }))
  await page.route('**/api/sessions/**',async route=>{
    const u=new URL(route.request().url())
    if(u.pathname==='/api/sessions/events') {
      await route.fulfill({status:200,contentType:'text/event-stream',body:''})
      return
    }
    const id=u.pathname.split('/')[3]
    const session=sessions.find(s=>s.id===id)
    if(session&&u.pathname==='/api/sessions/'+id){
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,data:session})})
      return
    }
    await route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({ok:false,error:'QA not found'})})
  })
  await page.route('**/api/token/lookup**',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({ok:true,data:{token:{address:tokenC,name:'Untraded Mint',symbol:'MINT'},
      pool:{routeEligible:false,poolEligible:false}}}),
  }))
}

test('token handoff shows the matching session, not the first unrelated running session',async({page})=>{
  await stubSessions(page)
  await page.goto('/dashboard/volume?token='+encodeURIComponent(tokenB))
  await expect(page.getByText('Token Beta',{exact:true})).toBeVisible()
  await expect(page.getByText('Token Alpha',{exact:true})).toHaveCount(0)
})

test('token with no matching active session remains in setup, rather than another token cockpit',async({page})=>{
  await stubSessions(page)
  await page.goto('/dashboard/volume?token='+encodeURIComponent(tokenC))
  await expect(page.getByText('Token Alpha',{exact:true})).toHaveCount(0)
  await expect(page.getByText('Token Beta',{exact:true})).toHaveCount(0)
  await expect(page.locator('input').filter({has:page.locator('text=no-such-child')})).toHaveCount(0)
  await expect(page.locator('input').first()).toHaveValue(tokenC)
})

test('session recovery link selects exactly the requested session',async({page})=>{
  await stubSessions(page)
  await page.goto('/dashboard/recover?session=qa-session-b')
  await expect(page.locator('select').first()).toHaveValue('qa-session-b')
  await expect(page.getByText('Session not found')).toHaveCount(0)
})
