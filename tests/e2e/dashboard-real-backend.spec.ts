/**
 * REAL dashboard-to-backend browser acceptance.
 * Never intercept an HTTP route, replace EventSource or mock the session
 * manager. Every assertion crosses the running Next.js HTTP handlers and
 * persists an actual isolated session/settings record. DRY_RUN=true disables
 * funded transfers; worker lifecycle uses a REAL spawned OS child.
 */
import { test, expect, type Page, type Browser } from '@playwright/test'
import { Keypair } from '@solana/web3.js'

test.setTimeout(160_000)

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('rv:recovery-seen','1'))
})

async function createRealSession(page:Page,name:string,strategy='INCREASE_VOLUME_ONLY') {
  const address=Keypair.generate().publicKey.toBase58()
  const response=await page.request.post('/api/sessions',{
    data:{
      tokenAddress:address,tokenName:name,tokenSymbol:'DBQA',
      strategy,walletCount:2,adminKeyMode:'generate',
      solToDistribute:0,poolInfo:null
    }
  })
  expect(response.status(),await response.text()).toBe(201)
  const body=await response.json()
  expect(body.ok).toBe(true)
  expect(typeof body.data.sessionId).toBe('string')
  expect(body.data.wallets).toHaveLength(2)
  expect(JSON.stringify(body)).not.toContain('privateKey')
  return body.data.sessionId as string
}

async function readStatus(page:Page,id:string) {
  const response=await page.request.get('/api/sessions/'+encodeURIComponent(id))
  expect(response.status()).toBe(200)
  const body=await response.json()
  return body.data.status as string
}

test('real browser identity -> POST saved session -> GET -> Sessions and Overview UI -> separate owner is denied',async({page,browser})=>{
  await page.goto('/dashboard/sessions')
  const initial=await page.request.get('/api/sessions')
  expect(initial.status()).toBe(200)
  const name='ConnectedBackend'+Date.now().toString().slice(-7)
  const id=await createRealSession(page,name,'INCREASE_HOLDERS')
  const listing=await (await page.request.get('/api/sessions')).json()
  expect(listing.data.some((s:any)=>s.id===id && s.status==='idle' && s.walletCount===2)).toBe(true)
  const detail=await (await page.request.get('/api/sessions/'+encodeURIComponent(id))).json()
  expect(detail.data.adminWallet).toBeTruthy()
  expect(detail.data.wallets).toHaveLength(3) // admin + 2 traders
  expect(JSON.stringify(detail)).not.toContain('privateKey')
  await page.reload()
  await expect(page.getByText(name,{exact:true})).toBeVisible()
  await page.goto('/dashboard')
  await expect(page.getByText(name,{exact:true})).toBeVisible()
  const other=await browser.newContext()
  try{
    const stranger=await other.newPage()
    await stranger.goto('/dashboard/sessions')
    const otherList=await (await stranger.request.get('/api/sessions')).json()
    expect(otherList.data.some((s:any)=>s.id===id)).toBe(false)
    const forbidden=await stranger.request.get('/api/sessions/'+encodeURIComponent(id))
    expect(forbidden.status()).toBe(404)
  }finally{await other.close()}
})

test('actual Settings UI Save -> backend persisted setting GET -> reload UI and verify value',async({page})=>{
  await page.goto('/dashboard/settings')
  await expect(page.getByRole('button',{name:'Save Configuration'})).toBeVisible()
  // Pick an existing profile through the rendered dashboard, not via API.
  await page.getByRole('button',{name:/Conservative/}).click()
  await expect(page.getByText('Unsaved changes')).toBeVisible()
  await page.getByRole('button',{name:'Save Configuration'}).click()
  await expect(page.getByRole('button',{name:'Saved',exact:true})).toBeVisible()
  const saved=await page.request.get('/api/settings')
  expect(saved.status()).toBe(200)
  const json=await saved.json()
  expect(json.data.minPercentage).toBe('3')
  expect(json.data.maxPercentage).toBe('10')
  expect(json.data.maxRetries).toBe('20')
  await page.reload()
  await expect(page.getByRole('button',{name:'Save Configuration'})).toBeVisible()
  expect((await (await page.request.get('/api/settings')).json()).data.minPercentage).toBe('3')
})

