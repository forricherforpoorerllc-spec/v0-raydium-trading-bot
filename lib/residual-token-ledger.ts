/** Per-token account, key-free customer custody accounting. A successful
 * transfer retains a customer liability; it is never revenue.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'

export interface ResidualTokenRecord {
  version: 1
  sessionId: string
  sourceWallet: string
  sourceTokenAccount: string
  destinationTokenAccount: string
  custodyPayee: string
  mint: string
  programId: string
  rawAmount: string
  state: 'prepared' | 'confirmed'
  accounting: 'customer_tokens_held'
  createdAt: string
  signature?: string
  confirmedAt?: string
}
const id = (x:string) => {
  if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x))throw Error('INVALID_TOKEN_LEDGER_PUBKEY')
  return x
}
export const tokenOperationId = (sessionId:string, tokenAccount:string):string =>
  'atomic_'+createHash('sha256').update('residual-token-v1:'+sessionId+':'+id(tokenAccount))
    .digest('hex').slice(0,40)
function location(sessionId:string,tokenAccount:string):string{
  if(!/^[A-Za-z0-9_.-]{1,128}$/.test(sessionId))throw Error('INVALID_TOKEN_LEDGER_SESSION')
  const root=process.env.SESSION_DIR
  if(!root || !path.isAbsolute(root))throw Error('PERSISTENT_SESSION_DIR_REQUIRED')
  const dir=path.join(root,'.residual-custody','token')
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  return path.join(dir,sessionId+'__'+id(tokenAccount)+'.json')
}
function fsyncDirectory(file:string):void {
  const fd=fs.openSync(path.dirname(file),'r')
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function read(file:string):ResidualTokenRecord|null{
  try{
    const x=JSON.parse(fs.readFileSync(file,'utf8')) as ResidualTokenRecord
    if(x.version!==1 || x.accounting!=='customer_tokens_held' ||
       !['prepared','confirmed'].includes(x.state) ||
       !/^\d+$/.test(x.rawAmount))throw Error('TOKEN_LEDGER_INVALID')
    return x
  }catch(e:any){if(e.code==='ENOENT')return null;throw e}
}
function replace(file:string,x:ResidualTokenRecord):void{
  const temp=file+'.'+randomBytes(8).toString('hex')+'.tmp'
  try{
    const fd=fs.openSync(temp,'wx',0o600)
    try{fs.writeFileSync(fd,JSON.stringify(x));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
    fs.renameSync(temp,file);fsyncDirectory(file)
  }finally{try{fs.unlinkSync(temp)}catch{}}
}
export function readTokenCustodyIntent(sessionId:string,tokenAccount:string):ResidualTokenRecord|null {
  return read(location(sessionId,tokenAccount))
}
export function prepareTokenCustodyIntent(record:Omit<ResidualTokenRecord,'version'|'accounting'|'state'|'createdAt'>):ResidualTokenRecord{
  const file=location(record.sessionId,record.sourceTokenAccount)
  const existing=read(file)
  for(const k of ['sourceWallet','destinationTokenAccount','custodyPayee','mint','programId','rawAmount'] as const)
    if(existing && existing[k]!==record[k])throw Error('TOKEN_LEDGER_EXISTING_INTENT_MISMATCH')
  if(existing)return existing
  if(BigInt(record.rawAmount)<=0n)throw Error('TOKEN_LEDGER_ZERO_AMOUNT')
  for(const k of ['sourceWallet','destinationTokenAccount','custodyPayee','mint','programId'] as const)
    id(record[k])
  const value:ResidualTokenRecord={...record,version:1,accounting:'customer_tokens_held',state:'prepared',createdAt:new Date().toISOString()}
  const fd=fs.openSync(file,'wx',0o600)
  try{fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  fsyncDirectory(file)
  return value
}
export function confirmTokenCustodyIntent(sessionId:string,tokenAccount:string,signature:string):ResidualTokenRecord{
  if(!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(signature))throw Error('TOKEN_LEDGER_INVALID_SIGNATURE')
  const file=location(sessionId,tokenAccount)
  const prior=read(file)
  if(!prior)throw Error('TOKEN_LEDGER_INTENT_MISSING')
  if(prior.state==='confirmed'){
    if(prior.signature!==signature)throw Error('TOKEN_LEDGER_SIGNATURE_MISMATCH')
    return prior
  }
  const next:ResidualTokenRecord={...prior,state:'confirmed',signature,confirmedAt:new Date().toISOString()}
  replace(file,next)
  return next
}
