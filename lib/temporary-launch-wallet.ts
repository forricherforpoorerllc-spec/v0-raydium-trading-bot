/** Public metadata linking a stand-alone token-creation wallet with its
 * temporary-use recovery reference. Private keys remain in the verified
 * encrypted recovery backup; this file carries NO signing authority.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import {createTemporaryLease,readTemporaryLease,isTemporaryLeaseExpired} from './temporary-session-lease'
import {issueTemporaryCustodyAuthorization,verifyTemporaryCustodyAuthorization,TemporaryCustodyAuthorization} from './temporary-custody-authorization'
import {randomUUID} from 'node:crypto'

export type TemporaryLaunchWallet={
 version:1;launchRecoveryId:string;userId:string;adminAddress:string
 adminOrigin:'verified_generated'|'external_imported'
 createdAt:string
 generatedAddresses?:string[]
 temporaryRecoveryConsent?:TemporaryCustodyAuthorization|null
}
const Keys=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/
function filePath(id:string,sessionDir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions')):string{
 if(!/^[a-zA-Z0-9_-]{8,128}$/.test(id))throw Error('INVALID_LAUNCH_RECOVERY_ID')
 return path.join(sessionDir,'.temporary-token-launches',id+'.json')
}
export function readTemporaryLaunchWallet(id:string,sessionDir?:string):TemporaryLaunchWallet|null{
 let file
 try{file=filePath(id,sessionDir)}catch{return null}
 try{
  const obj=JSON.parse(fs.readFileSync(file,'utf8')) as Partial<TemporaryLaunchWallet>
  if(obj.version!==1||obj.launchRecoveryId!==id||!obj.userId||
    !obj.adminAddress||!Number.isFinite(Date.parse(obj.createdAt||''))||
    (obj.adminOrigin!=='verified_generated'&&obj.adminOrigin!=='external_imported'))
   throw Error('INVALID_TEMPORARY_TOKEN_LAUNCH')
  if(obj.generatedAddresses!==undefined && (!Array.isArray(obj.generatedAddresses)||
    obj.generatedAddresses.some(x=>typeof x!=='string'||!Keys.test(x))||
    new Set(obj.generatedAddresses).size!==obj.generatedAddresses.length))
   throw Error('INVALID_TEMPORARY_LAUNCH_GENERATED_INVENTORY')
  return obj as TemporaryLaunchWallet
 }catch(e:any){if(e?.code==='ENOENT')return null;throw e}
}
export function recordTemporaryLaunchWallet(
 id:string,userId:string,adminAddress:string,origin:TemporaryLaunchWallet['adminOrigin'],
 sessionDir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),now=Date.now(),
 temporaryRecoveryAccepted=false,
):TemporaryLaunchWallet{
 if(!/^[0-9a-f]{32}$/.test(userId)||!adminAddress||!Number.isFinite(now)||now<=0)
  throw Error('INVALID_TEMPORARY_TOKEN_LAUNCH')
 const file=filePath(id,sessionDir)
 const data:TemporaryLaunchWallet={version:1,launchRecoveryId:id,userId,adminAddress,adminOrigin:origin,
  createdAt:new Date(now).toISOString(),
  generatedAddresses:origin==='verified_generated'?[adminAddress]:[],
  temporaryRecoveryConsent:temporaryRecoveryAccepted?
    issueTemporaryCustodyAuthorization(true,new Date(now)):null}
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
 // Create the lease first. Both sidecars must be durable before returning.
 createTemporaryLease(id,sessionDir,now)
 const fd=fs.openSync(file,'wx',0o600)
 try{fs.writeFileSync(fd,JSON.stringify(data)+'\n');fs.fsyncSync(fd)}
 finally{fs.closeSync(fd)}
 const dfd=fs.openSync(path.dirname(file),'r')
 try{fs.fsyncSync(dfd)}finally{fs.closeSync(dfd)}
 return data
}
export function assessStandaloneMintWallet(
 id:string,userId:string,publicKey:string,now=Date.now(),
 sessionDir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
):{
 temporarySession:boolean;expiresAt:string|null;expired:boolean
 origin:'verified_generated'|'external_imported'|'not_in_session'
 recoveryCandidate:boolean;transferAuthorized:boolean
}|null{
 const manifest=readTemporaryLaunchWallet(id,sessionDir)
 if(!manifest)return null
 const lease=readTemporaryLease(id,sessionDir)
 const verifiedGenerated=manifest.generatedAddresses?.includes(publicKey)===true ||
   (manifest.adminAddress===publicKey&&manifest.adminOrigin==='verified_generated')
 const linked=manifest.adminAddress===publicKey||verifiedGenerated
 if(!lease||manifest.userId!==userId||!linked)
  return {temporarySession:true,expiresAt:lease?.expiresAt||null,expired:false,
   origin:'not_in_session',recoveryCandidate:false,transferAuthorized:false}
 const expired=isTemporaryLeaseExpired(lease,now)
 return {temporarySession:true,expiresAt:lease.expiresAt,expired,
  origin:verifiedGenerated?'verified_generated':manifest.adminOrigin,
  recoveryCandidate:expired&&verifiedGenerated,
  transferAuthorized:expired&&verifiedGenerated&&
    verifyTemporaryCustodyAuthorization(manifest.temporaryRecoveryConsent,
      lease.createdAt,lease.expiresAt,now)}
}

/** Register server-created, pre-funded launch buyers before any signed send.
 * The verified wallet backup is authoritative for private keys; this public
 * manifest only records the eligible generated addresses for this launch. */
export function registerTemporaryLaunchGeneratedWallets(
 id:string,userId:string,addressList:string[],
 sessionDir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
):void{
 const file=filePath(id,sessionDir)
 const previous=readTemporaryLaunchWallet(id,sessionDir)
 if(!previous||previous.userId!==userId)throw Error('TEMPORARY_LAUNCH_MANIFEST_REQUIRED')
 if(!Array.isArray(addressList)||addressList.some(x=>!Keys.test(x)))
  throw Error('TEMPORARY_LAUNCH_GENERATED_WALLET_INVALID')
 const addresses=new Set(previous.generatedAddresses||(
  previous.adminOrigin==='verified_generated'?[previous.adminAddress]:[]))
 addressList.forEach(address=>addresses.add(address))
 const next:TemporaryLaunchWallet={...previous,generatedAddresses:[...addresses]}
 const tmp=file+'.'+randomUUID()+'.tmp'
 const fd=fs.openSync(tmp,'wx',0o600)
 try{fs.writeFileSync(fd,JSON.stringify(next)+'\n');fs.fsyncSync(fd)}
 finally{fs.closeSync(fd)}
 try{fs.renameSync(tmp,file)}finally{try{fs.unlinkSync(tmp)}catch{}}
 const dfd=fs.openSync(path.dirname(file),'r')
 try{fs.fsyncSync(dfd)}finally{fs.closeSync(dfd)}
}
