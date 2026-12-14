/** Review retired trading wallets forty-eight hours after their own archival.
 * A lap archive is final for that wallet, irrespective of later laps.
 * Review alone never transfers funds; payee eligibility is a separate check.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
export const ARCHIVED_WALLET_RECOVERY_MS = 48 * 60 * 60 * 1000
export type RecoveryReviewStatus =
  | 'not_applicable'
  | 'active_or_interrupted'
  | 'not_archived'
  | 'archival_date_unverified'
  | 'under_48_hours'
  | 'review_due'
export interface OwnerRecoveryReview {
  status: RecoveryReviewStatus
  archivedAt: string | null
  /** Legacy response field; no session-end clock is used for archived wallets. */
  sessionEndedAt: null
  reviewDueAt: string | null
  reviewDue: boolean
  automaticPayeeTransferAuthorized: false
}
export interface OwnerRecoveryRecord {
  sessionId: string
  userId: string
  role: string
  publicKey: string
}
function result(
  status: RecoveryReviewStatus,
  archivedAt: string | null = null,
  reviewDueAt: string | null = null,
): OwnerRecoveryReview {
  return {
    status, archivedAt, reviewDueAt, sessionEndedAt: null,
    reviewDue: status === 'review_due',
    automaticPayeeTransferAuthorized: false,
  }
}
export function assessOwnerRecoveryReview(
  record: OwnerRecoveryRecord,
  now = Date.now(),
  sessionDir = process.env.SESSION_DIR || path.join(process.cwd(),'sessions'),
): OwnerRecoveryReview {
  if (record.role !== 'trading') return result('not_applicable')
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(record.sessionId) ||
      !record.userId || !record.publicKey || !Number.isFinite(now))
    return result('archival_date_unverified')
  const base = path.join(sessionDir,record.sessionId)
  // An interrupted trading engine or partial rotation may still hold keys
  // and unresolved receipts. A live PID by itself is NOT a blocker for a
  // *previously archived* wallet once its rotation is fully committed.
  if (fs.existsSync(base+'.interrupted')) return result('active_or_interrupted')
  let session: any
  try {session=JSON.parse(fs.readFileSync(base+'_session.json','utf8'))}
  catch{return result('archival_date_unverified')}
  if (!session || session.userId!==record.userId || !session.admin?.address ||
      !Array.isArray(session.wallets) || !Array.isArray(session.holderWallets) ||
      !Array.isArray(session.archivedWallets) ||
      session.admin.address===record.publicKey)
    return result('archival_date_unverified')
  if ((session.rotation?.stage && session.rotation.stage!=='complete') ||
      (Array.isArray(session.wallets) && session.wallets.some((w:any)=>w?.address===record.publicKey)) ||
      (Array.isArray(session.holderWallets) && session.holderWallets.some((w:any)=>w?.address===record.publicKey)))
    return result('active_or_interrupted')
  if (!Array.isArray(session.archivedWallets)) return result('not_archived')
  const archived=session.archivedWallets.find((w:any)=>w?.address===record.publicKey)
  if(!archived)return result('not_archived')
  const stamp=archived.archivedAt
  if(typeof stamp!=='string' || !/^\d{4}-\d{2}-\d{2}T/.test(stamp))
    return result('archival_date_unverified')
  const ms=Date.parse(stamp)
  if(!Number.isFinite(ms)||ms<0||ms>now)return result('archival_date_unverified')
  const iso=new Date(ms).toISOString()
  const dueAt=new Date(ms+ARCHIVED_WALLET_RECOVERY_MS).toISOString()
  return now-ms>=ARCHIVED_WALLET_RECOVERY_MS
    ? result('review_due',iso,dueAt)
    : result('under_48_hours',iso,dueAt)
}
