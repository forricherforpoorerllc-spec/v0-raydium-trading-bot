import { test, expect } from '@playwright/test'

type SessionStatus = 'running'|'paused'|'stopping'|'completed'
function makeSession(status:SessionStatus='running') {
  return {
    id:'dashboard-control-qa',fileName:'dashboard-control-qa_session.json',
    token:'Dashboard Connection QA',symbol:'DCQA',
    tokenAddress:'So11111111111111111111111111111111111111112',
    strategy:'INCREASE_HOLDERS',status,walletCount:2,
    lap:1,buys:1,sells:1,totalVolumeSol:0.02,
    adminWallet:'11111111111111111111111111111111',
    startedAt:'2026-12-15T01:00:00Z',timestamp:'2026-12-15T01:00:00Z',
  }
}
function mockEvents(page: any) {
  return page.addInitScript(() => {
    const w=window as any
    // The existing recovery-code overlay is intentionally tested separately;
    // do not let first-visit onboarding obscure the session control buttons.
    w.localStorage.setItem('rv:recovery-seen','1')
    w.__dashboardStreams=[]
    w.EventSource=class {
      url:string
      closed=false
      onmessage:((event:any)=>void)|null=null
      onopen:((event:any)=>void)|null=null
      onerror:((event:any)=>void)|null=null
      constructor(url:string){this.url=url;w.__dashboardStreams.push(this)}
      close(){this.closed=true}
    }
  })
}

test('Sessions buttons use the existing API once and show server-confirmed state',async({page})=>{
  await mockEvents(page)
  let status:SessionStatus='running',pausePosts=0
  await page.route('**/api/sessions',async route=>{
    await route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:[makeSession(status)]})})
  })
  await page.route('**/api/sessions/dashboard-control-qa/wallets',async route=>{
    await route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:[]})})
  })
  await page.route('**/api/sessions/dashboard-control-qa/pause',async route=>{
    pausePosts++
    await new Promise(r=>setTimeout(r,100))
    status='paused'
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true})})
  })
  await page.goto('/dashboard/sessions')
  await expect(page.getByText('Dashboard Connection QA')).toBeVisible()
  await expect(page.getByText('Holders',{exact:true})).toBeVisible()
  const pause=page.getByTitle('Pause (Ctrl+S in CLI)')
  await expect(pause).toBeEnabled()
  await pause.click()
  await expect(page.getByText('paused',{exact:true})).toBeVisible()
  expect(pausePosts).toBe(1)
  // A single owner-wide status stream + the expanded active card's scoped feed.
  const streams=await page.evaluate(()=>(window as any).__dashboardStreams
    .filter((x:any)=>!x.closed).map((x:any)=>x.url))
  expect(streams.some((url:string)=>url==='/api/sessions/events')).toBe(true)
  expect(streams.some((url:string)=>url.endsWith('?session=dashboard-control-qa'))).toBe(true)
})

test('live worker status updates the dashboard without waiting for 30s polling',async({page})=>{
  await mockEvents(page)
  let status:SessionStatus='running'
  let requests=0
  await page.route('**/api/sessions',async route=>{
    requests++
    await route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:[makeSession(status)]})})
  })
  await page.route('**/api/sessions/dashboard-control-qa/wallets',async route=>{
    await route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:[]})})
  })
  await page.goto('/dashboard/sessions')
  await expect(page.getByText('running',{exact:true})).toBeVisible()
  status='paused'
  await page.evaluate(()=>{
    const owner=(window as any).__dashboardStreams.find(
      (x:any)=>x.url==='/api/sessions/events' && !x.closed)
    if(!owner)throw Error('OWNER_STATUS_STREAM_NOT_CONNECTED')
    owner.onmessage({data:JSON.stringify({
      kind:'status',data:{status:'paused',sessionId:'dashboard-control-qa'},
      ts:Date.now()
    })})
  })
  await expect(page.getByText('paused',{exact:true})).toBeVisible()
  expect(requests).toBeGreaterThanOrEqual(2)
})

test('dashboard API outage cannot masquerade as a fresh empty account',async({page})=>{
  await mockEvents(page)
  await page.route('**/api/sessions',async route=>{
    await route.fulfill({status:503,contentType:'application/json',
      body:JSON.stringify({ok:false,error:'Connection unavailable'})})
  })
  await page.goto('/dashboard')
  await expect(page.getByRole('alert').filter({hasText:'Sessions could not be verified'})).toBeVisible()
  await expect(page.getByText('Welcome to the Solana Volume Bot Dashboard')).toHaveCount(0)
  await expect(page.getByRole('button',{name:'Retry'})).toBeVisible()
})

test('Wallets session switching never displays prior session balances',async({page})=>{
  await mockEvents(page)
  const first=makeSession('completed')
  const second={...makeSession('completed'),id:'dashboard-control-qa-b',
    fileName:'dashboard-control-qa-b_session.json',token:'Second Wallet QA'}
  await page.route('**/api/sessions',async route=>{
    await route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:[first,second]})})
  })
  let releaseSecond:()=>void=()=>{}
  const secondPending=new Promise<void>(resolve=>{releaseSecond=resolve})
  await page.route('**/api/sessions/dashboard-control-qa/wallets',async route=>{
    await route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:[{
        address:'11111111111111111111111111111111',number:1,
        role:'admin',sol:2,tokens:0,tokenSymbol:'DCQA',txCount:0
      }]})})
  })
  await page.route('**/api/sessions/dashboard-control-qa-b/wallets',async route=>{
    await secondPending
    await route.fulfill({status:200,contentType:'application/json',body:
      JSON.stringify({ok:true,data:[]})})
  })
  await page.goto('/dashboard/wallets')
  await expect(page.getByText('2.0000').first()).toBeVisible()
  await page.getByRole('button',{name:'Second Wallet QA'}).click()
  await expect(page.getByText('2.0000')).toHaveCount(0)
  releaseSecond()
  await expect(page.getByText('No wallets found for this session.')).toBeVisible()
})
