import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {Keypair} from '@solana/web3.js'
import {issueCustodyConsent,verifiedCustodyConsent} from '../../lib/residual-custody-policy'
import {getEligibleSweepDestination} from '../../lib/auto-sweep-guards'
import {custodyOperationId,readCustodyIntent,prepareCustodyIntent,confirmCustodyIntent} from '../../lib/residual-custody-ledger'
import {tokenOperationId,readTokenCustodyIntent,prepareTokenCustodyIntent,confirmTokenCustodyIntent} from '../../lib/residual-token-ledger'
describe('12h consented archived-wallet custody and durable idempotency',()=>{
  const env={...process.env}
  let dir:string
  const source=Keypair.generate().publicKey.toBase58()
  const admin=Keypair.generate().publicKey.toBase58()
  const fees=Keypair.generate().publicKey.toBase58()
  const payee=fees
  const id='retired-qa',user='trader-qa'
  const record={sessionId:id,userId:user,role:'trading',publicKey:source,createdAt:'2024-01-01T00:00:00Z'}
  function session(hours=13,hasConsent=true){
    fs.writeFileSync(path.join(dir,id+'_session.json'),JSON.stringify({
      userId:user,admin:{address:admin},wallets:[],holderWallets:[],
      archivedWallets:[{address:source,archivedAt:new Date(Date.now()-hours*3600_000).toISOString()}],
      rotation:{stage:'complete'},
      recoveryCustodyConsent:hasConsent?issueCustodyConsent(true,new Date(Date.now()-100*3600_000)):null,
    }))
  }
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'retired-custody-'))
    process.env.SESSION_DIR=dir
    process.env.PLATFORM_RECOVERY_PAYEE_WALLET=payee
    process.env.PLATFORM_FEE_WALLET=fees
    session()
  })
  afterEach(()=>{fs.rmSync(dir,{recursive:true,force:true});process.env={...env}})
  test('12-hour recovery uses the SAME payee wallet as trading fees',()=>{
    expect(()=>issueCustodyConsent(false)).toThrow('RECOVERY_CUSTODY_TERMS_NOT_ACCEPTED')
    expect(verifiedCustodyConsent(null,new Date(Date.now()-13*3600_000).toISOString())).toBeNull()
    expect(issueCustodyConsent(true).payeeAddress).toBe(fees)
    process.env.PLATFORM_RECOVERY_PAYEE_WALLET=Keypair.generate().publicKey.toBase58()
    expect(()=>issueCustodyConsent(true)).toThrow('RECOVERY_PAYEE_MUST_MATCH_PLATFORM_FEE_WALLET')
  })
  test('12-hour cutoff starts from wallet archivedAt, not session ending',()=>{
    session(11)
    expect(getEligibleSweepDestination(record)).toBeNull()
    session(13)
    expect(getEligibleSweepDestination(record)?.toBase58()).toBe(payee)
  })
  test('old sessions with missing consent or changed payee cannot be auto-enrolled',()=>{
    session(13,false)
    expect(getEligibleSweepDestination(record)).toBeNull()
    session(13,true)
    process.env.PLATFORM_RECOVERY_PAYEE_WALLET=Keypair.generate().publicKey.toBase58()
    expect(getEligibleSweepDestination(record)).toBeNull()
  })
  test('failed rotation and interrupted worker block custody',()=>{
    session()
    fs.writeFileSync(path.join(dir,id+'.interrupted'),'unknown receipts')
    expect(getEligibleSweepDestination(record)).toBeNull()
    fs.unlinkSync(path.join(dir,id+'.interrupted'))
    const file=path.join(dir,id+'_session.json')
    const raw=JSON.parse(fs.readFileSync(file,'utf8'))
    raw.rotation={stage:'sol-funded'}
    fs.writeFileSync(file,JSON.stringify(raw))
    expect(getEligibleSweepDestination(record)).toBeNull()
  })
  test('SOL intent is written once and cannot change signature or amount',()=>{
    const entry=prepareCustodyIntent(id,source,payee,12500)
    expect(entry.accounting).toBe('customer_funds_held')
    expect(prepareCustodyIntent(id,source,payee,12500)).toEqual(entry)
    expect(()=>prepareCustodyIntent(id,source,payee,12501)).toThrow()
    const signature='1'.repeat(88)
    expect(confirmCustodyIntent(id,source,signature).state).toBe('confirmed')
    expect(readCustodyIntent(id,source)?.signature).toBe(signature)
    expect(()=>confirmCustodyIntent(id,source,'2'.repeat(88))).toThrow()
    expect(custodyOperationId(id,source)).toMatch(/^atomic_[0-9a-f]{40}$/)
  })
  test('tokens remain customer liabilities with one signed transfer per token account',()=>{
    const item={
      sessionId:id,sourceWallet:source,sourceTokenAccount:Keypair.generate().publicKey.toBase58(),
      destinationTokenAccount:Keypair.generate().publicKey.toBase58(),
      custodyPayee:payee,mint:Keypair.generate().publicKey.toBase58(),
      programId:Keypair.generate().publicKey.toBase58(),rawAmount:'250000',
    }
    const entry=prepareTokenCustodyIntent(item)
    expect(entry.accounting).toBe('customer_tokens_held')
    expect(prepareTokenCustodyIntent(item)).toEqual(entry)
    expect(()=>prepareTokenCustodyIntent({...item,rawAmount:'250001'})).toThrow()
    const signature='3'.repeat(88)
    expect(confirmTokenCustodyIntent(id,item.sourceTokenAccount,signature).state).toBe('confirmed')
    expect(readTokenCustodyIntent(id,item.sourceTokenAccount)?.signature).toBe(signature)
    expect(tokenOperationId(id,item.sourceTokenAccount)).toMatch(/^atomic_[0-9a-f]{40}$/)
  })
})
