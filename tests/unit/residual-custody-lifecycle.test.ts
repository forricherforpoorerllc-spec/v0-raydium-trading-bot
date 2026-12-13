import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { Keypair } from '@solana/web3.js'
import { issueCustodyConsent, verifiedCustodyConsent } from '../../lib/residual-custody-policy'
import { recordRecoveryWindow } from '../../lib/recovery-window'
import { getEligibleSweepDestination } from '../../lib/auto-sweep-guards'
import { custodyOperationId, readCustodyIntent, prepareCustodyIntent, confirmCustodyIntent } from '../../lib/residual-custody-ledger'
import { tokenOperationId, readTokenCustodyIntent, prepareTokenCustodyIntent, confirmTokenCustodyIntent } from '../../lib/residual-token-ledger'

describe('authorized residual custody lifecycle', () => {
  let directory: string
  const original = { ...process.env }
  const source=Keypair.generate().publicKey.toBase58()
  const payee=Keypair.generate().publicKey.toBase58()
  const fees=Keypair.generate().publicKey.toBase58()
  const admin=Keypair.generate().publicKey.toBase58()
  const sessionId='recovery-consent-test'
  const userId='consented-user'
  const record={sessionId,userId,role:'trading',publicKey:source,createdAt:'2024-01-01T00:00:00Z'}
  beforeEach(()=>{
    directory=fs.mkdtempSync(path.join(os.tmpdir(),'residual-custody-'))
    process.env.SESSION_DIR=directory
    process.env.PLATFORM_RECOVERY_PAYEE_WALLET=payee
    process.env.PLATFORM_FEE_WALLET=fees
  })
  afterEach(()=>{
    fs.rmSync(directory,{recursive:true,force:true})
    process.env={...original}
  })
  function saveSession(endedAt:string,consent:unknown=issueCustodyConsent(true,new Date(Date.now()-100*3600_000))){
    recordRecoveryWindow(sessionId,'completed',directory,new Date(endedAt))
    fs.writeFileSync(path.join(directory,sessionId+'_session.json'),JSON.stringify({
      userId,admin:{address:admin},wallets:[],holderWallets:[],
      archivedWallets:[{address:source,archivedAt:'2024-01-01T00:00:00Z'}],recoveryCustodyConsent:consent,
    }))
  }
  test('does not accept custody without an explicit recorded agreement',()=>{
    expect(()=>issueCustodyConsent(false)).toThrow('RECOVERY_CUSTODY_TERMS_NOT_ACCEPTED')
    expect(verifiedCustodyConsent(null,new Date(Date.now()-72*3600_000).toISOString())).toBeNull()
  })
  test('requires payee separation from fee revenue wallet',()=>{
    process.env.PLATFORM_RECOVERY_PAYEE_WALLET=fees
    expect(()=>issueCustodyConsent(true)).toThrow('CUSTOMER_CUSTODY_MUST_NOT_MIX_WITH_PLATFORM_FEES')
  })
  test('rejects 47 hours and permits consented 49-hour ENDED session',()=>{
    const past=new Date(Date.now()-100*3600_000)
    const consent=issueCustodyConsent(true,past)
    saveSession(new Date(Date.now()-47*3600_000).toISOString(),consent)
    expect(getEligibleSweepDestination(record)).toBeNull()
    fs.unlinkSync(path.join(directory,sessionId+'.recovery-window.json'))
    saveSession(new Date(Date.now()-49*3600_000).toISOString(),consent)
    expect(getEligibleSweepDestination(record)?.toBase58()).toBe(payee)
  })
  test('rejects existing sessions with no consent or changed payee',()=>{
    saveSession(new Date(Date.now()-72*3600_000).toISOString(),null)
    expect(getEligibleSweepDestination(record)).toBeNull()
    const consent=issueCustodyConsent(true,new Date(Date.now()-100*3600_000))
    saveSession(new Date(Date.now()-72*3600_000).toISOString(),consent)
    process.env.PLATFORM_RECOVERY_PAYEE_WALLET=Keypair.generate().publicKey.toBase58()
    expect(getEligibleSweepDestination(record)).toBeNull()
  })
  test('never sweeps active or interrupted session wallet',()=>{
    const consent=issueCustodyConsent(true,new Date(Date.now()-100*3600_000))
    saveSession(new Date(Date.now()-72*3600_000).toISOString(),consent)
    fs.writeFileSync(path.join(directory,sessionId+'.interrupted'),'interrupted')
    expect(getEligibleSweepDestination(record)).toBeNull()
  })
  test('prepares once, confirms and prevents double signature / changed SOL claim',()=>{
    const x=prepareCustodyIntent(sessionId,source,payee,12000)
    expect(x.accounting).toBe('customer_funds_held')
    expect(prepareCustodyIntent(sessionId,source,payee,12000)).toEqual(x)
    expect(()=>prepareCustodyIntent(sessionId,source,payee,13000)).toThrow()
    const signature='1'.repeat(88)
    expect(confirmCustodyIntent(sessionId,source,signature).state).toBe('confirmed')
    expect(readCustodyIntent(sessionId,source)?.signature).toBe(signature)
    expect(()=>confirmCustodyIntent(sessionId,source,'2'.repeat(88))).toThrow()
    expect(custodyOperationId(sessionId,source)).toMatch(/^atomic_[0-9a-f]{40}$/)
  })
  test('records token amounts without assigning ownership to platform revenue',()=>{
    const ata=Keypair.generate().publicKey.toBase58()
    const mint=Keypair.generate().publicKey.toBase58()
    const tokenAccount=Keypair.generate().publicKey.toBase58()
    const programId=Keypair.generate().publicKey.toBase58()
    const item={sessionId,sourceWallet:source,sourceTokenAccount:tokenAccount,
      destinationTokenAccount:ata,custodyPayee:payee,mint,programId,rawAmount:'250000'}
    const a=prepareTokenCustodyIntent(item)
    expect(a.accounting).toBe('customer_tokens_held')
    expect(prepareTokenCustodyIntent(item)).toEqual(a)
    expect(()=>prepareTokenCustodyIntent({...item,rawAmount:'250001'})).toThrow()
    const signature='3'.repeat(88)
    expect(confirmTokenCustodyIntent(sessionId,tokenAccount,signature).state).toBe('confirmed')
    expect(readTokenCustodyIntent(sessionId,tokenAccount)?.signature).toBe(signature)
    expect(tokenOperationId(sessionId,tokenAccount)).toMatch(/^atomic_[0-9a-f]{40}$/)
  })
})
