/** Opt-in temporary-session custody: generated keys only, 12h after expiry.
 * Legacy archived-only authorization must not grant all-wallet custody.
 */
import {configuredCustodyPayee} from './residual-custody-policy'
export const TEMPORARY_CUSTODY_VERSION='temporary-generated-wallets-12h-v1' as const
export type TemporaryCustodyAuthorization={
  version:typeof TEMPORARY_CUSTODY_VERSION
  acceptedAt:string
  payeeAddress:string
}
export function issueTemporaryCustodyAuthorization(accepted:unknown,now=new Date()):TemporaryCustodyAuthorization{
  if(accepted!==true)throw Error('TEMPORARY_RECOVERY_AUTHORIZATION_REQUIRED')
  return {version:TEMPORARY_CUSTODY_VERSION,acceptedAt:now.toISOString(),
    payeeAddress:configuredCustodyPayee().toBase58()}
}
export function verifyTemporaryCustodyAuthorization(
  value:unknown,createdAt:string,expiresAt:string,now=Date.now(),
):boolean{
  const auth=value as Partial<TemporaryCustodyAuthorization>|null
  if(!auth||auth.version!==TEMPORARY_CUSTODY_VERSION||
     typeof auth.acceptedAt!=='string'||typeof auth.payeeAddress!=='string')return false
  const issued=Date.parse(auth.acceptedAt),created=Date.parse(createdAt),due=Date.parse(expiresAt)
  if(!Number.isFinite(issued)||!Number.isFinite(created)||!Number.isFinite(due)||
     !Number.isFinite(now)||issued<created-120_000||issued>due||now<due)return false
  try{return configuredCustodyPayee().toBase58()===auth.payeeAddress}catch{return false}
}
