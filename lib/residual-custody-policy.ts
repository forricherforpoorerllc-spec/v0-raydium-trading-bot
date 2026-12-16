/** Session-specific authorization for unattended, segregated residual custody.
 * Moving customer assets for safekeeping is not platform fee collection.
 */
import { PublicKey } from '@solana/web3.js'
export const RESIDUAL_CUSTODY_POLICY_VERSION = 'residual-custody-12h-archived-v3' as const
export type CustodyConsent = {
  version: typeof RESIDUAL_CUSTODY_POLICY_VERSION
  acceptedAt: string
  payeeAddress: string
}
export function configuredCustodyPayee(env: NodeJS.ProcessEnv = process.env): PublicKey {
  // Expired generated-wallet recovery uses the SAME configured platform
  // payee as finalized trading fees. The old separately configured custody
  // address must not silently override it in an existing deployment.
  const raw = env.PLATFORM_FEE_WALLET?.trim() ||
    '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s'
  const legacy = env.PLATFORM_RECOVERY_PAYEE_WALLET?.trim()
  if (legacy && legacy !== raw)
    throw Error('RECOVERY_PAYEE_MUST_MATCH_PLATFORM_FEE_WALLET')
  let payee: PublicKey
  try { payee = new PublicKey(raw) } catch { throw Error('RECOVERY_PAYEE_WALLET_INVALID') }
  if (!PublicKey.isOnCurve(payee.toBuffer())) throw Error('RECOVERY_PAYEE_MUST_BE_SIGNER_WALLET')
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
  const c = consent as Partial<CustodyConsent>
  if (c.version !== RESIDUAL_CUSTODY_POLICY_VERSION ||
      typeof c.acceptedAt !== 'string' || typeof c.payeeAddress !== 'string') return null
  const acceptedAt = Date.parse(c.acceptedAt)
  const archived = Date.parse(archivedAt)
  if (!Number.isFinite(acceptedAt) || !Number.isFinite(archived) ||
      acceptedAt > archived || archived > now ||
      now - archived < 12 * 3600_000) return null
  try {
    const configured = configuredCustodyPayee(env)
    return configured.toBase58() === c.payeeAddress ? configured : null
  } catch { return null }
}
