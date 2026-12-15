/** Temporary, per-session access lease.
 * The customer uses the trading system temporarily, not as a permanent wallet
 * custodian. Lease expiration affects NEW customer actions; it does NOT prove
 * any signed transactions are settled or authorize transfers to the platform.
 * Money-bearing session files are never rewritten by the lease manager.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { randomUUID } from 'node:crypto'

export const TEMPORARY_SESSION_IDLE_MS = 12 * 60 * 60 * 1000
export type TemporaryLease = {
  version:1
  sessionId:string
  createdAt:string
  lastActivityAt:string
  expiresAt:string
  expiredAt:null|string
}
function location(id:string,dir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions')):string{
  if(!/^[a-zA-Z0-9_.-]{1,128}$/.test(id)||id==='.'||id==='..')
    throw Error('INVALID_TEMPORARY_SESSION_ID')
  return path.join(dir,id+'.temporary-lease.json')
}
function validate(value:unknown,id:string):TemporaryLease{
  const l=value as Partial<TemporaryLease>|null
  if(!l||l.version!==1||l.sessionId!==id||
    typeof l.createdAt!=='string'||
    typeof l.lastActivityAt!=='string'||
    typeof l.expiresAt!=='string'||
    (l.expiredAt!==null&&typeof l.expiredAt!=='string'))
    throw Error('INVALID_TEMPORARY_LEASE')
  const created=Date.parse(l.createdAt),last=Date.parse(l.lastActivityAt),due=Date.parse(l.expiresAt)
  if(!Number.isFinite(created)||!Number.isFinite(last)||!Number.isFinite(due)||
      last<created||due!==last+TEMPORARY_SESSION_IDLE_MS||
      (l.expiredAt!==null&&!Number.isFinite(Date.parse(l.expiredAt))))
    throw Error('INVALID_TEMPORARY_LEASE')
  return l as TemporaryLease
}
export function readTemporaryLease(id:string,dir?:string):TemporaryLease|null{
  try{return validate(JSON.parse(fs.readFileSync(location(id,dir),'utf8')),id)}
  catch(e:any){if(e?.code==='ENOENT')return null;throw e}
}
export function isTemporaryLeaseExpired(lease:TemporaryLease,now=Date.now()):boolean{
  if(!Number.isFinite(now))throw Error('INVALID_TEMPORARY_LEASE_CLOCK')
  return lease.expiredAt!==null || now>=Date.parse(lease.expiresAt)
}
function durableWrite(file:string,lease:TemporaryLease,create=false):void{
  const dir=path.dirname(file)
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  if(create){
    const fd=fs.openSync(file,'wx',0o600)
    try{fs.writeFileSync(fd,JSON.stringify(lease)+'\n');fs.fsyncSync(fd)}
    finally{fs.closeSync(fd)}
  }else{
    const temp=path.join(dir,'.lease-'+randomUUID())
    let fd:number|undefined
    try{
      fd=fs.openSync(temp,'wx',0o600)
      fs.writeFileSync(fd,JSON.stringify(lease)+'\n')
      fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined
      fs.renameSync(temp,file)
    }finally{if(fd!==undefined)fs.closeSync(fd);try{fs.unlinkSync(temp)}catch(e:any){if(e.code!=='ENOENT')throw e}}
  }
  const dfd=fs.openSync(dir,'r')
  try{fs.fsyncSync(dfd)}finally{fs.closeSync(dfd)}
}
export function createTemporaryLease(id:string,dir?:string,now=Date.now()):TemporaryLease{
  if(!Number.isFinite(now)||now<=0)throw Error('INVALID_TEMPORARY_LEASE_CLOCK')
  const iso=new Date(now).toISOString()
  const value:TemporaryLease={version:1,sessionId:id,createdAt:iso,lastActivityAt:iso,
    expiresAt:new Date(now+TEMPORARY_SESSION_IDLE_MS).toISOString(),expiredAt:null}
  durableWrite(location(id,dir),value,true)
  return value
}
export function touchTemporaryLease(id:string,dir?:string,now=Date.now()):TemporaryLease|null{
  const lease=readTemporaryLease(id,dir)
  // Legacy sessions are intentionally not retroactively declared 12-hour
  // sessions. They can be migrated only with their own customer authorization.
  if(!lease)return null
  if(isTemporaryLeaseExpired(lease,now))throw Error('TEMPORARY_SESSION_EXPIRED_START_FRESH')
  if(now<Date.parse(lease.lastActivityAt))throw Error('TEMPORARY_LEASE_CLOCK_MOVED_BACK')
  const value={...lease,lastActivityAt:new Date(now).toISOString(),
    expiresAt:new Date(now+TEMPORARY_SESSION_IDLE_MS).toISOString()}
  durableWrite(location(id,dir),value)
  return value
}
export function markTemporaryLeaseExpired(id:string,dir?:string,now=Date.now()):TemporaryLease|null{
  const lease=readTemporaryLease(id,dir)
  if(!lease)return null
  if(!isTemporaryLeaseExpired(lease,now))
    throw Error('TEMPORARY_SESSION_STILL_ACTIVE')
  if(lease.expiredAt!==null)return lease
  const value={...lease,expiredAt:new Date(now).toISOString()}
  durableWrite(location(id,dir),value)
  return value
}
export function assertTemporarySessionAccess(id:string,dir?:string,now=Date.now()):void{
  const lease=readTemporaryLease(id,dir)
  if(lease&&isTemporaryLeaseExpired(lease,now))
    throw Error('TEMPORARY_SESSION_EXPIRED_START_FRESH')
}
