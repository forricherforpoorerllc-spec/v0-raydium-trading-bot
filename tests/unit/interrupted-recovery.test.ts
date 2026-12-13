import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {Keypair} from '@solana/web3.js'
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
describe('12h archived-wallet reconciliation after interrupted worker',()=>{
  const previous={...process.env}
  let dir:string
  const id='archival-crash',user='trader-user'
  const admin=Keypair.generate().publicKey.toBase58()
  const retired=Keypair.generate().publicKey.toBase58()
  const newWallet=Keypair.generate().publicKey.toBase58()
  const payee=Keypair.generate().publicKey.toBase58()
  const fees=Keypair.generate().publicKey.toBase58()
  const record={sessionId:id,userId:user,role:'trading',publicKey:retired,createdAt:'2024-01-01T00:00:00Z'}
  function save(hours:number,stage='complete'){
    fs.writeFileSync(path.join(dir,id+'_session.json'),JSON.stringify({
      userId:user,admin:{address:admin},wallets:[{address:newWallet}],
      archivedWallets:[{address:retired,archivedAt:new Date(Date.now()-hours*3600_000).toISOString()}],
      holderWallets:[],rotation:{stage},
      recoveryCustodyConsent:issueCustodyConsent(true,new Date(Date.now()-100*3600_000)),
    }))
  }
  beforeEach(()=>{
    jest.clearAllMocks()
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'archive-interrupt-'))
    process.env.SESSION_DIR=dir
    process.env.PLATFORM_RECOVERY_PAYEE_WALLET=payee
    process.env.PLATFORM_FEE_WALLET=fees
    inventory.mockReturnValue([record])
    trades.mockResolvedValue({unresolved:0,failed:0})
    custody.mockResolvedValue({unresolved:0,failed:0})
    save(13)
    fs.writeFileSync(path.join(dir,id+'.interrupted'),'worker gone')
  })
  afterEach(()=>{fs.rmSync(dir,{recursive:true,force:true});process.env={...previous}})
  test('finalized receipts allow automatic recovery of the 13h old archive',async()=>{
    const report=await reconcileDueInterruptedSessions({} as any,dir)
    expect(report).toMatchObject({inspected:1,reconciled:1,blocked:0})
    expect(fs.existsSync(path.join(dir,id+'.interrupted'))).toBe(false)
    expect(getEligibleSweepDestination(record,dir)?.toBase58()).toBe(payee)
  })
  test('11h archives do not prompt premature reconciliation',async()=>{
    save(11)
    const report=await reconcileDueInterruptedSessions({} as any,dir)
    expect(report.inspected).toBe(0)
    expect(fs.existsSync(path.join(dir,id+'.interrupted'))).toBe(true)
    expect(trades).not.toHaveBeenCalled()
  })
  test('unknown trade receipt never clears interruption',async()=>{
    trades.mockResolvedValue({unresolved:1,failed:0})
    expect((await reconcileDueInterruptedSessions({} as any,dir)).blocked).toBe(1)
    expect(fs.existsSync(path.join(dir,id+'.interrupted'))).toBe(true)
  })
  test('active PID prevents reconciliation while another process may trade',async()=>{
    fs.writeFileSync(path.join(dir,id+'.pid'),'1234')
    const result=await reconcileDueInterruptedSessions({} as any,dir)
    expect(result.inspected).toBe(0)
    expect(trades).not.toHaveBeenCalled()
  })
  test('unsettled rotation prevents recovery despite old archived wallet',async()=>{
    save(13,'sol-funded')
    expect((await reconcileDueInterruptedSessions({} as any,dir)).blocked).toBe(1)
    expect(trades).not.toHaveBeenCalled()
  })
})