test('real session Pause/Resume/Stop API cannot falsely acknowledge idle worker; browser shows backend states',async({page})=>{
  await page.goto('/dashboard/sessions')
  const name='IdleWorker'+Date.now().toString().slice(-7)
  const id=await createRealSession(page,name)
  await page.reload()
  await expect(page.getByText(name,{exact:true})).toBeVisible()
  const pause=await page.request.post('/api/sessions/'+encodeURIComponent(id)+'/pause')
  expect(pause.ok()).toBe(false)
  expect((await pause.json()).error).toContain('SESSION_PAUSE_REQUIRES_LIVE_CHILD')
  const resume=await page.request.post('/api/sessions/'+encodeURIComponent(id)+'/resume')
  expect(resume.ok()).toBe(false)
  expect((await resume.json()).error).toContain('SESSION_RESUME_REQUIRES_PAUSED_CHILD')
  const sell=await page.request.post('/api/sessions/'+encodeURIComponent(id)+'/sell-all')
  expect(sell.status()).toBe(409)
  expect((await sell.json()).error).toContain('SELL_ALL_REQUIRES_ACTIVE')
  const wallets=await page.request.post('/api/sessions/'+encodeURIComponent(id)+'/wallets',{
    data:{action:'distribute'}
  })
  expect(wallets.status()).toBe(409)
  expect((await wallets.json()).error).toContain('DRY_RUN_CUSTODY_BROADCAST_DISABLED')
  expect(await readStatus(page,id)).toBe('idle')
})

test('real Sessions button -> HTTP start -> spawned worker PID -> SSE status -> UI pause/resume/stop',async({page})=>{
  await page.goto('/dashboard/sessions')
  const name='RealWorker'+Date.now().toString().slice(-7)
  const id=await createRealSession(page,name)
  await page.reload()
  await expect(page.getByText(name,{exact:true})).toBeVisible()
  const card=page.locator('div.rounded-lg.border.bg-card.overflow-hidden')
    .filter({has:page.getByText(name,{exact:true})}).first()
  await card.getByTitle('Restart from checkpoint').click()
  const [request]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/sessions/'+id+'/start') && r.request().method()==='POST'),
    card.getByRole('button',{name:/Fresh Start/}).click()
  ])
  expect(request.status(),await request.text()).toBe(202)
  const ack=await request.json()
  expect(ack.data.ready).toBe(false)
  await expect.poll(async()=>readStatus(page,id),{timeout:55_000,intervals:[500,1000,2000]}).toBe('running')
  await expect(card.getByTitle('Pause (Ctrl+S in CLI)')).toBeVisible({timeout:15_000})
  const [pausedRequest]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/sessions/'+id+'/pause') && r.request().method()==='POST'),
    card.getByTitle('Pause (Ctrl+S in CLI)').click()
  ])
  expect(pausedRequest.status()).toBe(200)
  await expect.poll(async()=>readStatus(page,id),{timeout:15_000}).toBe('paused')
  await expect(card.getByTitle('Resume')).toBeVisible()
  const [resumedRequest]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/sessions/'+id+'/resume') && r.request().method()==='POST'),
    card.getByTitle('Resume').click()
  ])
  expect(resumedRequest.status()).toBe(200)
  await expect.poll(async()=>readStatus(page,id),{timeout:15_000}).toBe('running')
  await expect(card.getByTitle('Stop session')).toBeVisible()
  const [stoppedRequest]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/sessions/'+id+'/stop') && r.request().method()==='POST'),
    card.getByTitle('Stop session').click()
  ])
  expect(stoppedRequest.status()).toBe(200)
  await expect.poll(async()=>readStatus(page,id),{timeout:55_000}).toMatch(/completed|error/)
  // A worker exit is not proof of custody settlement. The dashboard must
  // report whichever end state the real worker did provide.
  const finalStatus=await readStatus(page,id)
  await expect(card.getByText(finalStatus,{exact:true})).toBeVisible({timeout:15_000})
})

