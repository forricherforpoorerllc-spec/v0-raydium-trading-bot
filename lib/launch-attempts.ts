/**
 * Crash-resistant launch request registry. No wallet keys, raw request payloads,
 * signed transactions, or authentication tokens are persisted here.
 * Source of transaction truth remains the custody/trade signature journals.
 */
import fs from 'fs'
import path from 'path'
import {createHash,randomBytes} from 'crypto'

export type LaunchOperation = 'pumpfun' | 'mint-only' | 'raydium-pool' | 'pumpswap-pool' | 'launchlab-standard'
export type LaunchAttemptState = 'reserved' | 'prepared' | 'possible_submission' |
  'needs_review' | 'confirmed' | 'rejected_before_submission'

export interface LaunchAttempt {
 version:1
 requestId:string
 ownerWallet:string
 operation?:LaunchOperation
 state:LaunchAttemptState
 createdAt:string
 updatedAt:string
 mintAddress?:string
 mintSignature?:string
 tokenStandard?:'spl'|'token2022'
 metadataUri?:string
 authorityErrors?:string[]
 poolId?:string
 bundleId?:string
 snipeCount?:number
 snipeBundleId?:string
 lpBurnStatus?:string
 lpBurnSignature?:string
 platformFeeStatus?:'confirmed'|'needs_review'|'not-charged'
 platformFeeSignature?:string
 /** Immutable pre-submission fee accounting; absent on historical separate-fee launches. */
 platformFeeMode?:'atomic-create'
 platformFeeLamports?:number
 platformFeeRecipient?:string
 postLaunchErrors?:string[]
 postLaunchTxs?:string[]
 snipeBundleStatus?:string
 tradingSessionId?:string
 note?:string
}

export class LaunchAttemptConflict extends Error {
 constructor(public readonly existingRequestId:string,public readonly state:string){
  super('LAUNCH_ALREADY_RECORDED: use the existing recovery reference; never submit a duplicate launch')
 }
}

