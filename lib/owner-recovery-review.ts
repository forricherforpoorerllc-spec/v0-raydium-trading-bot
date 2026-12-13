/** Session-ended residual recovery eligibility. Archived trading-lap wallets
 * are not an indication that the session has ended or the user is absent.
 */
import * as fs from 'fs'
import * as path from 'path'
import { readRecoveryWindow, recoveryWindowDue, RECOVERY_WINDOW_MS } from './recovery-window'

export type RecoveryReviewStatus =
  | 'not_applicable'
  | 'active_or_interrupted'
  | 'not_archived'
  | 'archival_date_unverified'
  | 'under_48_hours'
  | 'review_due'

export interface OwnerRecoveryReview {
  status: RecoveryReviewStatus
  /** Legacy alias: this is the SESSION recovery window, not a lap archive. */
  archivedAt: string | null
  sessionEndedAt: string | null
  reviewDueAt: string | null
  reviewDue: boolean
  /** Review timing alone never establishes a transfer entitlement. */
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
  sessionEndedAt: string | null = null,
  reviewDueAt: string | null = null,
): OwnerRecoveryReview {
  return {
    status,
    archivedAt: sessionEndedAt, sessionEndedAt, reviewDueAt,
    reviewDue: status === 'review_due',
    automaticPayeeTransferAuthorized: false,
  }
}

/** Checks a verified session termination marker, not wallet age or lap rotation.
 * A current-lap wallet, archived wallet or retained holder is eligible only
 * after the entire trading session has stopped and 48 hours have elapsed.
 */
export function assessOwnerRecoveryReview(
  record: OwnerRecoveryRecord,
  now = Date.now(),
  sessionDir = process.env.SESSION_DIR || path.join(process.cwd(), 'sessions'),
): OwnerRecoveryReview {
  if (record.role !== 'trading' && record.role !== 'admin') return result('not_applicable')
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(record.sessionId) ||
      !record.userId || !record.publicKey || !Number.isFinite(now))
    return result('archival_date_unverified')

  const base = path.join(sessionDir, record.sessionId)
  if (fs.existsSync(base + '.pid') || fs.existsSync(base + '.interrupted'))
    return result('active_or_interrupted')

  let session: any
  try { session = JSON.parse(fs.readFileSync(base + '_session.json','utf8')) }
  catch { return result('archival_date_unverified') }

  if (!session || session.userId !== record.userId || !session.admin?.address)
    return result('archival_date_unverified')
  const generatedAdmin = record.role === 'admin' &&
    session.admin.address === record.publicKey &&
    session.admin.generatedForSession === true
  if (record.role === 'admin' && !generatedAdmin)
    return result('not_applicable')
  if (record.role === 'trading' && session.admin.address === record.publicKey)
    return result('archival_date_unverified')

  const inventory = [
    ...(Array.isArray(session.wallets) ? session.wallets : []),
    ...(Array.isArray(session.archivedWallets) ? session.archivedWallets : []),
    ...(Array.isArray(session.holderWallets) ? session.holderWallets : []),
  ]
  if (!generatedAdmin && !inventory.some((w: any) => w?.address === record.publicKey))
    return result('not_archived')

  let window
  try { window = readRecoveryWindow(record.sessionId,sessionDir) }
  catch { return result('archival_date_unverified') }
  if (!window) return result('archival_date_unverified')
  if (window.reason !== 'completed') return result('active_or_interrupted')
  const start = Date.parse(window.startedAt)
  if (!Number.isFinite(start) || start > now || start < 0)
    return result('archival_date_unverified')
  const dueAt = new Date(start + RECOVERY_WINDOW_MS).toISOString()
  return recoveryWindowDue(window,now)
    ? result('review_due', window.startedAt, dueAt)
    : result('under_48_hours', window.startedAt, dueAt)
}
