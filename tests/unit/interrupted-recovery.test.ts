import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {Keypair} from '@solana/web3.js'
import {recordRecoveryWindow,readRecoveryWindow} from '../../lib/recovery-window'
import {issueCustodyConsent} from '../../lib/residual-custody-policy'
import {getEligibleSweepDestination} from '../../lib/auto-sweep-guards'
import {reconcileDueInterruptedSessions} from '../../lib/reconcile-interrupted-session'
import {readPublicRecoveryInventory} from '../../lib/wallet-recovery'
import {reconcileTradeJournal} from '../../src/tradeJournal'
import {reconcileCustodyJournal} from '../../src/custodyJournal'
jest.mock('@/lib/wallet-recovery',()=>({readPublicRecoveryInventory:jest.fn()}))
jest.mock('@/src/tradeJournal',()=>({reconcileTradeJournal:jest.fn()}))
jest.mock('@/src/custodyJournal',()=>({reconcileCustodyJournal:jest.fn()}))
jest.mock('@/src/authorizedSpotForward',()=>({requireResolvedForwardWallets:jest.fn()}))
const inventory=readPublicRecoveryInventory as jest.Mock
const trades=reconcileTradeJournal as jest.Mock
const custody=reconcileCustodyJournal as jest.Mock
describe('unattended reconciliation of genuine 48h interruptions',()=>{
  const old={...process.env}
  let dir:string
  const sessionId='crashed-session', userId='trader-user'
  const admin=Keypair.generate().publicKey.toBase58()
  const trading=Keypair.generate().publicKey.toBase58()
  const payee=Keypair.generate().publicKey.toBase58()
  const fees=Keypair.generate().publicKey.toBase58()
  const rec={sessionId,userId,role:'trading',publicKey:trading,createdAt:'2024-01-01T00:00:00Z'}
  beforeEach(()=>{
    jest.clearAllMocks()
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'interrupted-recovery-'))
    process.env.SESSION_DIR=dir
    process.env.PLATFORM_RECOVERY_PAYEE_WALLET=payee
    process.env.PLATFORM_FEE_WALLET=fees
    inventory.mockReturnValue([rec])
    trades.mockResolvedValue({unresolved:0,failed:0})
    custody.mockResolvedValue({unresolved:0,failed:0})
    fs.writeFileSync(path.join(dir,sessionId+'_session.json'),JSON.stringify({
      userId,admin:{address:admin},wallets:[{address:trading}],
      archivedWallets:[],holderWallets:[],
      recoveryCustodyConsent:issueCustodyConsent(true,new Date(Date.now()-110*3600_000)),
    }))
    recordRecoveryWindow(sessionId,'interrupted',dir,new Date(Date.now()-49*3600_000))
    fs.writeFileSync(path.join(dir,sessionId+'.interrupted'),'stale worker')
  })
  afterEach(()=>{fs.rmSync(dir,{force:true,recursive:true});process.env={...old}})
  test('finalized original receipts permit automatic recovery after 48h',async()=>{
    const report=await reconcileDueInterruptedSessions({} as any,dir)
    expect(report).toMatchObject({inspected:1,reconciled:1,blocked:0})
    expect(readRecoveryWindow(sessionId,dir)?.reason).toBe('completed')
    expect(fs.existsSync(path.join(dir,sessionId+'.interrupted'))).toBe(false)
    expect(getEligibleSweepDestination(rec,dir)?.toBase58()).toBe(payee)
  })
  test('unknown trading receipt stays blocked and interruption remains',async()=>{
    trades.mockResolvedValue({unresolved:1,failed:0})
    const report=await reconcileDueInterruptedSessions({} as any,dir)
    expect(report.blocked).toBe(1)
    expect(fs.existsSync(path.join(dir,sessionId+'.interrupted'))).toBe(true)
    expect(getEligibleSweepDestination(rec,dir)).toBeNull()
  })
  test('existing worker PID always takes precedence over timer',async()=>{
    fs.writeFileSync(path.join(dir,sessionId+'.pid'),'112233')
    const report=await reconcileDueInterruptedSessions({} as any,dir)
    expect(report.inspected).toBe(0)
    expect(fs.existsSync(path.join(dir,sessionId+'.interrupted'))).toBe(true)
    expect(trades).not.toHaveBeenCalled()
  })
  test('incomplete wallet rotation stays blocked without spending',async()=>{
    const file=path.join(dir,sessionId+'_session.json')
    const session=JSON.parse(fs.readFileSync(file,'utf8'))
    session.rotation={stage:'sol-funded'}
    fs.writeFileSync(file,JSON.stringify(session))
    const report=await reconcileDueInterruptedSessions({} as any,dir)
    expect(report.blocked).toBe(1)
    expect(trades).not.toHaveBeenCalled()
    expect(fs.existsSync(path.join(dir,sessionId+'.interrupted'))).toBe(true)
  })
})
