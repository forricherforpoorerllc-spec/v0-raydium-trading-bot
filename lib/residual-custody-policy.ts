/** Session-specific authorization for unattended, segregated residual custody.
 * Moving customer assets for safekeeping is not platform fee collection.
 */
import { PublicKey } from '@solana/web3.js'
import { ARCHIVED_WALLET_RECOVERY_MS } from './owner-recovery-review'
export const RESIDUAL_CUSTODY_POLICY_VERSION = 'residual-custody-48h-archived-v4' as const
// Existing, explicitly accepted v3 consents remain valid, but NEVER allow
// the former 12-hour transfer threshold under the new 48-hour policy.
const LEGACY_EXPLICIT_CUSTODY_CONSENT_VERSION = 'residual-custody-12h-archived-v3' as const
export type CustodyConsent = {
  version: typeof RESIDUAL_CUSTODY_POLICY_VERSION
  acceptedAt: string
  payeeAddress: string
}
export function configuredCustodyPayee(env: NodeJS.ProcessEnv = process.env): PublicKey {
  const raw = env.PLATFORM_RECOVERY_PAYEE_WALLET?.trim()
  if (!raw) throw Error('RECOVERY_PAYEE_WALLET_NOT_CONFIGURED')
  let payee: PublicKey
  try { payee = new PublicKey(raw) } catch { throw Error('RECOVERY_PAYEE_WALLET_INVALID') }
  if (!PublicKey.isOnCurve(payee.toBuffer())) throw Error('RECOVERY_PAYEE_MUST_BE_SIGNER_WALLET')
  if (env.PLATFORM_FEE_WALLET && payee.toBase58() === env.PLATFORM_FEE_WALLET.trim())
    throw Error('CUSTOMER_CUSTODY_MUST_NOT_MIX_WITH_PLATFORM_FEES')
  return payee
}
export function issueCustodyConsent(
  accepted: unknown, now = new Date(), env: NodeJS.ProcessEnv = process.env,
): CustodyConsent {
  if (accepted !== true) throw Error('RECOVERY_CUSTODY_TERMS_NOT_ACCEPTED')
  return {
    version: RESIDUAL_CUSTODY_POLICY_VERSION,
    acceptedAt: now.toISOString(),
    payeeAddress: configuredCustodyPayee(env).toBase58(),
  }
}
export function verifiedCustodyConsent(
  consent: unknown, archivedAt: string, now = Date.now(),
  env: NodeJS.ProcessEnv = process.env,
): PublicKey | null {
  if (!consent || typeof consent !== 'object' || !archivedAt) return null
  const c = consent as {version?:unknown;acceptedAt?:unknown;payeeAddress?:unknown}
  if ((c.version !== RESIDUAL_CUSTODY_POLICY_VERSION &&
       c.version !== LEGACY_EXPLICIT_CUSTODY_CONSENT_VERSION) ||
      typeof c.acceptedAt !== 'string' || typeof c.payeeAddress !== 'string') return null
  const acceptedAt = Date.parse(c.acceptedAt)
  const archived = Date.parse(archivedAt)
  if (!Number.isFinite(acceptedAt) || !Number.isFinite(archived) ||
      acceptedAt > archived || archived > now ||
      now - archived < ARCHIVED_WALLET_RECOVERY_MS) return null
  try {
    const configured = configuredCustodyPayee(env)
    return configured.toBase58() === c.payeeAddress ? configured : null
  } catch { return null }
}
