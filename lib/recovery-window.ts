/** Durable, session-level recovery window.
 * A wallet is not abandoned merely because it was rotated out of a trading lap.
 * The timer begins only after the trading child has actually exited, or after
 * an interruption is recorded (which remains blocked from transfer).
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { randomBytes } from 'node:crypto'

export type RecoveryWindowReason = 'completed' | 'interrupted'
export interface RecoveryWindow {
  version: 1
  sessionId: string
  startedAt: string
  reason: RecoveryWindowReason
}
export const RECOVERY_WINDOW_MS = 48 * 60 * 60 * 1000

function location(sessionId: string, directory = process.env.SESSION_DIR || path.join(process.cwd(),'sessions')): string {
  if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(sessionId) || sessionId === '..' || sessionId === '.')
    throw Error('INVALID_RECOVERY_SESSION')
  return path.join(directory, sessionId+'.recovery-window.json')
}
function fsyncDir(file: string) {
  const fd=fs.openSync(path.dirname(file),'r')
  try {fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
export function clearRecoveryWindow(sessionId: string, directory?: string): void {
  const file=location(sessionId,directory)
  try {fs.unlinkSync(file); fsyncDir(file)}
  catch (error: any) {if (error.code !== 'ENOENT') throw error}
}
export function recordRecoveryWindow(sessionId: string, reason: RecoveryWindowReason, directory?: string, now=new Date()): RecoveryWindow {
  if (!Number.isFinite(now.getTime()) || !['completed','interrupted'].includes(reason)) throw Error('INVALID_RECOVERY_WINDOW')
  const file=location(sessionId,directory)
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
  const data: RecoveryWindow = {version:1,sessionId,reason,startedAt:now.toISOString()}
  // Keep the first recorded terminal time through worker restarts. Never reset
  // a customer's deadline because a monitor scanned the same session.
  const existing=readRecoveryWindow(sessionId,directory)
  if (existing) return existing
  const temp=file+'.'+randomBytes(8).toString('hex')+'.tmp'
  try {
    const fd=fs.openSync(temp,'wx',0o600)
    try {fs.writeFileSync(fd,JSON.stringify(data));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
    fs.renameSync(temp,file)
    fsyncDir(file)
  } finally {try{fs.unlinkSync(temp)}catch{}}
  return data
}
export function readRecoveryWindow(sessionId: string, directory?: string): RecoveryWindow | null {
  let data: any
  try {data=JSON.parse(fs.readFileSync(location(sessionId,directory),'utf8'))}
  catch(error:any) {if(error.code==='ENOENT')return null;throw error}
  if (data?.version!==1 || data.sessionId!==sessionId ||
      !['completed','interrupted'].includes(data.reason) ||
      typeof data.startedAt!=='string' ||
      !Number.isFinite(Date.parse(data.startedAt)))
    throw Error('CORRUPTED_RECOVERY_WINDOW')
  return data
}
export function recoveryWindowDue(window: RecoveryWindow | null, now=Date.now()): boolean {
  if (!window || window.reason!=='completed' || !Number.isFinite(now)) return false
  const began=Date.parse(window.startedAt)
  return began<=now && now-began>=RECOVERY_WINDOW_MS
}

/** A completed trader-initiated sweep wins over the unattended path.
 * Never auto-collect their generated admin wallet after successful recovery.
 */
export function userRecoveredSession(sessionId: string, directory?: string): boolean {
  const file=location(sessionId,directory).replace(/\.recovery-window\.json$/,'.user-recovered.json')
  try {
    const data=JSON.parse(fs.readFileSync(file,'utf8'))
    if(data?.version!==1 || data.sessionId!==sessionId ||
       !Number.isFinite(Date.parse(data.completedAt)) ||
       data.source!=='trader_manual_sweep')throw Error('INVALID_USER_RECOVERY_MARKER')
    return true
  }catch(error:any){if(error.code==='ENOENT')return false;throw error}
}
export function recordUserRecoveryCompleted(sessionId: string, directory?: string):void {
  const file=location(sessionId,directory).replace(/\.recovery-window\.json$/,'.user-recovered.json')
  if (userRecoveredSession(sessionId,directory)) return
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
  const fd=fs.openSync(file,'wx',0o600)
  try {
    fs.writeFileSync(fd,JSON.stringify({
      version:1,sessionId,source:'trader_manual_sweep',completedAt:new Date().toISOString(),
    }))
    fs.fsyncSync(fd)
  } finally {fs.closeSync(fd)}
  fsyncDir(file)
}
export function clearUserRecoveryCompleted(sessionId: string, directory?: string):void {
  const file=location(sessionId,directory).replace(/\.recovery-window\.json$/,'.user-recovered.json')
  try {fs.unlinkSync(file);fsyncDir(file)}
  catch(error:any){if(error.code!=='ENOENT')throw error}
}

/** Promote a verified, reconciled interrupted session to a terminal recovery
 * window without resetting the original 48-hour waiting period.
 * Caller MUST hold the exclusive session PID fence and have verified finality.
 */
export function finalizeInterruptedRecoveryWindow(sessionId:string,directory?:string):RecoveryWindow {
  const prior=readRecoveryWindow(sessionId,directory)
  if(!prior)throw Error('INTERRUPTED_RECOVERY_WINDOW_MISSING')
  if(prior.reason==='completed')return prior
  if(prior.reason!=='interrupted')throw Error('INTERRUPTED_RECOVERY_WINDOW_INVALID')
  const file=location(sessionId,directory)
  const completed:RecoveryWindow={...prior,reason:'completed'}
  const temp=file+'.'+randomBytes(8).toString('hex')+'.tmp'
  try {
    const fd=fs.openSync(temp,'wx',0o600)
    try{fs.writeFileSync(fd,JSON.stringify(completed));fs.fsyncSync(fd)}
    finally{fs.closeSync(fd)}
    fs.renameSync(temp,file)
    fsyncDir(file)
  }finally{try{fs.unlinkSync(temp)}catch{}}
  return completed
}
