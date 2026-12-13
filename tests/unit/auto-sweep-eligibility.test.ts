import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {Keypair} from '@solana/web3.js'
import {POST} from '@/app/api/internal/auto-sweep/route'
import {getEligibleSweepDestination,assertSweepAccountsEmpty} from '@/lib/auto-sweep-guards'
import {recordRecoveryWindow,recordUserRecoveryCompleted,clearUserRecoveryCompleted} from '@/lib/recovery-window'
import {issueCustodyConsent} from '@/lib/residual-custody-policy'
const fake=()=>Keypair.generate().publicKey.toBase58()
describe('session-wide 48-hour auto-recovery',()=>{
  const original={...process.env}
  let dir:string
  const sessionId='test-session',userId='test-user'
  const admin=fake(),retired=fake(),current=fake(),holder=fake(),payee=fake(),fees=fake()
  const rec=(role:string,publicKey:string)=>({sessionId,userId,role,publicKey,createdAt:'2024-01-01T00:00:00Z'})
  function setup(consent=true){
    const authorized=consent?issueCustodyConsent(true,new Date(Date.now()-100*3600_000)):null
    fs.writeFileSync(path.join(dir,sessionId+'_session.json'),JSON.stringify({
      userId,admin:{address:admin,generatedForSession:true},
      wallets:[{address:current}],holderWallets:[{address:holder}],
      archivedWallets:[{address:retired,archivedAt:'2024-01-01T00:00:00Z'}],
      recoveryCustodyConsent:authorized,
    }))
  }
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'session-eligibility-'))
    process.env.SESSION_DIR=dir
    process.env.CRON_SECRET='audit-secret-only'
    process.env.PLATFORM_RECOVERY_PAYEE_WALLET=payee
    process.env.PLATFORM_FEE_WALLET=fees
    delete process.env.AUTO_SWEEP_ENABLED
    process.env.DRY_RUN='false'
    setup()
  })
  afterEach(()=>{
    fs.rmSync(dir,{recursive:true,force:true})
    process.env={...original}
  })
  test('route is disabled by default and credentials are checked first',async()=>{
    const request=(token:string)=>({headers:{get:()=>token}}) as any
    expect((await POST(request('Bearer audit-secret-only'))).status).toBe(503)
    expect((await POST(request('Bearer invalid'))).status).toBe(401)
  })
  test('an old archived lap is never a terminal session nor automatically payable',()=>{
    expect(getEligibleSweepDestination(rec('trading',retired),dir)).toBeNull()
    expect(getEligibleSweepDestination(rec('trading',current),dir)).toBeNull()
  })
  test('47h after a completed session is still the users recovery window',()=>{
    recordRecoveryWindow(sessionId,'completed',dir,new Date(Date.now()-47*3600_000))
    for(const wallet of [retired,current,holder])
      expect(getEligibleSweepDestination(rec('trading',wallet),dir)).toBeNull()
  })
  test('after 49h all remaining trading and holder wallets return the segregated payee',()=>{
    recordRecoveryWindow(sessionId,'completed',dir,new Date(Date.now()-49*3600_000))
    for(const wallet of [retired,current,holder])
      expect(getEligibleSweepDestination(rec('trading',wallet),dir)?.toBase58()).toBe(payee)
    expect(getEligibleSweepDestination(rec('admin',admin),dir)?.toBase58()).toBe(payee)
    expect(getEligibleSweepDestination(rec('trading',fake()),dir)).toBeNull()
    expect(getEligibleSweepDestination({...rec('trading',current),userId:'wrong'},dir)).toBeNull()
  })
  test('manual sweep blocks automatic collection even after the deadline',()=>{
    recordRecoveryWindow(sessionId,'completed',dir,new Date(Date.now()-73*3600_000))
    recordUserRecoveryCompleted(sessionId,dir)
    for(const wallet of [retired,current,holder,admin]) {
      const role=wallet===admin?'admin':'trading'
      expect(getEligibleSweepDestination(rec(role,wallet),dir)).toBeNull()
    }
    clearUserRecoveryCompleted(sessionId,dir)
    expect(getEligibleSweepDestination(rec('admin',admin),dir)?.toBase58()).toBe(payee)
  })
  test('imported admin wallet is never collected by the unattended service',()=>{
    recordRecoveryWindow(sessionId,'completed',dir,new Date(Date.now()-73*3600_000))
    const session=JSON.parse(fs.readFileSync(path.join(dir,sessionId+'_session.json'),'utf8'))
    session.admin.generatedForSession=false
    fs.writeFileSync(path.join(dir,sessionId+'_session.json'),JSON.stringify(session))
    expect(getEligibleSweepDestination(rec('admin',admin),dir)).toBeNull()
    expect(getEligibleSweepDestination(rec('trading',retired),dir)?.toBase58()).toBe(payee)
  })
  test('PID, interrupted session and missing consent block recovery',()=>{
    recordRecoveryWindow(sessionId,'completed',dir,new Date(Date.now()-72*3600_000))
    fs.writeFileSync(path.join(dir,sessionId+'.pid'),'1234')
    expect(getEligibleSweepDestination(rec('trading',retired),dir)).toBeNull()
    fs.unlinkSync(path.join(dir,sessionId+'.pid'))
    fs.writeFileSync(path.join(dir,sessionId+'.interrupted'),'{}')
    expect(getEligibleSweepDestination(rec('trading',retired),dir)).toBeNull()
    fs.unlinkSync(path.join(dir,sessionId+'.interrupted'))
    setup(false)
    expect(getEligibleSweepDestination(rec('trading',retired),dir)).toBeNull()
  })
  test('standard SPL and Token-2022 empty-account inventory',async()=>{
    const result=await assertSweepAccountsEmpty(Keypair.generate().publicKey,{
      getTokenAccountsByOwner:async()=>({value:[]}),
    } as any)
    expect(result).toEqual([])
  })
  test('nonzero token balances fail closed rather than being burned',async()=>{
    await expect(assertSweepAccountsEmpty(Keypair.generate().publicKey,{
      getTokenAccountsByOwner:async()=>({value:[{pubkey:Keypair.generate().publicKey}]}),
      getTokenAccountBalance:async()=>({value:{amount:'1'}}),
    } as any)).rejects.toThrow('still holds tokens')
  })
})