test('real Volume cockpit controls a spawned worker across actual API, SSE and server statuses',async({page})=>{
  await page.goto('/dashboard/sessions')
  const name='LiveCockpitQA'+Date.now().toString().slice(-7)
  const id=await createRealSession(page,name)
  await page.reload()
  const card=page.locator('div.rounded-lg.border.bg-card.overflow-hidden')
    .filter({has:page.getByText(name,{exact:true})}).first()
  await card.getByTitle('Restart from checkpoint').click()
  const [starting]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/sessions/'+id+'/start') && r.request().method()==='POST'),
    card.getByRole('button',{name:/Fresh Start/}).click(),
  ])
  expect(starting.status(),await starting.text()).toBe(202)
  await expect.poll(()=>readStatus(page,id),{timeout:55_000}).toBe('running')
  await page.goto('/dashboard/volume')
  await expect(page.getByText(name,{exact:true}).first()).toBeVisible({timeout:20_000})
  // The Volume cockpit must be attached to the saved original session, not
  // create a second session or merely display a UI-only "running" badge.
  const cockpit=page.getByText('Controls',{exact:true}).locator('..').first()
  const [pause]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/sessions/'+id+'/pause') && r.request().method()==='POST'),
    cockpit.getByRole('button',{name:'Pause'}).click()
  ])
  expect(pause.status(),await pause.text()).toBe(200)
  await expect.poll(()=>readStatus(page,id),{timeout:15_000}).toBe('paused')
  // Once the real worker is paused, the cockpit must release its command
  // loading state and enable Resume. Fail quickly with useful UI evidence.
  await expect(cockpit.getByRole('button',{name:'Resume'})).toBeEnabled({timeout:15_000})
  const [resume]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/sessions/'+id+'/resume') && r.request().method()==='POST'),
    cockpit.getByRole('button',{name:'Resume'}).click()
  ])
  expect(resume.status(),await resume.text()).toBe(200)
  await expect.poll(()=>readStatus(page,id),{timeout:15_000}).toBe('running')
  await expect(cockpit.getByRole('button',{name:'Stop'})).toBeEnabled({timeout:15_000})
  const [stop]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/sessions/'+id+'/stop') && r.request().method()==='POST'),
    cockpit.getByRole('button',{name:'Stop'}).click()
  ])
  expect(stop.status(),await stop.text()).toBe(200)
  await expect.poll(()=>readStatus(page,id),{timeout:55_000}).toMatch(/completed|error/)
  const post=await (await page.request.get('/api/sessions')).json()
  expect(post.data.filter((s:any)=>s.id===id)).toHaveLength(1)
})

test('Jito switch in existing Settings UI saves and reloads actual backend delivery choice',async({page})=>{
  await page.goto('/dashboard/settings')
  await page.getByRole('button',{name:/Jito Delivery/}).click()
  const toggle=page.getByRole('switch',{name:'Use Jito bundles'})
  await expect(toggle).toHaveAttribute('aria-checked','false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked','true')
  await page.getByRole('button',{name:'Save Configuration'}).click()
  await expect.poll(async()=>(
    await (await page.request.get('/api/settings')).json()
  ).data.JITO_ENABLED,{timeout:10_000}).toBe('true')
  await page.reload()
  await page.getByRole('button',{name:/Jito Delivery/}).click()
  await expect(page.getByRole('switch',{name:'Use Jito bundles'}))
    .toHaveAttribute('aria-checked','true')
  await page.getByRole('switch',{name:'Use Jito bundles'}).click()
  await page.getByRole('button',{name:'Save Configuration'}).click()
  await expect.poll(async()=>(
    await (await page.request.get('/api/settings')).json()
  ).data.JITO_ENABLED,{timeout:10_000}).toBe('false')
})

test('actual browser on mobile preserves current dashboard layout and controls',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto('/dashboard/sessions')
  const name='MobileRealQA'+Date.now().toString().slice(-7)
  await createRealSession(page,name)
  await page.reload()
  await expect(page.getByText(name,{exact:true})).toBeVisible()
  const dimensions=await page.evaluate(()=>({
    documentWidth:document.documentElement.scrollWidth,windowWidth:window.innerWidth,
  }))
  expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.windowWidth+2)
  await page.screenshot({path:'test-results/dashboard-real-mobile.png',fullPage:true})
  await page.setViewportSize({width:1440,height:900})
  await page.screenshot({path:'test-results/dashboard-real-desktop.png',fullPage:true})
})

test('real owner-console login connects to authenticated users endpoint',async({page})=>{
  const ownerPath='/test-admin-console-path'
  await page.goto(ownerPath)
  await expect(page.getByRole('button',{name:'Enter'})).toBeVisible()
  const input=page.locator('input').first()
  await input.fill('raydiumPump-test-admin-token-12345')
  await page.getByRole('button',{name:'Enter'}).click()
  const users=await page.request.get('/api/admin/users',{
    headers:{'X-Owner-Token':'raydiumPump-test-admin-token-12345'}
  })
  expect(users.status(),await users.text()).toBe(200)
  const body=await users.json()
  expect(body.ok).toBe(true)
  expect(Array.isArray(body.data)).toBe(true)
})
