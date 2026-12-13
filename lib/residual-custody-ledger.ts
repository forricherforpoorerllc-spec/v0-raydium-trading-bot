/** Durable, key-free record of customer-owned residual SOL moved into segregated custody.
 * An intent is written before any signed transfer; on restart the original
 * signed signature is reconciled rather than automatically issuing a second.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { RESIDUAL_CUSTODY_POLICY_VERSION } from './residual-custody-policy'
type IntentState = 'prepared' | 'confirmed'
export interface ResidualCustodyIntent {
  version: 1
  sessionId: string
  sourceWallet: string
  custodyPayee: string
  archivalPolicy: typeof RESIDUAL_CUSTODY_POLICY_VERSION
  asset: 'SOL'
  lamports: number
  state: IntentState
  createdAt: string
  confirmedAt?: string
  signature?: string
  /** Each record remains a liability to the former session user. */
  accounting: 'customer_funds_held'
}
function dir():string {
  const root=process.env.SESSION_DIR
  if(!root || !path.isAbsolute(root))throw Error('PERSISTENT_SESSION_DIR_REQUIRED')
  const folder=path.join(root,'.residual-custody')
  fs.mkdirSync(folder,{recursive:true,mode:0o700})
  return folder
}
function fileFor(sessionId:string,sourceWallet:string):string{
  if(!/^[A-Za-z0-9_.-]{1,128}$/.test(sessionId) ||
     !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(sourceWallet))
    throw Error('INVALID_CUSTODY_LEDGER_ID')
  return path.join(dir(),sessionId+'__'+sourceWallet+'.json')
}
function syncParent(file:string):void {
  const fd=fs.openSync(path.dirname(file),'r')
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function read(file:string):ResidualCustodyIntent|null{
  try{
    const v=JSON.parse(fs.readFileSync(file,'utf8')) as ResidualCustodyIntent
    if(v.version!==1 || v.accounting!=='customer_funds_held' ||
       v.asset!=='SOL' || !Number.isSafeInteger(v.lamports) || v.lamports<1 ||
       !['prepared','confirmed'].includes(v.state))throw Error('CUSTODY_LEDGER_CORRUPTED')
    return v
  }catch(e:any){if(e.code==='ENOENT')return null;throw e}
}
function replace(file:string,intent:ResidualCustodyIntent):void{
  const temp=file+'.'+randomBytes(6).toString('hex')+'.tmp'
  try{
    const fd=fs.openSync(temp,'wx',0o600)
    try{fs.writeFileSync(fd,JSON.stringify(intent));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
    fs.renameSync(temp,file);syncParent(file)
  }finally{try{fs.unlinkSync(temp)}catch{}}
}
export function custodyOperationId(sessionId:string,sourceWallet:string):string{
  return 'atomic_'+createHash('sha256').update('residual-custody-v1:'+sessionId+':'+sourceWallet).digest('hex').slice(0,40)
}
export function readCustodyIntent(sessionId:string,sourceWallet:string):ResidualCustodyIntent|null{
  return read(fileFor(sessionId,sourceWallet))
}
export function prepareCustodyIntent(sessionId:string,sourceWallet:string,
  payee:string,lamports:number):ResidualCustodyIntent {
  if(!Number.isSafeInteger(lamports)||lamports<1)throw Error('INVALID_RESIDUAL_AMOUNT')
  const file=fileFor(sessionId,sourceWallet)
  const prior=read(file)
  if(prior){
    if(prior.sessionId!==sessionId || prior.sourceWallet!==sourceWallet ||
       prior.custodyPayee!==payee || prior.lamports!==lamports)
      throw Error('EXISTING_CUSTODY_INTENT_MISMATCH')
    return prior
  }
  const intent:ResidualCustodyIntent={
    version:1,sessionId,sourceWallet,custodyPayee:payee,
    archivalPolicy:RESIDUAL_CUSTODY_POLICY_VERSION,asset:'SOL',lamports,
    state:'prepared',createdAt:new Date().toISOString(),accounting:'customer_funds_held',
  }
  const fd=fs.openSync(file,'wx',0o600)
  try{fs.writeFileSync(fd,JSON.stringify(intent));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  syncParent(file)
  return intent
}
export function confirmCustodyIntent(sessionId:string,sourceWallet:string,signature:string):ResidualCustodyIntent{
  if(!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(signature))throw Error('INVALID_CUSTODY_SIGNATURE')
  const file=fileFor(sessionId,sourceWallet)
  const intent=read(file)
  if(!intent)throw Error('CUSTODY_INTENT_NOT_FOUND')
  if(intent.state==='confirmed'){
    if(intent.signature!==signature)throw Error('CUSTODY_INTENT_SIGNATURE_MISMATCH')
    return intent
  }
  const confirmed={...intent,state:'confirmed' as const,signature,confirmedAt:new Date().toISOString()}
  replace(file,confirmed)
  return confirmed
}
