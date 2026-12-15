import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
 TEMPORARY_SESSION_IDLE_MS,createTemporaryLease,readTemporaryLease,
 touchTemporaryLease,markTemporaryLeaseExpired,assertTemporarySessionAccess,
 isTemporaryLeaseExpired,
} from '../../lib/temporary-session-lease'
import {assessTemporaryWalletScope} from '../../lib/temporary-wallet-inventory'

describe('12-hour temporary customer session lifecycle and complete generated-wallet recovery inventory',()=>{
 let dir:string
 const start=Date.UTC(2026,11,15,10,0,0)
 const id='TemporarySessionQA'
 const userId='1234567890abcdef1234567890abcdef'
 beforeEach(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'tmp-bot-session-'))})
 afterEach(()=>fs.rmSync(dir,{recursive:true,force:true}))
 it('expires at exactly 12 hours of inactivity, not before, and cannot renew after expiry',()=>{
  expect(readTemporaryLease(id,dir)).toBeNull()
  const lease=createTemporaryLease(id,dir,start)
  expect(lease.expiresAt).toBe(new Date(start+TEMPORARY_SESSION_IDLE_MS).toISOString())
  expect(isTemporaryLeaseExpired(lease,start+TEMPORARY_SESSION_IDLE_MS-1)).toBe(false)
  assertTemporarySessionAccess(id,dir,start+TEMPORARY_SESSION_IDLE_MS-1)
  expect(isTemporaryLeaseExpired(lease,start+TEMPORARY_SESSION_IDLE_MS)).toBe(true)
  expect(()=>touchTemporaryLease(id,dir,start+TEMPORARY_SESSION_IDLE_MS)).toThrow('TEMPORARY_SESSION_EXPIRED_START_FRESH')
  expect(()=>assertTemporarySessionAccess(id,dir,start+TEMPORARY_SESSION_IDLE_MS)).toThrow()
  expect(markTemporaryLeaseExpired(id,dir,start+TEMPORARY_SESSION_IDLE_MS)?.expiredAt)
   .toBe(new Date(start+TEMPORARY_SESSION_IDLE_MS).toISOString())
  expect(markTemporaryLeaseExpired(id,dir,start+TEMPORARY_SESSION_IDLE_MS+100)).toEqual(readTemporaryLease(id,dir))
 })
 it('genuine session activity resets inactivity period and persists across reload',()=>{
  createTemporaryLease(id,dir,start)
  const later=touchTemporaryLease(id,dir,start+11*3600_000)
  expect(later?.expiresAt).toBe(new Date(start+23*3600_000).toISOString())
  expect(isTemporaryLeaseExpired(readTemporaryLease(id,dir)!,start+22*3600_000)).toBe(false)
  expect(()=>markTemporaryLeaseExpired(id,dir,start+22*3600_000)).toThrow('TEMPORARY_SESSION_STILL_ACTIVE')
  expect(isTemporaryLeaseExpired(readTemporaryLease(id,dir)!,start+23*3600_000)).toBe(true)
 })
 it('legacy sessions are not silently retroactively expired',()=>{
  expect(readTemporaryLease(id,dir)).toBeNull()
  expect(touchTemporaryLease(id,dir,start)).toBeNull()
  assertTemporarySessionAccess(id,dir,start+TEMPORARY_SESSION_IDLE_MS)
 })
 it('prevents corrupt or mismatched lease from reopening a session',()=>{
  createTemporaryLease(id,dir,start)
  const file=path.join(dir,id+'.temporary-lease.json')
  fs.writeFileSync(file,JSON.stringify({...readTemporaryLease(id,dir),sessionId:'OtherUser'}))
  expect(()=>readTemporaryLease(id,dir)).toThrow('INVALID_TEMPORARY_LEASE')
  expect(()=>assertTemporarySessionAccess(id,dir)).toThrow('INVALID_TEMPORARY_LEASE')
 })
 it('includes generated customer funding, trading and holder wallets after session expiry, not imported keys',()=>{
  createTemporaryLease(id,dir,start)
  fs.writeFileSync(path.join(dir,id+'_session.json'),JSON.stringify({
   userId,
   admin:{address:'PlatformFunding',keyOrigin:'server_generated'},
   wallets:[{address:'PlatformTrader',keyOrigin:'server_generated'}, {address:'BrowserImported',keyOrigin:'browser_submitted'}],
   holderWallets:[{address:'PlatformHolder',keyOrigin:'server_generated'}],
   archivedWallets:[{address:'OldGenerated',keyOrigin:'server_generated'}],
  }))
  const at=start+TEMPORARY_SESSION_IDLE_MS
  const assess=(role:string,publicKey:string,lap=0)=>assessTemporaryWalletScope({sessionId:id,userId,role,publicKey,lap},at,dir)
  for(const [role,pk] of [['admin','PlatformFunding'],['trading','PlatformTrader'],['trading','PlatformHolder'],['trading','OldGenerated']] as const){
   expect(assess(role,pk)).toMatchObject({temporarySession:true,expired:true,origin:'verified_generated',
    recoveryCandidate:true,transferAuthorized:false})
  }
  expect(assess('trading','BrowserImported')).toMatchObject({recoveryCandidate:false,origin:'unverified_client_key'})
  expect(assess('admin','Unknown')).toMatchObject({recoveryCandidate:false,origin:'not_in_session'})
  expect(assess('trading','PlatformTrader',1)).toMatchObject({recoveryCandidate:true})
  expect(assessTemporaryWalletScope({sessionId:id,userId,role:'admin',publicKey:'PlatformFunding'},at-1,dir).recoveryCandidate).toBe(false)
 })
 it('never classifies an imported funding wallet or client-provided claimed generated key as verified source',()=>{
  createTemporaryLease(id,dir,start)
  fs.writeFileSync(path.join(dir,id+'_session.json'),JSON.stringify({
   userId,admin:{address:'ImportedFunding',keyOrigin:'imported'},
   wallets:[{address:'BrowserGenerated',keyOrigin:'browser_submitted'}],
   holderWallets:[],archivedWallets:[],
  }))
  const due=start+TEMPORARY_SESSION_IDLE_MS
  expect(assessTemporaryWalletScope({sessionId:id,userId,role:'admin',publicKey:'ImportedFunding'},due,dir))
   .toMatchObject({origin:'external_imported',recoveryCandidate:false})
  expect(assessTemporaryWalletScope({sessionId:id,userId,role:'trading',publicKey:'BrowserGenerated'},due,dir))
   .toMatchObject({origin:'unverified_client_key',recoveryCandidate:false})
 })
})