function validateId(id:string):string {
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
  throw new Error('LAUNCH_INVALID_REQUEST_ID')
 return id.toLowerCase()
}
function userFolder(userId:string):string {
 if(!userId || userId.length>256)throw new Error('LAUNCH_INVALID_USER')
 const opaque=createHash('sha256').update(userId).digest('hex')
 const root=path.resolve(process.env.SESSION_DIR || path.join(process.cwd(),'sessions'),'.launch-attempts')
 const folder=path.join(root,opaque)
 fs.mkdirSync(folder,{recursive:true,mode:0o700})
 return folder
}
function recordPath(folder:string,id:string):string {
 return path.join(folder,validateId(id)+'.json')
}
function durableWrite(file:string,value:LaunchAttempt,exclusive=false):void {
 const temp=file+'.'+process.pid+'.'+randomBytes(4).toString('hex')+'.tmp'
 const fd=fs.openSync(temp,'wx',0o600)
 try {fs.writeFileSync(fd,JSON.stringify(value),'utf8');fs.fsyncSync(fd)}
 finally {fs.closeSync(fd)}
 try {
  if(exclusive){
   // Never replace a different operation's record.
   fs.linkSync(temp,file)
  } else fs.renameSync(temp,file)
  const dirfd=fs.openSync(path.dirname(file),'r')
  try{fs.fsyncSync(dirfd)}finally{fs.closeSync(dirfd)}
 } finally {try{fs.unlinkSync(temp)}catch{}}
}
function read(file:string):LaunchAttempt|null {
 try{
  const value=JSON.parse(fs.readFileSync(file,'utf8'))
  if(value.version!==1 || typeof value.requestId!=='string' ||
     !['reserved','prepared','possible_submission','needs_review','confirmed','rejected_before_submission'].includes(value.state))
    throw new Error('LAUNCH_ATTEMPT_CORRUPT')
  return value
 }catch(e:any){if(e?.code==='ENOENT')return null;throw e}
}
function fsyncFolder(folder:string):void {
 const fd=fs.openSync(folder,'r')
 try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
export function findLaunchAttempt(userId:string,id:string):LaunchAttempt|null {
 return read(recordPath(userFolder(userId),id))
}
/**
 * File-system exclusive lock enforces at most one pending launch per user on
 * the shared persistent volume. We never silently expire an unknown attempt.
 */
export function reserveLaunchAttempt(userId:string,id:string,ownerWallet:string,operation?:LaunchOperation):LaunchAttempt {
 const folder=userFolder(userId)
 const file=recordPath(folder,id)
 const prev=read(file)
 if(prev)throw new LaunchAttemptConflict(prev.requestId,prev.state)
 if(!ownerWallet || ownerWallet.length>64)throw new Error('LAUNCH_INVALID_OWNER_WALLET')
 const lock=path.join(folder,'active.lock')
 let fd:number
 try{fd=fs.openSync(lock,'wx',0o600)}
 catch(e:any){
  if(e?.code!=='EEXIST')throw e
  let activeId='unavailable'
  try{activeId=fs.readFileSync(lock,'utf8').trim()||'unavailable'}catch{}
  const active=activeId==='unavailable'?null:read(recordPath(folder,activeId))
  throw new LaunchAttemptConflict(activeId,active?.state || 'needs_review')
 }
 try{
  fs.writeFileSync(fd,id,'utf8');fs.fsyncSync(fd)
 }finally{fs.closeSync(fd)}
 fsyncFolder(folder)
 const now=new Date().toISOString()
 const value:LaunchAttempt={version:1,requestId:validateId(id),ownerWallet,
  state:'reserved',operation,createdAt:now,updatedAt:now}
 try{durableWrite(file,value,true)}
 catch(e){
  // Fail closed: preserve the active lock until an operator reconciles.
  throw e
 }
 return value
}
export function updateLaunchAttempt(
 userId:string,id:string,updates:Pick<LaunchAttempt,'state'|'mintAddress'|'mintSignature'|'tokenStandard'|'metadataUri'|'authorityErrors'|'postLaunchTxs'|'poolId'|'bundleId'|'snipeCount'|'snipeBundleId'|'note'|'platformFeeStatus'|'platformFeeSignature'|'platformFeeMode'|'platformFeeLamports'|'platformFeeRecipient'>,
):LaunchAttempt {
 const folder=userFolder(userId),file=recordPath(folder,id)
 const previous=read(file)
 if(!previous)throw new Error('LAUNCH_ATTEMPT_NOT_FOUND')
 if(previous.state==='confirmed'||previous.state==='rejected_before_submission')
  throw new Error('LAUNCH_ATTEMPT_TERMINAL')
 if(previous.platformFeeMode==='atomic-create'){
   if(updates.platformFeeMode!==undefined&&updates.platformFeeMode!==previous.platformFeeMode)
     throw Error('LAUNCH_ATOMIC_FEE_MODE_IMMUTABLE')
   if(updates.platformFeeLamports!==undefined&&updates.platformFeeLamports!==previous.platformFeeLamports)
     throw Error('LAUNCH_ATOMIC_FEE_AMOUNT_IMMUTABLE')
   if(updates.platformFeeRecipient!==undefined&&updates.platformFeeRecipient!==previous.platformFeeRecipient)
     throw Error('LAUNCH_ATOMIC_FEE_RECIPIENT_IMMUTABLE')
   if(updates.platformFeeSignature!==undefined&&
      previous.platformFeeSignature&&updates.platformFeeSignature!==previous.platformFeeSignature)
     throw Error('LAUNCH_ATOMIC_FEE_SIGNATURE_IMMUTABLE')
 }
 if(updates.platformFeeMode==='atomic-create'){
   if(!Number.isSafeInteger(updates.platformFeeLamports)||
     (updates.platformFeeLamports||0)<1||
     !updates.platformFeeRecipient||!updates.platformFeeSignature)
     throw Error('LAUNCH_ATOMIC_FEE_RECEIPT_EXPECTATION_INCOMPLETE')
 }
 const next:LaunchAttempt={...previous,...updates,updatedAt:new Date().toISOString()}
 durableWrite(file,next)
 // Only definitive confirmations or rejects before any possible submission
 // release the single-flight lock. Unknown outcomes always remain blocked.
 if(next.state==='confirmed' || next.state==='rejected_before_submission'){
  const lock=path.join(folder,'active.lock')
  if(fs.readFileSync(lock,'utf8').trim()!==id)throw new Error('LAUNCH_LOCK_MISMATCH')
  fs.unlinkSync(lock)
  fsyncFolder(folder)
 }
 return next
}

/** Durable informational post-launch outcome, recorded AFTER the pool/mint
 * has already reached confirmed state. Does not change that terminal state or
 * re-open the request; never stores wallet keys or signed transaction bytes.
 */
export function recordConfirmedLaunchOutcome(
 userId:string,id:string,
 updates:Pick<LaunchAttempt,'note'|'lpBurnStatus'|'lpBurnSignature'|'postLaunchErrors'|
  'postLaunchTxs'|'snipeBundleStatus'|'snipeCount'|'snipeBundleId'|'tradingSessionId'|'platformFeeStatus'|'platformFeeSignature'|
  'mintAddress'|'mintSignature'|'tokenStandard'|'metadataUri'|'authorityErrors'>,
):LaunchAttempt {
 const folder=userFolder(userId),file=recordPath(folder,id)
 const previous=read(file)
 if(!previous || previous.state!=='confirmed')
  throw new Error('LAUNCH_FOLLOWUP_REQUIRES_CONFIRMED_MINT_OR_POOL')
 const next:LaunchAttempt={...previous,...updates,updatedAt:new Date().toISOString()}
 durableWrite(file,next)
 return next
}
