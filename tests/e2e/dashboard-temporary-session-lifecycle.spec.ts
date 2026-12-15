import {test,expect} from '@playwright/test'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {Keypair} from '@solana/web3.js'
import {TEMPORARY_SESSION_IDLE_MS} from '../../lib/temporary-session-lease'

test.setTimeout(150_000)
test.beforeEach(async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('rv:recovery-seen','1'))
})
// The Playwright-owned Next.js dev server explicitly persists session files
// under this isolated directory (see playwright.config.ts webServer.env).
// The test process does not inherit the child server's SESSION_DIR.
const directory=()=>process.env.TEST_BASE_URL
 ? (process.env.SESSION_DIR||path.join(process.cwd(),'sessions'))
 : '/tmp/raydiumPump-test-sessions'
async function createSession(page:any){
 const response=await page.request.post('/api/sessions',{data:{
  tokenAddress:Keypair.generate().publicKey.toBase58(),
  tokenName:'EphemeralSessionQA',tokenSymbol:'TEMP',
  adminKeyMode:'generate',walletCount:2,solToDistribute:0,
  strategy:'INCREASE_VOLUME_ONLY',poolInfo:null,
 }})
 expect(response.status(),await response.text()).toBe(201)
 return (await response.json()).data.sessionId as string
}
function expireLease(id:string){
 const p=path.join(directory(),id+'.temporary-lease.json')
 const raw=JSON.parse(fs.readFileSync(p,'utf8'))
 const last=Date.now()-TEMPORARY_SESSION_IDLE_MS-5000
 const created=new Date(last-1000).toISOString()
 raw.createdAt=created
 raw.lastActivityAt=new Date(last).toISOString()
 raw.expiresAt=new Date(last+TEMPORARY_SESSION_IDLE_MS).toISOString()
 fs.writeFileSync(p,JSON.stringify(raw)+'\n',{mode:0o600})
}
async function tick(page:any){
 const response=await page.request.post('/api/internal/session-expiry',{headers:{
  authorization:'Bearer qa-only-temporary-session-expiry-scheduler-secret'
 }})
 return {status:response.status(),data:await response.json()}
}

test('real customer session expires after 12 hours: no restart, owner records remain, fresh session allowed',async({page})=>{
 await page.goto('/dashboard/sessions')
 const id=await createSession(page)
 const before=await page.request.get('/api/sessions/'+id)
 expect(before.status()).toBe(200)
 const file=path.join(directory(),id+'.temporary-lease.json')
 expect(fs.existsSync(file)).toBe(true)
 const lease=JSON.parse(fs.readFileSync(file,'utf8'))
 expect(Date.parse(lease.expiresAt)-Date.parse(lease.lastActivityAt)).toBe(TEMPORARY_SESSION_IDLE_MS)
 expireLease(id)
 const sessions=await (await page.request.get('/api/sessions')).json()
 expect(sessions.data.some((s:any)=>s.id===id)).toBe(false)
 expect((await page.request.get('/api/sessions/'+id)).status()).toBe(404)
 const denied=await page.request.post('/api/sessions/'+id+'/start',{data:{}})
 expect(denied.status()).toBe(404)
 const expired=await tick(page)
 expect(expired.status,JSON.stringify(expired.data)).toBe(200)
 expect(expired.data.expired).toBeGreaterThanOrEqual(1)
 expect(expired.data.transfers).toBe(0)
 const marker=JSON.parse(fs.readFileSync(file,'utf8'))
 expect(marker.expiredAt).toBeTruthy()
 // Original session WALLET FILE remains accessible to owner reconciliation.
 expect(fs.existsSync(path.join(directory(),id+'_session.json'))).toBe(true)
 const newId=await createSession(page)
 expect(newId).not.toBe(id)
 expect((await page.request.get('/api/sessions/'+newId)).status()).toBe(200)
})

test('cron rejects unauthorized requests and never attempts a custody transfer',async({page})=>{
 await page.goto('/dashboard/sessions')
 const unverified=await page.request.post('/api/internal/session-expiry')
 expect(unverified.status()).toBe(401)
 const result=await tick(page)
 expect(result.status).toBe(200)
 expect(result.data.transfers).toBe(0)
})


