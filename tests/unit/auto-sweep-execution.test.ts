import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import bs58 from 'bs58'
import {Keypair,SystemProgram} from '@solana/web3.js'
import {issueCustodyConsent} from '@/lib/residual-custody-policy'
import {recordUserRecoveryCompleted} from '@/lib/recovery-window'

jest.mock('@/lib/wallet-recovery',()=>({listRecoveryUsers:jest.fn(),readRecoveryFile:jest.fn()}))
jest.mock('@/lib/rpc',()=>({getConnectionWithFallback:jest.fn()}))
jest.mock('@/src/custodySettlement',()=>({submitCustodyTransfer:jest.fn()}))
jest.mock('@/src/tradeJournal',()=>({
  listTradeJournal:jest.fn(()=>[]),
}))
jest.mock('@/src/custodyJournal',()=>({
  listCustodyJournal:jest.fn(()=>[]),
  findCustodyAtomicOperation:jest.fn(()=>null),
}))
jest.mock('@/src/authorizedSpotForward',()=>({
  requireResolvedForwardWallets:jest.fn(),
}))
jest.mock('@/lib/transfer-residual-tokens',()=>({
  transferResidualTokenAccounts:jest.fn(async()=>({transferred:0,signatures:[]})),
}))
import {POST} from '@/app/api/internal/auto-sweep/route'
import {listRecoveryUsers,readRecoveryFile} from '@/lib/wallet-recovery'
import {getConnectionWithFallback} from '@/lib/rpc'
import {submitCustodyTransfer} from '@/src/custodySettlement'

const rec=(key:Keypair,role:'admin'|'trading',id:string)=>({
  sessionId:id,userId:'archived-user',role,publicKey:key.publicKey.toBase58(),
  privateKey:bs58.encode(key.secretKey),tokenAddress:'',lap:0,
  createdAt:'2024-01-01T00:00:00Z',
})
describe('12h archived-wallet auto sweep: no real sends',()=>{
  const oldEnv={...process.env}
  let dir:string
  const id='archived-qa'
  const admin=Keypair.generate(),archived=Keypair.generate()
  const active=Keypair.generate(),holder=Keypair.generate(),payee=Keypair.generate(),fee=Keypair.generate()
  const request={headers:{get:()=> 'Bearer offline-secret'}} as any
  const inventory=listRecoveryUsers as jest.Mock
  const records=readRecoveryFile as jest.Mock
  const rpc=getConnectionWithFallback as jest.Mock
  const submit=submitCustodyTransfer as jest.Mock
  function save(hours:number,consent=true,stage='complete') {
    fs.writeFileSync(path.join(dir,id+'_session.json'),JSON.stringify({
      userId:'archived-user',
      admin:{address:admin.publicKey.toBase58(),generatedForSession:true},
      wallets:[{address:active.publicKey.toBase58()}],
      holderWallets:[{address:holder.publicKey.toBase58()}],
      archivedWallets:[{address:archived.publicKey.toBase58(),
        archivedAt:new Date(Date.now()-hours*3600_000).toISOString()}],
      rotation:{stage},
      recoveryCustodyConsent:consent
        ?issueCustodyConsent(true,new Date(Date.now()-100*3600_000)):null,
    }))
  }
  beforeEach(()=>{
    jest.clearAllMocks()
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'archived-sweep-test-'))
    Object.assign(process.env,{
      SESSION_DIR:dir,CRON_SECRET:'offline-secret',AUTO_SWEEP_ENABLED:'true',
      RECOVERY_CUSTODY_TRANSFERS_ENABLED:'true',
      PLATFORM_RECOVERY_PAYEE_WALLET:payee.publicKey.toBase58(),
      PLATFORM_FEE_WALLET:fee.publicKey.toBase58(),DRY_RUN:'false',
    })
    inventory.mockReturnValue(['archived-user'])
    records.mockReturnValue([rec(admin,'admin',id),rec(archived,'trading',id),
      rec(active,'trading',id),rec(holder,'trading',id)])
    submit.mockResolvedValue('1'.repeat(88))
    rpc.mockResolvedValue({
      getTokenAccountsByOwner:jest.fn(async()=>({value:[]})),
      getBalance:jest.fn(async()=>1_000_000_000),
      getLatestBlockhash:jest.fn(async()=>({
        blockhash:Keypair.generate().publicKey.toBase58(),lastValidBlockHeight:100,
      })),
      getFeeForMessage:jest.fn(async()=>({value:5000})),
    })
    save(13)
  })
  afterEach(()=>{
    fs.rmSync(dir,{recursive:true,force:true})
    process.env={...oldEnv}
  })
  test('12h archived sweep proceeds even while newer trading worker PID exists',async()=>{
    fs.writeFileSync(path.join(dir,id+'.pid'),'10001')
    const response=await POST(request)
    const result=await response.json()
    expect(response.status).toBe(200)
    expect(result.data.walletsSwept).toBe(1)
    expect(result.data.walletsFailed).toBe(0)
    expect(submit).toHaveBeenCalledTimes(1)
    const call=submit.mock.calls[0]
    expect(call[2].publicKey.toBase58()).toBe(archived.publicKey.toBase58())
    expect(call[1].instructions[0].programId.equals(SystemProgram.programId)).toBe(true)
    expect(call[1].instructions[0].keys[1].pubkey.toBase58()).toBe(payee.publicKey.toBase58())
    expect(call[1].instructions[0].data.readBigUInt64LE(4)).toBe(999995000n)
    expect(call[4].purpose).toMatch(/^atomic_[0-9a-f]{40}$/)
    expect(fs.existsSync(path.join(dir,id+'.archive-recovery.lock'))).toBe(false)
    expect(fs.existsSync(path.join(dir,id+'.pid'))).toBe(true)
  })
  test('11-hour archive is not eligible',async()=>{
    save(11)
    expect((await (await POST(request)).json()).data.walletsSwept).toBe(0)
    expect(submit).not.toHaveBeenCalled()
  })
  test('incomplete rotation prevents archived wallet collection',async()=>{
    save(13,true,'prepared')
    expect((await (await POST(request)).json()).data.walletsSwept).toBe(0)
    expect(submit).not.toHaveBeenCalled()
  })
  test('completed manual sweep and absent authorization prevent collection',async()=>{
    recordUserRecoveryCompleted(id,dir)
    expect((await (await POST(request)).json()).data.walletsSwept).toBe(0)
    fs.unlinkSync(path.join(dir,id+'.user-recovered.json'))
    save(13,false)
    expect((await (await POST(request)).json()).data.walletsSwept).toBe(0)
  })
  test('manual recovery lock prevents simultaneous automatic transfer',async()=>{
    fs.writeFileSync(path.join(dir,id+'.archive-recovery.lock'),'manual')
    const res=await POST(request)
    expect(res.status).toBe(503)
    expect((await res.json()).data.walletsFailed).toBe(1)
    expect(submit).not.toHaveBeenCalled()
  })
  test('a global dry-run disables all network operations',async()=>{
    process.env.DRY_RUN='true'
    expect((await POST(request)).status).toBe(409)
    expect(rpc).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })
})
