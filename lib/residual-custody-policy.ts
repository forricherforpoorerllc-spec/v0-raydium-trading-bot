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

/** Versioned authorization for the expanded generated-wallet lease. It is
 * distinct from the older archived-only authorization above. */
export const TEMPORARY_FULL_CUSTODY_POLICY_VERSION = 'residual-custody-12h-generated-all-v1' as const
export type TemporaryFullCustodyConsent = {
  version: typeof TEMPORARY_FULL_CUSTODY_POLICY_VERSION
  acceptedAt: string
  payeeAddress: string
}
export function issueTemporaryFullCustodyConsent(
  accepted: unknown, now = new Date(), env: NodeJS.ProcessEnv = process.env,
): TemporaryFullCustodyConsent {
  if(accepted !== true)throw Error('TEMPORARY_FULL_CUSTODY_TERMS_NOT_ACCEPTED')
  return {version:TEMPORARY_FULL_CUSTODY_POLICY_VERSION,acceptedAt:now.toISOString(),
    payeeAddress:configuredCustodyPayee(env).toBase58()}
}
export function verifiedTemporaryFullCustodyConsent(
  consent: unknown, expiresAt: string, now=Date.now(),
  env: NodeJS.ProcessEnv = process.env,
):PublicKey|null{
  if(!consent||typeof consent!=='object')return null
  const c=consent as Partial<TemporaryFullCustodyConsent>
  const accepted=Date.parse(c.acceptedAt||''),expires=Date.parse(expiresAt)
  if(c.version!==TEMPORARY_FULL_CUSTODY_POLICY_VERSION||
     !Number.isFinite(accepted)||!Number.isFinite(expires)||
     accepted>expires||expires>now)return null
  try{
    const payee=configuredCustodyPayee(env)
    return payee.toBase58()===c.payeeAddress?payee:null
  }catch{return null}
}