test('real browser API issues platform funding and trading keys and creates a single-use recoverable session',async({page})=>{
 await page.goto('/dashboard/new-session')
 const funding=await page.request.post('/api/wallet/platform-generate',{data:{role:'admin',count:1}})
 expect(funding.status(),await funding.text()).toBe(200)
 const admin=(await funding.json()).data.wallets[0]
 expect(admin.platformProof).toMatch(/^v1\./)
 const traders=await page.request.post('/api/wallet/platform-generate',{data:{role:'trading',count:2}})
 expect(traders.status(),await traders.text()).toBe(200)
 const walletList=(await traders.json()).data.wallets
 expect(walletList).toHaveLength(2)
 const mint=Keypair.generate().publicKey.toBase58()
 const body={
   tokenAddress:mint,tokenName:'VerifiedPlatformKeyQA',tokenSymbol:'PKQA',
   strategy:'INCREASE_VOLUME_ONLY',walletCount:2,
   adminKeyMode:'import',adminPrivateKey:admin.privateKey,
   adminWalletGeneratedForSession:true,adminWalletProof:admin.platformProof,
   tradingWallets:walletList,solToDistribute:0,poolInfo:null,
 }
 const created=await page.request.post('/api/sessions',{data:body})
 expect(created.status(),await created.text()).toBe(201)
 const id=(await created.json()).data.sessionId
 const saved=JSON.parse(fs.readFileSync(path.join(directory(),id+'_session.json'),'utf8'))
 expect(saved.admin.keyOrigin).toBe('server_generated')
 expect(saved.wallets.every((w:any)=>w.keyOrigin==='server_generated')).toBe(true)
 expect(fs.existsSync(path.join(directory(),id+'.temporary-lease.json'))).toBe(true)
 const reused=await page.request.post('/api/sessions',{data:body})
 expect(reused.ok()).toBe(false)
 expect((await reused.json()).error).toContain('PLATFORM_WALLET_ALREADY_ASSIGNED_TO_A_SESSION')
 const imported=Keypair.generate()
 const bs58=(await import('bs58')).default
 const ext=await page.request.post('/api/sessions',{data:{
  ...body,tokenName:'ImportedFundingQA',
  adminPrivateKey:bs58.encode(imported.secretKey),adminWalletProof:undefined,
  adminWalletGeneratedForSession:false,tradingWallets:undefined,
 }})
 expect(ext.status(),await ext.text()).toBe(201)
 const extId=(await ext.json()).data.sessionId
 const external=JSON.parse(fs.readFileSync(path.join(directory(),extId+'_session.json'),'utf8'))
 expect(external.admin.keyOrigin).toBe('imported')
 expect(external.wallets.every((w:any)=>w.keyOrigin==='server_generated')).toBe(true)
})


test('real temporary-session scheduler stops a running worker before expiring access',async({page})=>{
 await page.goto('/dashboard/sessions')
 const id=await createSession(page)
 const started=await page.request.post('/api/sessions/'+id+'/start',{data:{}})
 expect(started.status(),await started.text()).toBe(202)
 await expect.poll(async()=>{
  const response=await page.request.get('/api/sessions/'+id)
  if(response.status()!==200)return 'missing'
  return (await response.json()).data.status
 },{timeout:55_000,intervals:[500,1000,2000]}).toBe('running')
 const pid=path.join(directory(),id+'.pid')
 expect(fs.existsSync(pid)).toBe(true)
 expireLease(id)
 const stop=await tick(page)
 expect(stop.data.stopRequested).toBeGreaterThanOrEqual(1)
 expect(stop.data.transfers).toBe(0)
 // The cron may not mark the session expired while the worker has a
 // live PID. It first sends the authentic stop signal to the child.
 await expect.poll(()=>fs.existsSync(pid),{timeout:80_000,intervals:[1000,2500]}).toBe(false)
 const done=await tick(page)
 expect(done.status,JSON.stringify(done.data)).toBe(200)
 const marker=JSON.parse(fs.readFileSync(path.join(directory(),id+'.temporary-lease.json'),'utf8'))
 expect(marker.expiredAt).toBeTruthy()
 expect((await page.request.get('/api/sessions/'+id)).status()).toBe(404)
 expect(done.data.transfers).toBe(0)
})
