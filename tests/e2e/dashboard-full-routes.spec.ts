/**
 * Actual browser -> real Next API contract checks across the entire existing
 * dashboard. NO route mocks, simulated EventSources or blockchain broadcasts.
 */
import { test, expect, type Page } from '@playwright/test'
import {Keypair} from '@solana/web3.js'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {verifyUserCookie,UID_COOKIE} from '../../lib/user'
test.setTimeout(90_000)
test.beforeEach(async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('rv:recovery-seen','1'))
})
const routes=[
  '/dashboard','/dashboard/sessions','/dashboard/volume',
  '/dashboard/new-session','/dashboard/wallets','/dashboard/recover',
  '/dashboard/settings','/dashboard/launch','/dashboard/pumpfun',
  '/dashboard/create-pool','/dashboard/create-token',
  '/dashboard/freeze','/dashboard/burn',
  '/dashboard/token2022/fees','/dashboard/token2022/metadata',
]
for(const route of routes){
  test('page loads real Next app without crashed interface: '+route,async({page})=>{
    const errors:string[]=[]
    page.on('pageerror',e=>errors.push(String(e.message)))
    const res=await page.goto(route,{waitUntil:'domcontentloaded'})
    expect(res?.status()).toBe(200)
    await expect(page.locator('body')).toBeVisible()
    await expect(page.getByText('Application error: a client-side exception has occurred')).toHaveCount(0)
    await expect(page.getByText('This page could not be found')).toHaveCount(0)
    expect(errors).toEqual([])
  })
}

async function savedSession(page:Page) {
  const token=Keypair.generate().publicKey.toBase58()
  const response=await page.request.post('/api/sessions',{data:{
    tokenAddress:token,tokenName:'FullDashboardRecoveryQA',
    tokenSymbol:'QA',walletCount:1,adminKeyMode:'generate',
    strategy:'INCREASE_VOLUME_ONLY',solToDistribute:0,poolInfo:null
  }})
  expect(response.status(),await response.text()).toBe(201)
  return (await response.json()).data.sessionId as string
}

test('Settings ALL alerts OFF -> saved worker config -> reload stays OFF',async({page})=>{
  await page.goto('/dashboard/settings')
  await page.getByRole('button',{name:'Alerts',exact:true}).click()
  const labels=[
    'Crash / runtime errors','Whale detection / holder threshold',
    'P&L and lap summaries','Session state changes'
  ]
  for(const label of labels) {
    const checkbox=page.getByLabel(label,{exact:true})
    await expect(checkbox).toBeVisible()
    await checkbox.uncheck()
  }
  await page.getByRole('button',{name:'Save Configuration'}).click()
  await expect.poll(async()=>(
    await (await page.request.get('/api/settings')).json()
  ).data.ALERT_TYPES).toBe('')
  await page.reload()
  await page.getByRole('button',{name:'Alerts',exact:true}).click()
  for(const label of labels)await expect(page.getByLabel(label,{exact:true})).not.toBeChecked()
})

test('Recovery UI cannot report completed custody when the actual server sent zero transactions',async({page})=>{
  await page.goto('/dashboard/sessions')
  const id=await savedSession(page)
  // Confirm the exact server-side session is in the owner's real listing
  // BEFORE testing the browser. This distinguishes a custody UI defect from
  // session ownership, expiry and Next middleware cookie propagation.
  const sessionFile=path.join('/tmp/raydiumPump-test-sessions',id+'_session.json')
  const saved=fs.existsSync(sessionFile)
    ?JSON.parse(fs.readFileSync(sessionFile,'utf8')):null
  const cookies=await page.context().cookies()
  const sessionCookie=cookies.find(c=>c.name===UID_COOKIE)
  const cookieOwner=verifyUserCookie(sessionCookie?.value)
  const serverList=await page.request.get('/api/sessions')
  const inventory=await serverList.json()
  console.log('QA_RECOVERY_OWNER_LIST_DIAGNOSTIC='+JSON.stringify({
    createdSessionFileExists:!!saved,
    fileOwnerMatchesBrowserCookie:!!saved&&!!cookieOwner&&saved.userId===cookieOwner,
    cookieValid:!!cookieOwner,
    fileWalletCount:saved?.wallets?.length??null,
    sessionFilename:id+'_session.json',
    responseStatus:serverList.status(),
    serverListedIds:(inventory.data||[]).map((x:{id:string})=>x.id)
  }))
  expect(serverList.status(),'owner sessions HTTP '+JSON.stringify(inventory)).toBe(200)
  expect(inventory.ok).toBe(true)
  expect((inventory.data as Array<{id:string}>).map(row=>row.id),
    'new session must be visible to the SAME owner').toContain(id)
  await page.goto('/dashboard/recover?session='+encodeURIComponent(id))
  const selector=page.locator('select').first()
  await expect(selector,'recovery must retain requested original owner session').toHaveValue(id,{timeout:15000})
  const close=page.getByRole('button',{name:'Close Empty Accounts & Recover SOL'})
  await expect(close).toBeVisible({timeout:15000})
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/sessions/'+id+'/close')&&r.request().method()==='POST'),
    close.click(),
  ])
  expect(response.status()).toBe(200)
  const details=await response.json()
  expect(details.data.noTransactionSubmitted).toBe(true)
  expect(details.data.sessionPreserved).toBe(true)
  await expect(page.getByText(/Preview only: no accounts were closed/)).toBeVisible()
  await expect(page.getByText('Recovery Complete',{exact:true})).toHaveCount(0)
  const status=await (await page.request.get('/api/sessions/'+id)).json()
  expect(status.ok).toBe(true)
})

