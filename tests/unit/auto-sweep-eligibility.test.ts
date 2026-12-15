import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {Keypair} from '@solana/web3.js'
import {POST} from '@/app/api/internal/auto-sweep/route'
import {getEligibleSweepDestination,assertSweepAccountsEmpty} from '@/lib/auto-sweep-guards'
import {recordUserRecoveryCompleted} from '@/lib/recovery-window'
import {issueCustodyConsent} from '@/lib/residual-custody-policy'
import {createTemporaryLease} from '@/lib/temporary-session-lease'
const fake=()=>Keypair.generate().publicKey.toBase58()
describe('12-hour per-archive custody eligibility',()=>{
  const original={...process.env}
  let dir:string
  const id='archived-session',user='anonymous-trader'
  const admin=fake(),retired=fake(),active=fake(),holder=fake(),payee=fake(),fees=fake()
  const rec=(role:string,publicKey:string)=>({sessionId:id,userId:user,role,publicKey,createdAt:'2024-01-01T00:00:00Z'})
  function save(hours=13,consent=true,rotation='complete') {
    const agreed=consent?issueCustodyConsent(true,new Date(Date.now()-100*3600_000)):null
    fs.writeFileSync(path.join(dir,id+'_session.json'),JSON.stringify({
      userId:user,admin:{address:admin,generatedForSession:true},
      wallets:[{address:active}],holderWallets:[{address:holder}],
      archivedWallets:[{address:retired,archivedAt:new Date(Date.now()-hours*3600_000).toISOString()}],
      rotation:{stage:rotation},recoveryCustodyConsent:agreed,
    }))
  }
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-archived-'))
    Object.assign(process.env,{
      SESSION_DIR:dir,CRON_SECRET:'qa-secret',
      PLATFORM_RECOVERY_PAYEE_WALLET:payee,PLATFORM_FEE_WALLET:fees,DRY_RUN:'false',
    })
    delete process.env.AUTO_SWEEP_ENABLED
    save()
  })
  afterEach(()=>{fs.rmSync(dir,{recursive:true,force:true});process.env={...original}})
  test('scheduled endpoint remains disabled without explicit service activation',async()=>{
    const req=(token:string)=>({headers:{get:()=>token}}) as any
    expect((await POST(req('Bearer qa-secret'))).status).toBe(503)
    expect((await POST(req('Bearer incorrect'))).status).toBe(401)
  })
  test('retired wallet qualifies independently 12h after archive, even while newer lap is running',()=>{
    fs.writeFileSync(path.join(dir,id+'.pid'),'99999')
    expect(getEligibleSweepDestination(rec('trading',retired),dir)?.toBase58()).toBe(payee)
    expect(getEligibleSweepDestination(rec('trading',active),dir)).toBeNull()
    expect(getEligibleSweepDestination(rec('trading',holder),dir)).toBeNull()
    expect(getEligibleSweepDestination(rec('admin',admin),dir)).toBeNull()
  })
  test('new temporary sessions cannot be partially swept under old archived-only authorization',()=>{
    // The customer chose temporary session expiration. An old archived-wallet
    // authorization cannot silently be reused to collect retained holders or
    // funding wallets while the temporary session is still in use.
    createTemporaryLease(id,dir)
    expect(getEligibleSweepDestination(rec('trading',retired),dir)).toBeNull()
    expect(getEligibleSweepDestination(rec('admin',admin),dir)).toBeNull()
  })
  test('11h59m is not due; 12h exactly is due',()=>{
    save(11+59/60)
    expect(getEligibleSweepDestination(rec('trading',retired),dir)).toBeNull()
    // Give a small time margin to account for test execution latency.
    save(12+0.001)
    expect(getEligibleSweepDestination(rec('trading',retired),dir)?.toBase58()).toBe(payee)
  })
  test('incomplete rotation blocks archived collection until confirmed complete',()=>{
    save(13,true,'sol-funded')
    expect(getEligibleSweepDestination(rec('trading',retired),dir)).toBeNull()
    save(13,true,'complete')
    expect(getEligibleSweepDestination(rec('trading',retired),dir)?.toBase58()).toBe(payee)
  })
  test('manual sweep completion supersedes scheduled collection',()=>{
    recordUserRecoveryCompleted(id,dir)
    expect(getEligibleSweepDestination(rec('trading',retired),dir)).toBeNull()
  })
  test('interruption, invalid owner, and missing consent block collection',()=>{
    fs.writeFileSync(path.join(dir,id+'.interrupted'),'unresolved')
    expect(getEligibleSweepDestination(rec('trading',retired),dir)).toBeNull()
    fs.unlinkSync(path.join(dir,id+'.interrupted'))
    expect(getEligibleSweepDestination({...rec('trading',retired),userId:'wrong'},dir)).toBeNull()
    save(13,false)
    expect(getEligibleSweepDestination(rec('trading',retired),dir)).toBeNull()
  })
  test('empty SPL and Token-2022 accounts can be inventoried',async()=>{
    const result=await assertSweepAccountsEmpty(Keypair.generate().publicKey,{
      getTokenAccountsByOwner:async()=>({value:[]}),
    } as any)
    expect(result).toEqual([])
  })
  test('funded token account is never closed without custody transfer',async()=>{
    await expect(assertSweepAccountsEmpty(Keypair.generate().publicKey,{
      getTokenAccountsByOwner:async()=>({value:[{pubkey:Keypair.generate().publicKey}]}),
      getTokenAccountBalance:async()=>({value:{amount:'1'}}),
    } as any)).rejects.toThrow('still holds tokens')
  })
})
