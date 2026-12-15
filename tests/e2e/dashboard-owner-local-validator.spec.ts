import {test,expect, type Page} from '@playwright/test'
import {Keypair,PublicKey,Connection} from '@solana/web3.js'

// No HTTP interception, no fabricated RPC responses, no mainnet broadcast.
// The owner inventory reads an actual local-validator account database.
test.setTimeout(120_000)
const TOKEN = 'So11111111111111111111111111111111111111112'
const OWNER_SECRET = 'raydiumPump-test-admin-token-12345'

async function createSession(page:Page, tokenName:string) {
  const r = await page.request.post('/api/sessions',{data:{
    tokenAddress:TOKEN,tokenName,tokenSymbol:'QA',
    walletCount:2,strategy:'INCREASE_VOLUME_ONLY',
    adminKeyMode:'generate',solToDistribute:0,poolInfo:null
  }})
  expect(r.status(),await r.text()).toBe(201)
  return (await r.json()).data.sessionId as string
}

test('owner console: actual account inventory, fixed session selector, and safe owner sweep payload',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('rv:recovery-seen','1'))
  await page.goto('/dashboard/sessions')
  const names=['OwnerAlphaQA','OwnerBetaQA'].map(n=>n+Date.now().toString().slice(-5))
  const first=await createSession(page,names[0])
  const second=await createSession(page,names[1])
  const cookie=(await page.context().cookies()).find(c=>c.name==='uid')?.value
  const uid=/^v1\.([0-9a-f]{32})\./.exec(cookie||'')?.[1]
  expect(uid).toMatch(/^[0-9a-f]{32}$/)

  const users=await page.request.get('/api/admin/users',{headers:{'x-owner-token':OWNER_SECRET}})
  expect(users.status()).toBe(200)
  const people=(await users.json()).data
  expect(people.some((p:any)=>p.safeId===uid && p.sessionCount>=2)).toBe(true)

  // Real owner RPC inventory classifies the generated funding and trading
  // wallets as temporary recovery candidates, without authorizing transfers.
  const issued=await page.request.get('/api/admin/wallets?userId='+uid,{
    headers:{'x-owner-token':OWNER_SECRET},
  })
  expect(issued.status(),await issued.text()).toBe(200)
  const scope=(await issued.json()).data
  const sessionWallets=scope.filter((w:any)=>w.sessionId===first)
  expect(sessionWallets).toHaveLength(3)
  expect(sessionWallets.every((w:any)=>w.temporaryRecovery.temporarySession===true &&
    w.temporaryRecovery.origin==='verified_generated' &&
    w.temporaryRecovery.transferAuthorized===false)).toBe(true)
  expect(sessionWallets.find((w:any)=>w.role==='admin')).toBeTruthy()

  await page.goto('/test-admin-console-path')
  await page.locator('input[type=password]').fill(OWNER_SECRET)
  await page.getByRole('button',{name:'Enter'}).click()
  const statusResponse=await page.request.get('/api/admin/recovery-status',{headers:{'x-owner-token':OWNER_SECRET}})
  expect(statusResponse.status()).toBe(200)
  const monitor=await statusResponse.json()
  expect(monitor.enabled).toBe(false)
  expect(monitor.autoSweepEnabled).toBe(false)
  expect(monitor.transfersActive).toBe(false)
  await expect(page.getByText(/Archived-wallet automatic transfers: not active/)).toBeVisible()
  await page.getByRole('button',{name:new RegExp(uid!.slice(0,20))}).click()

  const tbody=page.locator('table tbody')
  await expect(tbody.locator('tr')).toHaveCount(6,{timeout:25_000}) // two sessions: admin + 2 trading each
  // Admin wallets can be inspected, never accidentally selected for a
  // trading-wallet-only sweep.
  await expect(tbody.locator('tr').filter({hasText:'Customer funding wallet'}).first()
    .locator('input[type=checkbox]')).toBeDisabled()
  const selector=page.locator('select').first()
  await expect(selector.locator('option[value="'+first+'"]')).toHaveCount(1)
  await expect(selector.locator('option[value="'+second+'"]')).toHaveCount(1)

  await selector.selectOption(first)
  await expect(tbody.locator('tr')).toHaveCount(3,{timeout:20_000})
  await expect(selector.locator('option[value="'+second+'"]')).toHaveCount(1) // filter not lost
  await selector.selectOption('all')
  await expect(tbody.locator('tr')).toHaveCount(6,{timeout:20_000})

  const one=tbody.locator('tr').filter({hasText:names[0]}).filter({hasText:'Trading'}).first()
  const two=tbody.locator('tr').filter({hasText:names[1]}).filter({hasText:'Trading'}).first()
  await one.locator('input[type=checkbox]').check()
  await two.locator('input[type=checkbox]').check()
  const destination=Keypair.generate().publicKey.toBase58()
  await page.getByPlaceholder('Destination Solana address').fill(destination)
  let posted=0
  page.on('request',req=>{if(req.url().endsWith('/api/admin/sweep') && req.method()==='POST')posted++})
  await page.getByRole('button',{name:'Sweep SOL'}).click()
  await expect(page.getByText('Choose wallets from one session at a time before sweeping.')).toBeVisible()
  expect(posted).toBe(0)

  await two.locator('input[type=checkbox]').uncheck()
  page.once('dialog',dialog=>void dialog.accept())
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/admin/sweep') && r.request().method()==='POST'),
    page.getByRole('button',{name:'Sweep SOL'}).click()
  ])
  const payload=response.request().postDataJSON()
  expect(payload.sessionId).toBe(first)
  expect(payload.userId).toBe(uid)
  expect(payload.destination).toBe(destination)
  expect(payload.publicKeys).toHaveLength(1)
  expect(posted).toBe(1)
  // Real server rejects funds movement under DRY_RUN rather than pretending to
  // have transferred local/mainnet SOL.
  expect(response.status()).toBe(409)
  expect((await response.json()).error).toBe('DRY_RUN_CUSTODY_BROADCAST_DISABLED')
  await expect(page.getByText('DRY_RUN_CUSTODY_BROADCAST_DISABLED')).toBeVisible()
})

