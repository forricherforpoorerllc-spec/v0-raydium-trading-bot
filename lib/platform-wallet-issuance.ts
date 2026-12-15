/** Server-issued provenance for wallets made through the platform UI.
 * Client-supplied private keys are never accepted as platform-generated merely
 * because a caller sets generatedForSession=true.
 */
import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'
import {getSessionAuthSecret} from './user-id'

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