test('core API handlers reject invalid state and unauthorized owner access, not 500s',async({page})=>{
  await page.goto('/dashboard/sessions')
  for(const resource of ['/api/health','/api/sessions','/api/settings','/api/spot/capabilities']){
    const response=await page.request.get(resource)
    expect(response.status(),resource+': '+await response.text()).toBe(200)
    expect((await response.json()).ok).toBe(true)
  }
  for(const resource of ['/api/admin/users','/api/admin/recovery-status','/api/analytics']){
    const response=await page.request.get(resource)
    expect(response.status()).toBe(401)
  }
  const owner={'x-owner-token':'raydiumPump-test-admin-token-12345'}
  for(const resource of ['/api/admin/users','/api/admin/recovery-status','/api/analytics']){
    const response=await page.request.get(resource,{headers:owner})
    expect(response.status(),resource+': '+await response.text()).toBe(200)
  }
  const badSweep=await page.request.post('/api/admin/sweep',{headers:owner,data:{}})
  expect(badSweep.status()).toBe(409) // dry-run cannot transfer, regardless of request
  expect((await badSweep.json()).error).toBe('DRY_RUN_CUSTODY_BROADCAST_DISABLED')
})

test('launch option constraints are enforced before token minting or funding',async({page})=>{
  await page.goto('/dashboard/launch')
  const base={name:'QA',symbol:'QA',adminKeyMode:'generate',dryRun:true}
  const cases=[
    {...base,mode:'launchlab',snipeCount:0,startTrading:true},
    {...base,mode:'pumpswap',snipeCount:0,startTrading:true},
    {...base,mode:'raydium',snipeCount:1,existingMintAddress:'So11111111111111111111111111111111111111112'},
  ]
  for(const data of cases){
    const response=await page.request.post('/api/launch',{data})
    expect(response.status(),JSON.stringify(data)+': '+await response.text()).toBe(422)
    expect((await response.json()).ok).toBe(false)
  }
  // An explicitly requested dry-run preview is not a funded transaction or
  // proof of the launch route; it must disclose that no session was created.
  const preview=await page.request.post('/api/launch',{data:{
    ...base,mode:'raydium',createPool:false,snipeCount:0,startTrading:true
  }})
  expect(preview.status()).toBe(200)
  const body=await preview.json()
  expect(body.data.dryRun).toBe(true)
  expect(body.data.tradingSession).toBeUndefined()
  expect(body.data.note).toContain('no trading session')
})


test('Token-2022 metadata UI reports an actual DRY_RUN preview, never fictitious on-chain success',async({page})=>{
  await page.goto('/dashboard/token2022/metadata')
  const signing=Keypair.generate()
  const bs58=(await import('bs58')).default
  const mint=Keypair.generate().publicKey.toBase58()
  await page.getByPlaceholder('Solana Token-2022 mint address').fill(mint)
  await page.getByPlaceholder('Base58 wallet private key').fill(bs58.encode(signing.secretKey))
  await page.getByPlaceholder('New name').fill('Uncommitted QA Metadata')
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/token2022/metadata')&&r.request().method()==='POST'),
    page.getByRole('button',{name:'Save Metadata On-Chain'}).click()
  ])
  expect(response.status(),await response.text()).toBe(200)
  const body=await response.json()
  expect(body.data.dryRun).toBe(true)
  await expect(page.getByRole('status')).toContainText('Preview only')
  await expect(page.getByText('Verified on-chain operation:')).toHaveCount(0)
})

test('every no-broadcast chain management action truthfully refuses or previews',async({page})=>{
  await page.goto('/dashboard/burn')
  const r=await page.request.post('/api/freeze/action',{data:{action:'freeze',mint:Keypair.generate().publicKey.toBase58(),adminPrivateKey:'invalid'}})
  expect(r.status()).toBe(409)
  expect((await r.json()).error).toBe('DRY_RUN_FREEZE_BROADCAST_DISABLED')
  const key=Keypair.generate()
  const bs58=(await import('bs58')).default
  const mint=Keypair.generate().publicKey.toBase58()
  const meta=await page.request.post('/api/token2022/metadata',{data:{
    mint,adminPrivateKey:bs58.encode(key.secretKey),
    action:'update',field:'name',value:'QA'
  }})
  expect(meta.status()).toBe(200)
  const preview=await meta.json()
  expect(preview.data.dryRun).toBe(true)
  expect(preview.data.signature).toBeUndefined()
})
