/** Eligibility for unattended recovery of platform-generated keys after a
 * 12-hour temporary lease. Historical archived-only consent is NOT enough.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import {PublicKey} from '@solana/web3.js'
import {assessTemporaryWalletScope} from './temporary-wallet-inventory'
import {readTemporaryLease,isTemporaryLeaseExpired} from './temporary-session-lease'
import {verifiedTemporaryFullCustodyConsent} from './residual-custody-policy'
import {userRecoveredSession} from './recovery-window'

export type TemporarySweepRecord={sessionId:string;userId:string;publicKey:string;role:string;lap?:number}
export function getEligibleTemporarySweepDestination(
 record:TemporarySweepRecord,
 dir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
 now=Date.now(),
):PublicKey|null{
 try{
  if(!/^[A-Za-z0-9_.-]{1,128}$/.test(record.sessionId)||
     !['admin','trading','mint'].includes(record.role))return null
  const scope=assessTemporaryWalletScope(record,now,dir)
  if(!scope.temporarySession||!scope.expired||!scope.recoveryCandidate||
     scope.origin!=='verified_generated')return null
  const lease=readTemporaryLease(record.sessionId,dir)
  if(!lease||!lease.expiredAt||!isTemporaryLeaseExpired(lease,now)||
     Date.parse(lease.expiredAt)<Date.parse(lease.expiresAt))return null
  if(fs.existsSync(path.join(dir,record.sessionId+'.pid'))||
     fs.existsSync(path.join(dir,record.sessionId+'.interrupted'))||
     userRecoveredSession(record.sessionId,dir))return null
  const session=JSON.parse(fs.readFileSync(path.join(dir,record.sessionId+'_session.json'),'utf8'))
  if(session.userId!==record.userId||
     (session.rotation?.stage&&session.rotation.stage!=='complete'))return null
  return verifiedTemporaryFullCustodyConsent(
   session.temporaryFullCustodyConsent,lease.expiresAt,now)
 }catch{return null}
}
