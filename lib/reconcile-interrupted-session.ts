/** Non-broadcast recovery of INTERRUPTED sessions when every original
 * trade/custody signature has reached a known, finalized state.
 * Incomplete rotations and unresolved forward-wallet locks stay blocked.
 * Never signs, sends, or replaces transactions.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Connection } from '@solana/web3.js'
import { readPublicRecoveryInventory } from './wallet-recovery'
import {
  readRecoveryWindow, recoveryWindowDue,
  finalizeInterruptedRecoveryWindow, userRecoveredSession, RECOVERY_WINDOW_MS,
} from './recovery-window'
import { verifiedCustodyConsent } from './residual-custody-policy'
import { acquireRecoveryPidFence } from '@/src/recoveryFence'
import { reconcileTradeJournal } from '@/src/tradeJournal'
import { reconcileCustodyJournal } from '@/src/custodyJournal'
import { requireResolvedForwardWallets } from '@/src/authorizedSpotForward'

type Summary = { inspected:number; reconciled:number; blocked:number }
const empty = ():Summary=>({inspected:0,reconciled:0,blocked:0})
export async function reconcileDueInterruptedSessions(
  connection:Connection,
  directory=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
  now=Date.now(),
  limit=15,
):Promise<Summary>{
  const result=empty()
  const members=new Map<string,string>()
  for(const record of readPublicRecoveryInventory()){
    if(!members.has(record.sessionId))members.set(record.sessionId,record.userId)
    else if(members.get(record.sessionId)!==record.userId)
      throw Error('CONFLICTING_SESSION_RECOVERY_OWNERSHIP')
  }
  for(const [sessionId,userId] of members) {
    if(result.inspected>=limit)break
    const prefix=path.join(directory,sessionId)
    if(!fs.existsSync(prefix+'.interrupted'))continue
    if(fs.existsSync(prefix+'.pid'))continue
    let window
    try{window=readRecoveryWindow(sessionId,directory)}
    catch{result.blocked++;continue}
    if(!window || now-Date.parse(window.startedAt)<RECOVERY_WINDOW_MS ||
       Date.parse(window.startedAt)>now)continue
    result.inspected++
    let release:(()=>void)|undefined
    try {
      if(userRecoveredSession(sessionId,directory))continue
      const session=JSON.parse(fs.readFileSync(prefix+'_session.json','utf8'))
      if(session.userId!==userId ||
         (session.rotation?.stage && session.rotation.stage!=='complete') ||
         !verifiedCustodyConsent(session.recoveryCustodyConsent,window.startedAt,now)) {
        result.blocked++;continue
      }
      release=acquireRecoveryPidFence(directory,sessionId)
      const assets=[
        ...(Array.isArray(session.wallets)?session.wallets:[]),
        ...(Array.isArray(session.archivedWallets)?session.archivedWallets:[]),
        ...(Array.isArray(session.holderWallets)?session.holderWallets:[]),
        session.admin,
      ].filter((w:any)=>w?.address).map((w:any)=>String(w.address))
      requireResolvedForwardWallets(assets,directory)
      const trades=await reconcileTradeJournal(connection,sessionId)
      const custody=await reconcileCustodyJournal(connection,sessionId)
      if(trades.unresolved || trades.failed || custody.unresolved || custody.failed) {
        result.blocked++;continue
      }
      // Recheck consent and marker before releasing interruption. Only
      // previously-authorized, finalized sessions become sweep-eligible.
      if(!fs.existsSync(prefix+'.interrupted') ||
         userRecoveredSession(sessionId,directory) ||
         !verifiedCustodyConsent(session.recoveryCustodyConsent,window.startedAt,now))
        throw Error('INTERRUPTED_RECOVERY_STATE_CHANGED')
      finalizeInterruptedRecoveryWindow(sessionId,directory)
      fs.unlinkSync(prefix+'.interrupted')
      const dirfd=fs.openSync(directory,'r')
      try{fs.fsyncSync(dirfd)}finally{fs.closeSync(dirfd)}
      result.reconciled++
    } catch {
      result.blocked++
    } finally {
      if(release)release()
    }
  }
  return result
}
