/** Confirmation-gated independent SPL mint/freeze follow-ups after pool creation.
 * These are NOT part of the pool-create packet. Never send them when the
 * original pool or exact platform-fee receipt is unresolved.
 * The caller's revoke callback retains its independent signed journal and
 * on-chain authority verification; this coordinator never signs.
 */
export type AuthorityKind='mint'|'freeze'
export async function settleConfirmedPoolAuthorityChanges(args:{
  mintRequested:boolean;freezeRequested:boolean;
  poolFinalized:boolean;platformFeeConfirmed:boolean;
  revoke:(kind:AuthorityKind)=>Promise<string|null>;
}):Promise<{signatures:string[];errors:string[]}>{
  const signatures:string[]=[]
  const errors:string[]=[]
  if(!args.mintRequested&&!args.freezeRequested)return {signatures,errors}
  if(!args.poolFinalized||!args.platformFeeConfirmed){
    return {signatures,errors:[
      'Token authority changes await confirmation of the original pool and service-fee receipt. Check the original launch status; do not create another pool.',
    ]}
  }
  for(const [requested,kind] of [
    [args.mintRequested,'mint'],[args.freezeRequested,'freeze'],
  ] as const){
    if(!requested)continue
    try{
      const sig=await args.revoke(kind)
      if(sig)signatures.push(sig)
    }catch(error){
      // A transport failure is not proof of no submission. The original
      // signature is in the custody journal; don't retry this operation.
      errors.push((kind==='mint'?'Mint':'Freeze')+' authority change requires receipt review: '+
        String(error instanceof Error?error.message:error).slice(0,140))
    }
  }
  return {signatures,errors}
}
