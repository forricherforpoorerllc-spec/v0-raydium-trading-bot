/** Server-issued provenance for wallets made through the platform UI.
 * Client-supplied private keys are never accepted as platform-generated merely
 * because a caller sets generatedForSession=true.
 */
import {createHmac,timingSafeEqual,randomUUID,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto'
import {assertRecoveryPersistentMount} from './recovery-storage'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'
import {getSessionAuthSecret} from './user-id'
import {issueTemporaryCustodyAuthorization,verifyTemporaryCustodyAuthorization,TemporaryCustodyAuthorization} from './temporary-custody-authorization'
import {TEMPORARY_SESSION_IDLE_MS} from './temporary-session-lease'

const PROOF_MAX_AGE_MS=24*60*60*1000
type WalletRole='admin'|'trading'
const toMessage=(uid:string,role:WalletRole,address:string,createdAt:number)=>
  ['wallet-created-v1',uid,role,address,String(createdAt)].join(':')

function signature(uid:string,role:WalletRole,address:string,issued:number):string{
  const secret=getSessionAuthSecret()
  if(!secret)throw Error('SESSION_AUTH_SECRET_REQUIRED_FOR_GENERATED_WALLETS')
  return createHmac('sha256',secret).update(toMessage(uid,role,address,issued)).digest('hex')
}
export type IssuedPlatformWallet={
  number:number
  address:string
  privateKey:string
  generationTimestamp:string
  platformProof:string
}
export function issuePlatformWallets(
  uid:string,role:WalletRole,count:number,now=Date.now(),
):IssuedPlatformWallet[]{
  if(!/^[0-9a-f]{32}$/.test(uid)||!['admin','trading'].includes(role)||
     !Number.isSafeInteger(count)||count<1||count>100||
     !Number.isSafeInteger(now)||now<=0)throw Error('INVALID_PLATFORM_WALLET_ISSUANCE')
  if(role==='admin'&&count!==1)throw Error('INVALID_PLATFORM_ADMIN_WALLET_COUNT')
  return Array.from({length:count},(_,i)=>{
    const key=Keypair.generate(),address=key.publicKey.toBase58()
    const proof=`v1.${now}.${signature(uid,role,address,now)}`
    return {
      number:role==='admin'?0:i+1,
      address,privateKey:bs58.encode(key.secretKey),
      generationTimestamp:new Date(now).toISOString(),
      platformProof:proof,
    }
  })
}
export function verifyPlatformWalletProof(
  uid:string,role:WalletRole,address:string,proof:string|undefined,now=Date.now(),
):boolean{
  if(!proof||!getSessionAuthSecret())return false
  const match=/^v1\.([0-9]{1,16})\.([0-9a-f]{64})$/.exec(proof)
  if(!match)return false
  const issued=Number(match[1])
  if(!Number.isSafeInteger(issued)||issued<=0||issued>now+120_000||
     now-issued>PROOF_MAX_AGE_MS)return false
  const expected=Buffer.from(signature(uid,role,address,issued),'hex')
  const received=Buffer.from(match[2],'hex')
  return expected.length===received.length&&timingSafeEqual(expected,received)
}
/** Durable one-time claim. A key issued for one session must never be
 * silently reused in another independently expiring customer session.
 */
export function claimPlatformWalletProof(
  uid:string,role:WalletRole,address:string,proof:string|undefined,
  sessionId:string,sessionDir:string,now=Date.now(),
):void{
  if(!verifyPlatformWalletProof(uid,role,address,proof,now))
    throw Error('UNVERIFIED_PLATFORM_WALLET_PROOF')
  // Issued temporary keys cannot be claimed into a NEW session after their
  // 12-hour unassigned recovery window. The older 24h HMAC proof TTL is
  // deliberately not sufficient to bypass a due automatic recovery.
  const issued=Number(/^v1\.([0-9]{1,16})\./.exec(proof||'')?.[1])
  if(!Number.isSafeInteger(issued)||now>=issued+TEMPORARY_SESSION_IDLE_MS)
    throw Error('PLATFORM_WALLET_TEMPORARY_CLAIM_EXPIRED')
  if(!/^[a-zA-Z0-9_.-]{1,128}$/.test(sessionId))
    throw Error('INVALID_PLATFORM_WALLET_SESSION')
  const dir=path.join(sessionDir,'.platform-issued-wallet-claims')
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const file=path.join(dir,address+'.claimed')
  let fd:number
  try{fd=fs.openSync(file,'wx',0o600)}
  catch(e:any){
    if(e.code==='EEXIST')throw Error('PLATFORM_WALLET_ALREADY_ASSIGNED_TO_A_SESSION')
    throw e
  }
  try{
    fs.writeFileSync(fd,JSON.stringify({version:1,uid,role,address,sessionId,claimedAt:new Date(now).toISOString(),nonce:randomUUID()})+'\n')
    fs.fsyncSync(fd)
  }finally{fs.closeSync(fd)}
  const dfd=fs.openSync(dir,'r')
  try{fs.fsyncSync(dfd)}finally{fs.closeSync(dfd)}
}

/** Wallets shown by the platform before the customer creates a session may
 * already be funded. Their signing keys therefore MUST be durably backed up
 * before issuance, not only when the customer clicks Create Session.
 * This vault is separate from the append-only per-session recovery CSV.
 */
export type PendingIssuedWallet={
  userId:string;role:WalletRole;publicKey:string;createdAt:string
  assigned:boolean;expired:boolean;recoveryAuthorized:boolean
}
function vaultRoot(sessionDir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions')):string{
  return path.join(sessionDir,'.pending-platform-wallets')
}
function encryptionKey():Buffer{
  const hex=process.env.SESSION_ENCRYPTION_KEY
  if(!hex||!/^[0-9a-fA-F]{64}$/.test(hex))throw Error('PLATFORM_WALLET_VAULT_ENCRYPTION_REQUIRED')
  return Buffer.from(hex,'hex')
}
function seal(plain:string):string{
  const iv=randomBytes(16)
  const cipher=createCipheriv('aes-256-gcm',encryptionKey(),iv)
  const encrypted=Buffer.concat([cipher.update(plain,'utf8'),cipher.final()])
  return iv.toString('hex')+':'+cipher.getAuthTag().toString('hex')+':'+encrypted.toString('hex')
}
function openSealed(ciphertext:string):string{
  const [iv,tag,encrypted]=ciphertext.split(':')
  if(!/^[0-9a-f]{32}$/i.test(iv||'')||!/^[0-9a-f]{32}$/i.test(tag||'')||
    !/^[0-9a-f]+$/i.test(encrypted||''))throw Error('PLATFORM_WALLET_VAULT_CORRUPT')
  const decipher=createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(iv,'hex'))
  decipher.setAuthTag(Buffer.from(tag,'hex'))
  return Buffer.concat([decipher.update(Buffer.from(encrypted,'hex')),decipher.final()]).toString('utf8')
}
type PendingFile={
  version:1;userId:string;role:WalletRole;publicKey:string;createdAt:string
  encryptedPrivateKey:string
  temporaryCustodyAuthorization?:TemporaryCustodyAuthorization
}
export function backupPendingPlatformWallets(
  uid:string,role:WalletRole,wallets:IssuedPlatformWallet[],
  sessionDir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
  temporaryRecoveryAccepted=false,
):void{
  if(process.env.NODE_ENV==='production')assertRecoveryPersistentMount()
  if(!/^[0-9a-f]{32}$/.test(uid)||!['admin','trading'].includes(role))
    throw Error('INVALID_PENDING_PLATFORM_WALLET_RECORD')
  const dir=vaultRoot(sessionDir)
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  for(const wallet of wallets){
    const key=Keypair.fromSecretKey(bs58.decode(wallet.privateKey))
    if(key.publicKey.toBase58()!==wallet.address||
      !verifyPlatformWalletProof(uid,role,wallet.address,wallet.platformProof))
      throw Error('UNVERIFIED_PENDING_PLATFORM_WALLET')
    const record:PendingFile={version:1,userId:uid,role,publicKey:wallet.address,
      createdAt:wallet.generationTimestamp,encryptedPrivateKey:seal(wallet.privateKey),
      ...(temporaryRecoveryAccepted?{temporaryCustodyAuthorization:
        issueTemporaryCustodyAuthorization(true,new Date(wallet.generationTimestamp))}:{})}
    const file=path.join(dir,wallet.address+'.json')
    let fd:number
    try{fd=fs.openSync(file,'wx',0o600)}
    catch(e:any){if(e.code==='EEXIST')throw Error('PENDING_PLATFORM_WALLET_ALREADY_BACKED_UP');throw e}
    try{fs.writeFileSync(fd,JSON.stringify(record)+'\n');fs.fsyncSync(fd)}
    finally{fs.closeSync(fd)}
    // Confirm the original key can be recovered before returning it for funding.
    const saved=JSON.parse(fs.readFileSync(file,'utf8')) as PendingFile
    if(saved.userId!==uid||saved.publicKey!==wallet.address||
       openSealed(saved.encryptedPrivateKey)!==wallet.privateKey)
      throw Error('PLATFORM_WALLET_VAULT_READBACK_FAILED')
  }
  const fd=fs.openSync(dir,'r')
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
/** Public-only owner directory: unassigned generated wallets can be the user's
 * only persisted account, and must still appear in the owner dashboard. */
export function listPendingPlatformWalletUsers(
  sessionDir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
):string[]{
  const folder=vaultRoot(sessionDir)
  if(!fs.existsSync(folder))return []
  const users=new Set<string>()
  for(const file of fs.readdirSync(folder).filter(x=>x.endsWith('.json'))){
    const row=JSON.parse(fs.readFileSync(path.join(folder,file),'utf8')) as PendingFile
    if(row.version!==1||!row.publicKey||file!==row.publicKey+'.json'||
       !/^[0-9a-f]{32}$/.test(row.userId))throw Error('INVALID_PENDING_WALLET_OWNER_DIRECTORY')
    users.add(row.userId)
  }
  return [...users]
}
export function readPendingPlatformWallets(
  userId:string,now=Date.now(),
  sessionDir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
):PendingIssuedWallet[]{
  // Legacy recovery inventories can use non-hex safe IDs. They cannot have
  // newly issued temporary wallets; preserve their existing owner reads.
  if(!/^[0-9a-f]{32}$/.test(userId))return []
  const dir=vaultRoot(sessionDir)
  if(!fs.existsSync(dir))return []
  const assignedDir=path.join(sessionDir,'.platform-issued-wallet-claims')
  const results:PendingIssuedWallet[]=[]
  for(const file of fs.readdirSync(dir)){
    if(!file.endsWith('.json'))continue
    const raw=JSON.parse(fs.readFileSync(path.join(dir,file),'utf8')) as PendingFile
    if(raw.version!==1||!raw.publicKey||!Number.isFinite(Date.parse(raw.createdAt))||
       (raw.role!=='admin'&&raw.role!=='trading'))
      throw Error('INVALID_PENDING_PLATFORM_WALLET_RECORD')
    if(raw.userId!==userId)continue
    const claimed=path.join(assignedDir,raw.publicKey+'.claimed')
    let assigned=false
    if(fs.existsSync(claimed)){
      const claim=JSON.parse(fs.readFileSync(claimed,'utf8'))
      if(claim.uid!==userId||claim.address!==raw.publicKey)
        throw Error('MISMATCHED_PLATFORM_WALLET_CLAIM')
      assigned=fs.existsSync(path.join(sessionDir,claim.sessionId+'_session.json'))||
        fs.existsSync(path.join(sessionDir,'.temporary-token-launches',claim.sessionId+'.json'))
    }
    results.push({userId,role:raw.role,publicKey:raw.publicKey,createdAt:raw.createdAt,
      assigned,expired:now>=Date.parse(raw.createdAt)+12*60*60*1000,
      recoveryAuthorized:verifyTemporaryCustodyAuthorization(raw.temporaryCustodyAuthorization,
        raw.createdAt,new Date(Date.parse(raw.createdAt)+12*60*60*1000).toISOString(),now)})
  }
  return results
}
/** Do not expose this function through a customer or owner HTTP response.
 * It is for independently verified recovery operations only. */
export function readPendingPlatformWalletKey(
  uid:string,address:string,
  sessionDir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
):Keypair{
  if(!/^[0-9a-f]{32}$/.test(uid)||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address))
    throw Error('INVALID_PENDING_WALLET_ID')
  const saved=JSON.parse(fs.readFileSync(path.join(vaultRoot(sessionDir),address+'.json'),'utf8')) as PendingFile
  if(saved.userId!==uid||saved.publicKey!==address)throw Error('PENDING_WALLET_OWNER_MISMATCH')
  const key=Keypair.fromSecretKey(bs58.decode(openSealed(saved.encryptedPrivateKey)))
  if(key.publicKey.toBase58()!==address)throw Error('PENDING_PLATFORM_WALLET_KEY_MISMATCH')
  return key
}
