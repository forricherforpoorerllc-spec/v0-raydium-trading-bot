/** Durable marker for a completed TRADER-INITIATED session sweep.
 * Auto-collection timing is not stored here: every retired wallet independently
 * becomes eligible 12h after its archivedAt timestamp.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'

function location(
  sessionId:string,
  directory=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
):string{
  if(!/^[A-Za-z0-9_.-]{1,128}$/.test(sessionId)||sessionId==='.'||sessionId==='..')
    throw Error('INVALID_RECOVERY_SESSION')
  return path.join(directory,sessionId+'.user-recovered.json')
}
function syncDir(file:string):void{
  const fd=fs.openSync(path.dirname(file),'r')
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
export function userRecoveredSession(sessionId:string,directory?:string):boolean{
  try{
    const data=JSON.parse(fs.readFileSync(location(sessionId,directory),'utf8'))
    if(data?.version!==1 || data.sessionId!==sessionId ||
       typeof data.completedAt!=='string' ||
       !Number.isFinite(Date.parse(data.completedAt)) ||
       data.source!=='trader_manual_sweep')
      throw Error('INVALID_USER_RECOVERY_MARKER')
    return true
  }catch(error:any){
    if(error.code==='ENOENT')return false
    throw error
  }
}
export function recordUserRecoveryCompleted(sessionId:string,directory?:string):void{
  if(userRecoveredSession(sessionId,directory))return
  const file=location(sessionId,directory)
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
  const fd=fs.openSync(file,'wx',0o600)
  try{
    fs.writeFileSync(fd,JSON.stringify({
      version:1,sessionId,source:'trader_manual_sweep',
      completedAt:new Date().toISOString(),
    }))
    fs.fsyncSync(fd)
  }finally{fs.closeSync(fd)}
  syncDir(file)
}
export function clearUserRecoveryCompleted(sessionId:string,directory?:string):void{
  const file=location(sessionId,directory)
  try{fs.unlinkSync(file);syncDir(file)}
  catch(error:any){if(error.code!=='ENOENT')throw error}
}