test('generated but unassigned funding wallet is included in owner recovery inventory with real validator funds',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('rv:recovery-seen','1'))
  await page.goto('/dashboard/sessions')
  const response=await page.request.post('/api/wallet/platform-generate',{data:{role:'admin',count:1}})
  expect(response.status(),await response.text()).toBe(200)
  const wallet=(await response.json()).data.wallets[0]
  expect(wallet.platformProof).toMatch(/^v1\./)
  const uid=/^v1\.([0-9a-f]{32})\./.exec(
    (await page.context().cookies()).find(c=>c.name==='uid')?.value||'')?.[1]
  expect(uid).toBeTruthy()
  const conn=new Connection('http://127.0.0.1:8899','confirmed')
  const signature=await conn.requestAirdrop(new PublicKey(wallet.address),200_000_000)
  await expect.poll(async()=>{
    const st=(await conn.getSignatureStatuses([signature],{searchTransactionHistory:true})).value[0]
    return st?.confirmationStatus==='finalized'&&!st.err
  },{timeout:60_000}).toBe(true)
  const list=await page.request.get('/api/admin/wallets?userId='+uid,{headers:{'x-owner-token':OWNER_SECRET}})
  expect(list.status(),await list.text()).toBe(200)
  const pending=(await list.json()).data.find((w:any)=>w.publicKey===wallet.address)
  expect(pending).toMatchObject({
    sessionId:'pending_issuance',role:'pending',balanceVerified:true,
    tokenBalanceVerified:false,
    temporaryRecovery:{temporarySession:true,origin:'verified_generated',
      recoveryCandidate:false,transferAuthorized:false}
  })
  expect(pending.solBalance).toBe(0.2)
  expect(JSON.stringify(pending)).not.toContain(wallet.privateKey)
  console.log('UNASSIGNED_PLATFORM_WALLET_REAL_RPC_INVENTORY_PASS')
})
