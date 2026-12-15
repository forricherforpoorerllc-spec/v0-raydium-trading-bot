import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {Keypair} from '@solana/web3.js'
import {createTemporaryLease,markTemporaryLeaseExpired,TEMPORARY_SESSION_IDLE_MS} from '@/lib/temporary-session-lease'
import {getEligibleSweepDestination} from '@/lib/auto-sweep-guards'
import {issueTemporaryFullCustodyConsent,issueCustodyConsent} from '@/lib/residual-custody-policy'
const address=()=>Keypair.generate().publicKey.toBase58()
describe('12-hour all-generated-wallet sweep, new versioned consent',()=>{
 const saved={...process.env},id='temporary-recovery-qa',uid='1234567890abcdef1234567890abcdef'
 const admin=address(),active=address(),holder=address(),retired=address(),imported=address()
 const payee=address(),fee=address(),start=Date.UTC(2026,11,15,10)
 let dir:string
 const rec=(role:string,publicKey:string)=>({sessionId:id,userId:uid,role,publicKey,lap:0,createdAt:new Date(start).toISOString()})
 function write(consent:any,stage='complete'){
  fs.writeFileSync(path.join(dir,id+'_session.json'),JSON.stringify({
   userId:uid,admin:{address:admin,keyOrigin:'server_generated'},
   wallets:[{address:active,keyOrigin:'server_generated'},{address:imported,keyOrigin:'imported'}],
   holderWallets:[{address:holder,keyOrigin:'server_generated'}],
   archivedWallets:[{address:retired,keyOrigin:'server_generated'}],
   rotation:{stage},temporaryFullCustodyConsent:consent,
  }))
 }
 beforeEach(()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'temp-custody-'))
  Object.assign(process.env,{SESSION_DIR:dir,PLATFORM_RECOVERY_PAYEE_WALLET:payee,PLATFORM_FEE_WALLET:fee})
  createTemporaryLease(id,dir,start)
  write(issueTemporaryFullCustodyConsent(true,new Date(start)))
 })
 afterEach(()=>{process.env={...saved};fs.rmSync(dir,{recursive:true,force:true})})
 test('none qualify before durable expiry and confirmed worker stop',()=>{
  for(const key of [admin,active,holder,retired])
   expect(getEligibleSweepDestination(rec(key===admin?'admin':'trading',key),dir)).toBeNull()
 })
 test('all verified generated roles qualify after expiry; imported excluded',()=>{
  markTemporaryLeaseExpired(id,dir,start+TEMPORARY_SESSION_IDLE_MS)
  for(const key of [admin,active,holder,retired])
   expect(getEligibleSweepDestination(rec(key===admin?'admin':'trading',key),dir)?.toBase58()).toBe(payee)
  expect(getEligibleSweepDestination(rec('trading',imported),dir)).toBeNull()
 })
 test('old archived-only agreement does not authorize expanded sweep',()=>{
  markTemporaryLeaseExpired(id,dir,start+TEMPORARY_SESSION_IDLE_MS)
  write(issueCustodyConsent(true,new Date(start)))
  expect(getEligibleSweepDestination(rec('admin',admin),dir)).toBeNull()
  expect(getEligibleSweepDestination(rec('trading',holder),dir)).toBeNull()
 })
 test('worker marker and interrupted/unfinished rotation block eligibility',()=>{
  markTemporaryLeaseExpired(id,dir,start+TEMPORARY_SESSION_IDLE_MS)
  for(const suffix of ['.pid','.interrupted']){
   fs.writeFileSync(path.join(dir,id+suffix),'busy')
   expect(getEligibleSweepDestination(rec('admin',admin),dir)).toBeNull()
   fs.unlinkSync(path.join(dir,id+suffix))
  }
  write(issueTemporaryFullCustodyConsent(true,new Date(start)),'funding')
  expect(getEligibleSweepDestination(rec('trading',active),dir)).toBeNull()
 })
})
