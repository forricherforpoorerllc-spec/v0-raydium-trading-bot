import {test,expect} from '@playwright/test'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {Keypair} from '@solana/web3.js'
import {TEMPORARY_SESSION_IDLE_MS} from '../../lib/temporary-session-lease'

test.setTimeout(150_000)
test.beforeEach(async({page})=>{
 await page.addInitScript(()=>localStorage.setItem('rv:recovery-seen','1'))
})
const directory=()=>process.env.SESSION_DIR||path.join(process.cwd(),'sessions')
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
