import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import bs58 from 'bs58'
import {Keypair, SystemProgram} from '@solana/web3.js'
import {recordRecoveryWindow,recordUserRecoveryCompleted} from '@/lib/recovery-window'
import {issueCustodyConsent} from '@/lib/residual-custody-policy'

jest.mock('@/lib/wallet-recovery',()=>({listRecoveryUsers:jest.fn(),readRecoveryFile:jest.fn()}))
jest.mock('@/lib/rpc',()=>({getConnectionWithFallback:jest.fn()}))
jest.mock('@/src/custodySettlement',()=>({submitCustodyTransfer:jest.fn()}))
jest.mock('@/src/tradeJournal',()=>({reconcileTradeJournal:jest.fn(async()=>({unresolved:0,failed:0}))}))
jest.mock('@/src/custodyJournal',()=>({
  reconcileCustodyJournal:jest.fn(async()=>({unresolved:0,failed:0})),
  listCustodyJournal:jest.fn(()=>[]),findCustodyAtomicOperation:jest.fn(()=>null),
}))
jest.mock('@/lib/transfer-residual-tokens',()=>({
  transferResidualTokenAccounts:jest.fn(async()=>({transferred:0,signatures:[]})),
}))
import {POST} from '@/app/api/internal/auto-sweep/route'
import {listRecoveryUsers,readRecoveryFile} from '@/lib/wallet-recovery'
import {getConnectionWithFallback} from '@/lib/rpc'
import {submitCustodyTransfer} from '@/src/custodySettlement'

