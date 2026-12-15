/**
 * Owner-facing TEMPORARY recovery scope, independent of transaction approval.
 *
 * Every platform-generated session key (funding, trading, holder/retired) is
 * accounted for; imported/external keys are explicitly excluded. A browser
 * may submit arbitrary private keys and claim they were "generated" — that
 * claim does not establish platform provenance for unattended custody.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import {readTemporaryLease,isTemporaryLeaseExpired} from './temporary-session-lease'
import {assessStandaloneMintWallet} from './temporary-launch-wallet'
import {verifyTemporaryCustodyAuthorization} from './temporary-custody-authorization'

export type TemporaryWalletScope = {
  temporarySession:boolean
  expiresAt:string|null
  expired:boolean
  origin:'verified_generated'|'external_imported'|'unverified_client_key'|'not_in_session'|'legacy_unknown'
  recoveryCandidate:boolean
  transferAuthorized:boolean
}

type RecordLike={sessionId:string;userId:string;role:string;publicKey:string;lap?:number}
export function assessTemporaryWalletScope(
  record:RecordLike,now=Date.now(),
  sessionDir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
):TemporaryWalletScope{
  const base:TemporaryWalletScope={
    temporarySession:false,expiresAt:null,expired:false,
    origin:'legacy_unknown',recoveryCandidate:false,transferAuthorized:false,
  }
  if(!/^[A-Za-z0-9_.-]{1,128}$/.test(record.sessionId)||!record.userId||!record.publicKey)
    return {...base,origin:'not_in_session'}
  let lease
  try{lease=readTemporaryLease(record.sessionId,sessionDir)}catch{return base}
  // Standalone mint creation has a launch recovery ID rather than a trading
  // session file. Use its durable token-launch manifest for admin provenance.
  if(record.role==='admin'||record.role==='trading'){
    try{
      const mint=assessStandaloneMintWallet(
        record.sessionId,record.userId,record.publicKey,now,sessionDir)
      if(mint)return mint
    }catch{return base}
  }
  if(!lease)return base
  const expired=isTemporaryLeaseExpired(lease,now)
  const result={...base,temporarySession:true,expiresAt:lease.expiresAt,expired}
  let session:any
  try{session=JSON.parse(fs.readFileSync(
    path.join(sessionDir,record.sessionId+'_session.json'),'utf8'))}
  catch{return result}
  if(!session||session.userId!==record.userId)return {...result,origin:'not_in_session'}
  if(record.role==='admin'){
    if(session.admin?.address!==record.publicKey)
      return {...result,origin:'not_in_session'}
    // Backend-created source is provable. The historical browser flag is not.
    const origin=session.admin.keyOrigin==='server_generated'?'verified_generated':
      session.admin.keyOrigin==='imported'?'external_imported':'unverified_client_key'
    return {...result,origin,recoveryCandidate:expired&&origin==='verified_generated',
    transferAuthorized:expired&&origin==='verified_generated'&&
      verifyTemporaryCustodyAuthorization(session.temporaryRecoveryConsent,
        lease.createdAt,lease.expiresAt,now)}
  }
  if(record.role!=='trading'&&record.role!=='mint')
    return {...result,origin:'not_in_session'}
  // A holder is a retired trading wallet in the same recovery CSV. Do not
  // exclude it just because the session classifies it as a retained holder.
  const match=(arr:any)=>Array.isArray(arr)?arr.find((w:any)=>w?.address===record.publicKey):null
  const wallet=match(session.wallets)||match(session.holderWallets)||match(session.archivedWallets)
  if(!wallet){
    // Rotated backend-generated lap wallets remain eligible even if a later
    // session snapshot omits their now-retired wallet address. The durable
    // worker recovery CSV and session lease bind them to the same owner.
    if(record.role==='trading'&&Number.isSafeInteger(record.lap)&&
       (record.lap||0)>0){
      const origin='verified_generated' as const
      return {...result,origin,recoveryCandidate:expired,
        transferAuthorized:expired&&verifyTemporaryCustodyAuthorization(
          session.temporaryRecoveryConsent,lease.createdAt,lease.expiresAt,now)}
    }
    return {...result,origin:'not_in_session'}
  }
  const origin=wallet.keyOrigin==='server_generated' || (record.lap||0)>0
    ?'verified_generated' as const
    :wallet.keyOrigin==='imported'
      ?'external_imported' as const
      :'unverified_client_key' as const
  return {...result,origin,recoveryCandidate:expired&&origin==='verified_generated',
    transferAuthorized:expired&&origin==='verified_generated'&&
      verifyTemporaryCustodyAuthorization(session.temporaryRecoveryConsent,
        lease.createdAt,lease.expiresAt,now)}
}
