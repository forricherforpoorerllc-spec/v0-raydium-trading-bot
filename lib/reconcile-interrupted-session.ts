/** Read-only, unattended settlement of interrupted sessions.
 * Twelve-hour recovery eligibility is attached to individual archived wallets,
 * not to a session-ending clock. This routine never signs or transfers funds.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Connection } from '@solana/web3.js'
import { readPublicRecoveryInventory } from './wallet-recovery'
import { userRecoveredSession } from './recovery-window'
import { ARCHIVED_WALLET_RECOVERY_MS } from './owner-recovery-review'
import { verifiedCustodyConsent } from './residual-custody-policy'
import { acquireRecoveryPidFence } from '@/src/recoveryFence'
import { reconcileTradeJournal } from '@/src/tradeJournal'
import { reconcileCustodyJournal } from '@/src/custodyJournal'
import { requireResolvedForwardWallets } from '@/src/authorizedSpotForward'

type Summary={inspected:number;reconciled:number;blocked:number}
export async function reconcileDueInterruptedSessions(
  connection:Connection,
  directory=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
  now=Date.now(),limit=15,
):Promise<Summary>{
  const result:Summary={inspected:0,reconciled:0,blocked:0}
  const sessions=new Map<string,string>()
  for(const record of readPublicRecoveryInventory()){
    if(!sessions.has(record.sessionId)) sessions.set(record.sessionId,record.userId)
    else if(sessions.get(record.sessionId)!==record.userId)
      throw Error('CONFLICTING_SESSION_RECOVERY_OWNERSHIP')
  }
  for(const [sessionId,userId] of sessions){
    if(result.inspected>=limit)break
    const prefix=path.join(directory,sessionId)
    if(!fs.existsSync(prefix+'.interrupted')||fs.existsSync(prefix+'.pid'))continue
    let session:any
    try{session=JSON.parse(fs.readFileSync(prefix+'_session.json','utf8'))}
    catch{result.blocked++;continue}
    if(session?.userId!==userId) {result.blocked++;continue}
    const archives=Array.isArray(session.archivedWallets)?session.archivedWallets:[]
    // A crash never creates an archive. Only wallets archived BEFORE the crash
    // and already past their own 12h deadline can drive reconciliation.
    const due=archives.some((w:any)=>{
      const stamp=typeof w?.archivedAt==='string'?Date.parse(w.archivedAt):NaN
      return Number.isFinite(stamp)&&stamp<=now &&
        now-stamp>=ARCHIVED_WALLET_RECOVERY_MS &&
        !!verifiedCustodyConsent(session.recoveryCustodyConsent,w.archivedAt,now)
    })
    if(!due)continue
    result.inspected++
    let release:(()=>void)|undefined
    try{
      if(userRecoveredSession(sessionId,directory) ||
         (session.rotation?.stage&&session.rotation.stage!=='complete')){
        result.blocked++;continue
      }
      release=acquireRecoveryPidFence(directory,sessionId)
      const assets=[
        ...(Array.isArray(session.wallets)?session.wallets:[]),
        ...archives,
        ...(Array.isArray(session.holderWallets)?session.holderWallets:[]),
        session.admin,
      ].filter((w:any)=>w?.address).map((w:any)=>String(w.address))
      requireResolvedForwardWallets(assets,directory)
      const trades=await reconcileTradeJournal(connection,sessionId)
      const custody=await reconcileCustodyJournal(connection,sessionId)
      if(trades.unresolved||trades.failed||custody.unresolved||custody.failed){
        result.blocked++;continue
      }
      const latest=JSON.parse(fs.readFileSync(prefix+'_session.json','utf8'))
      if(!fs.existsSync(prefix+'.interrupted')||
         userRecoveredSession(sessionId,directory) ||
         latest.userId!==userId ||
         (latest.rotation?.stage&&latest.rotation.stage!=='complete') ||
         JSON.stringify(latest.archivedWallets)!==JSON.stringify(archives) ||
         JSON.stringify(latest.recoveryCustodyConsent)!==
         JSON.stringify(session.recoveryCustodyConsent))
        throw Error('INTERRUPTED_RECOVERY_STATE_CHANGED')
      fs.unlinkSync(prefix+'.interrupted')
      const dfd=fs.openSync(directory,'r')
      try{fs.fsyncSync(dfd)}finally{fs.closeSync(dfd)}
      result.reconciled++
    }catch{result.blocked++}
    finally{if(release)release()}
  }
  return result
}
