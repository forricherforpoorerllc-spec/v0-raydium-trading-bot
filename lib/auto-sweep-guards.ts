/**
 * Eligibility and zero-balance guards shared by the auto-sweep route and
 * offline tests. Next.js route modules may export only HTTP handlers/config.
 */
import * as fs from 'fs';
import * as path from 'path';
import {Connection,PublicKey} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID} from '@solana/spl-token';
import {assessOwnerRecoveryReview} from './owner-recovery-review';
import { verifiedCustodyConsent } from './residual-custody-policy';
import { userRecoveredSession } from './recovery-window';

/**
 * Default-deny recovery eligibility. The recovery CSV contains ALL wallet
 * generations (including admin and active wallets), not only abandoned ones.
 * Do not transfer from any wallet unless its ENTIRE session has ended, the
 * 48-hour recovery window has elapsed, and the custody terms were accepted.
 */
export function getEligibleSweepDestination(
  record: { sessionId: string; userId: string; role: string; publicKey: string; createdAt: string },
  sessionDir = process.env.SESSION_DIR || path.join(process.cwd(), 'sessions'),
): PublicKey | null {
  if (!['trading','admin'].includes(record.role) || !/^[a-zA-Z0-9_.-]{1,128}$/.test(record.sessionId)) return null
  const file = path.join(sessionDir, record.sessionId + '_session.json')
  const pidFile = path.join(sessionDir, record.sessionId + '.pid')
  const interrupted = path.join(sessionDir, record.sessionId + '.interrupted')
  if (fs.existsSync(pidFile) || fs.existsSync(interrupted) || !fs.existsSync(file)) return null
  // A completed manual sweep satisfies the trader's recovery obligation.
  try { if (userRecoveredSession(record.sessionId,sessionDir)) return null } catch { return null }
  let session: any
  try { session = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
  if (!session || session.userId !== record.userId) return null
  const admin = session.admin?.address
  if (!admin) return null
  const generatedAdmin = record.role === 'admin' &&
    admin === record.publicKey && session.admin.generatedForSession === true
  if (record.role === 'admin' && !generatedAdmin) return null
  if (record.role === 'trading' && admin === record.publicKey) return null
  if (session.rotation?.stage && session.rotation.stage !== 'complete') return null
  const archived = Array.isArray(session.archivedWallets) ? session.archivedWallets : []
  const active = Array.isArray(session.wallets) ? session.wallets : []
  const holders = Array.isArray(session.holderWallets) ? session.holderWallets : []
  if (!generatedAdmin && ![...archived,...active,...holders].some((w: any) => w?.address === record.publicKey)) return null
  // No lap archive time can start the recovery window. The application records
  // a separate durable stop/completion timestamp when the trading worker exits.
  const review=assessOwnerRecoveryReview(record,Date.now(),sessionDir)
  if(!review.reviewDue)return null
  // The payee is a separate customer-custody wallet. Existing sessions without
  // signed-off session terms cannot be inferred to have opted in.
  return verifiedCustodyConsent(session.recoveryCustodyConsent,review.sessionEndedAt || '')
}

/**
 * Read all classic SPL and Token-2022 token accounts. A failed RPC call is
 * UNKNOWN, not empty. Never attempt account closure if ANY balance is nonzero.
 */
export async function assertSweepAccountsEmpty(
  owner: PublicKey,
  connection: Connection,
): Promise<{ programId: PublicKey; pubkey: PublicKey }[]> {
  const found: { programId: PublicKey; pubkey: PublicKey }[] = []
  for (const programId of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
    const response = await connection.getTokenAccountsByOwner(owner, { programId }, 'confirmed')
    for (const account of response.value) {
      const balance = await connection.getTokenAccountBalance(account.pubkey, 'confirmed')
      const units = BigInt(balance.value.amount)
      if (units !== BigInt(0)) {
        throw new Error('Wallet still holds tokens; auto-sweep prohibited for ' + account.pubkey.toBase58())
      }
      found.push({ programId, pubkey: account.pubkey })
    }
  }
  return found
}