const recordFor=(key:Keypair,role:'admin'|'trading',id:string)=>({
  sessionId:id,userId:'test-user',role,publicKey:key.publicKey.toBase58(),
  privateKey:bs58.encode(key.secretKey),tokenAddress:'',lap:0,createdAt:'2024-01-01T00:00:00Z',
})
describe('no-network automatic sweep of ENDED sessions only',()=>{
  const original={...process.env}
  let dir:string
  const id='trader-session-qa'
  const admin=Keypair.generate(),old=Keypair.generate(),current=Keypair.generate(),holder=Keypair.generate()
  const payee=Keypair.generate(),fees=Keypair.generate()
  const request={headers:{get:()=> 'Bearer offline-cron-secret'}} as any
  const inventory=listRecoveryUsers as jest.Mock
  const records=readRecoveryFile as jest.Mock
  const rpc=getConnectionWithFallback as jest.Mock
  const submit=submitCustodyTransfer as jest.Mock
  function setupWindow(hours:number|null,hasConsent=true,generatedAdmin=true) {
    fs.writeFileSync(path.join(dir,id+'_session.json'),JSON.stringify({
      userId:'test-user',admin:{address:admin.publicKey.toBase58(),generatedForSession:generatedAdmin},
      wallets:[{address:current.publicKey.toBase58()}],
      archivedWallets:[{address:old.publicKey.toBase58(),archivedAt:'2024-01-01T00:00:00Z'}],
      holderWallets:[{address:holder.publicKey.toBase58()}],
      recoveryCustodyConsent:hasConsent?issueCustodyConsent(true,new Date(Date.now()-100*3600_000)):null,
    }))
    if(hours!==null)recordRecoveryWindow(id,'completed',dir,new Date(Date.now()-hours*3600_000))
  }
  beforeEach(()=>{
    jest.clearAllMocks()
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'sweep-exec-'))
    Object.assign(process.env,{
      SESSION_DIR:dir,CRON_SECRET:'offline-cron-secret',
      AUTO_SWEEP_ENABLED:'true',RECOVERY_CUSTODY_TRANSFERS_ENABLED:'true',
      PLATFORM_RECOVERY_PAYEE_WALLET:payee.publicKey.toBase58(),
      PLATFORM_FEE_WALLET:fees.publicKey.toBase58(),DRY_RUN:'false',
    })
    inventory.mockReturnValue(['test-user'])
    records.mockReturnValue([recordFor(admin,'admin',id),recordFor(old,'trading',id),
      recordFor(current,'trading',id),recordFor(holder,'trading',id)])
    submit.mockResolvedValue('1'.repeat(88))
    rpc.mockResolvedValue({
      getTokenAccountsByOwner:jest.fn(async()=>({value:[]})),
      getBalance:jest.fn(async()=>1_000_000_000),
      getLatestBlockhash:jest.fn(async()=>({blockhash:Keypair.generate().publicKey.toBase58(),lastValidBlockHeight:100})),
      getFeeForMessage:jest.fn(async()=>({value:5000})),
    })
  })
  afterEach(()=>{fs.rmSync(dir,{recursive:true,force:true});process.env={...original}})
  test('never broadcasts during DRY_RUN',async()=>{
    process.env.DRY_RUN='true'
    expect((await POST(request)).status).toBe(409)
    expect(rpc).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })
  test('old trading lap by itself cannot cause an automatic sweep',async()=>{
    setupWindow(null)
    const response=await POST(request)
    expect(response.status).toBe(200)
    expect((await response.json()).data.walletsSwept).toBe(0)
    expect(submit).not.toHaveBeenCalled()
  })
  test('during user 48-hour recovery window funds remain untouched',async()=>{
    setupWindow(47)
    const response=await POST(request)
    expect(response.status).toBe(200)
    expect((await response.json()).data.walletsSwept).toBe(0)
    expect(submit).not.toHaveBeenCalled()
  })
  test('after 49h all unswept trading and holder SOL goes to consented custody payee',async()=>{
    setupWindow(49)
    const response=await POST(request)
    expect(response.status).toBe(200)
    const result=await response.json()
    expect(result.data.walletsSwept).toBe(4)
    expect(result.data.walletsFailed).toBe(0)
    expect(result.data.destination).toBe('segregated customer residual custody')
    expect(submit).toHaveBeenCalledTimes(4)
    const sources=submit.mock.calls.map(args=>args[2].publicKey.toBase58())
    expect(new Set(sources)).toEqual(new Set([admin,old,current,holder].map(k=>k.publicKey.toBase58())))
    for(const call of submit.mock.calls){
      expect(call[1].instructions[0].programId.equals(SystemProgram.programId)).toBe(true)
      expect(call[1].instructions[0].keys[1].pubkey.toBase58()).toBe(payee.publicKey.toBase58())
      expect(call[1].instructions[0].data.readBigUInt64LE(4)).toBe(999995000n)
      expect(call[4].purpose).toMatch(/^atomic_[0-9a-f]{40}$/)
    }
  })
  test('active worker PID prevents all sweeps even after terminal age',async()=>{
    setupWindow(72)
    const pid=path.join(dir,id+'.pid')
    fs.writeFileSync(pid,'1234')
    const response=await POST(request)
    expect((await response.json()).data.walletsSwept).toBe(0)
    expect(submit).not.toHaveBeenCalled()
    expect(fs.readFileSync(pid,'utf8')).toBe('1234')
  })
  test('imported admin is excluded even when unattended trading wallets are recovered',async()=>{
    setupWindow(49,true,false)
    const response=await POST(request)
    expect(response.status).toBe(200)
    const data=await response.json()
    expect(data.data.walletsSwept).toBe(3)
    expect(submit.mock.calls.map(args=>args[2].publicKey.toBase58())).not.toContain(admin.publicKey.toBase58())
  })
  test('successful trader-initiated recovery suppresses all unattended transfers',async()=>{
    setupWindow(49)
    recordUserRecoveryCompleted(id,dir)
    const response=await POST(request)
    expect(response.status).toBe(200)
    expect((await response.json()).data.walletsSwept).toBe(0)
    expect(submit).not.toHaveBeenCalled()
  })
  test('session without consent is never swept automatically',async()=>{
    setupWindow(72,false)
    expect((await (await POST(request)).json()).data.walletsSwept).toBe(0)
    expect(submit).not.toHaveBeenCalled()
  })
})
