/**
 * Read-only owner recovery review policy.
 *
 * A 48-hour deadline is the start of the owner review window, NOT an
 * assignment of a customer's money to the platform and NOT authorization
 * to sweep or reimburse anyone. Never infer claim ownership from age.
 */
import * as fs from 'fs'
import * as path from 'path'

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
  reviewDueAt: string | null
  /** True means read-only attention is due; it authorizes no transfer. */
  reviewDue: boolean
  /** This policy never transfers customer funds on a timer. */
  automaticPayeeTransferAuthorized: false
}

export interface OwnerRecoveryRecord {
  sessionId: string
  userId: string
  role: string
  publicKey: string
}

const WINDOW_MS = 48 * 60 * 60 * 1000

function result(
  status: RecoveryReviewStatus,
  archivedAt: string | null = null,
  reviewDueAt: string | null = null,
): OwnerRecoveryReview {
  return {
    status, archivedAt, reviewDueAt,
    reviewDue: status === 'review_due',
    automaticPayeeTransferAuthorized: false,
  }
}

/**
 * Checks the actual archivedAt checkpoint and active session inventory.
 * Historical CSV wallet-creation timestamps do not establish when the
 * owner ceased activity and therefore do not start the 48-hour clock.
 */
export function assessOwnerRecoveryReview(
  record: OwnerRecoveryRecord,
  now = Date.now(),
  sessionDir = process.env.SESSION_DIR || path.join(process.cwd(), 'sessions'),
): OwnerRecoveryReview {
  if(record.role !== 'trading')return result('not_applicable')
  if(!/^[A-Za-z0-9_.-]{1,128}$/.test(record.sessionId) ||
     !record.userId || !record.publicKey || !Number.isFinite(now))
    return result('archival_date_unverified')

  const base = path.join(sessionDir, record.sessionId)
  if(fs.existsSync(base + '.pid') || fs.existsSync(base + '.interrupted'))
    return result('active_or_interrupted')

  let session: any
  try{
    session=JSON.parse(fs.readFileSync(base + '_session.json', 'utf8'))
  }catch{return result('archival_date_unverified')}

  if(!session || session.userId !== record.userId ||
     !session.admin?.address || session.admin.address === record.publicKey)
    return result('archival_date_unverified')

  if((session.wallets || []).some((w: any)=>w.address===record.publicKey) ||
     (session.holderWallets || []).some((w: any)=>w.address===record.publicKey))
    return result('active_or_interrupted')

  const archived=Array.isArray(session.archivedWallets)
    ?session.archivedWallets.find((w:any)=>w.address===record.publicKey):null
  if(!archived)return result('not_archived')

  const timestamp=archived.archivedAt
  if(typeof timestamp!=='string' || !/^\d{4}-\d{2}-\d{2}T/.test(timestamp))
    return result('archival_date_unverified')

  const ms=Date.parse(timestamp)
  if(!Number.isFinite(ms) || ms > now || ms < 0)
    return result('archival_date_unverified')

  const dueAt=new Date(ms+WINDOW_MS).toISOString()
  return now-ms>=WINDOW_MS
    ?result('review_due',new Date(ms).toISOString(),dueAt)
    :result('under_48_hours',new Date(ms).toISOString(),dueAt)
}
