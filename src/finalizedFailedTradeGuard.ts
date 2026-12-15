/** Read-only proof for a signed swap that was rejected by Solana.
 * Solana finality with err != null means this original swap's state changes
 * were rolled back. Fees for that transaction may still be charged by the
 * network, but NO swap fills or platform trade-volume fees occurred.
 * This guard NEVER signs, broadcasts or infers success from a missing status.
 * Non-swap entries (pool creation/Jito bundle) stay blocked.
 */
import type {Connection} from '@solana/web3.js'

export type RejectedSwapEvidence={
  signature:string
  state:string
  kind:string
}

/** Every failed original swap must have an independently finalized rejection. */
export async function verifyFinalizedRejectedSwaps(
  conn:Pick<Connection,'getSignatureStatuses'>,
  entries:readonly RejectedSwapEvidence[],
):Promise<number>{
  if(!Array.isArray(entries))throw Error('REJECTED_SWAP_EVIDENCE_UNAVAILABLE')
  if(entries.length>2000)throw Error('REJECTED_SWAP_EVIDENCE_TOO_LARGE')
  const unique=new Set<string>()
  for(const entry of entries){
    if(!entry||entry.kind!=='swap'||entry.state!=='failed'||
       typeof entry.signature!=='string'||
       !/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(entry.signature)||
       unique.has(entry.signature))
      throw Error('REJECTED_SWAP_EVIDENCE_INVALID')
    unique.add(entry.signature)
  }
  for(let i=0;i<entries.length;i+=50){
    const chunk=entries.slice(i,i+50)
    let response:Awaited<ReturnType<Connection['getSignatureStatuses']>>
    try{
      response=await conn.getSignatureStatuses(
        chunk.map(x=>x.signature),{searchTransactionHistory:true})
    }catch{
      throw Error('REJECTED_SWAP_FINALITY_RPC_UNAVAILABLE')
    }
    if(!Array.isArray(response?.value)||response.value.length!==chunk.length)
      throw Error('REJECTED_SWAP_FINALITY_RESPONSE_INCOMPLETE')
    for(const outcome of response.value){
      if(!outcome||outcome.confirmationStatus!=='finalized'||
         outcome.err===null||outcome.err===undefined||
         !Number.isSafeInteger(outcome.slot)||outcome.slot<=0)
        throw Error('REJECTED_SWAP_ORIGINAL_SIGNATURE_NOT_FINALIZED_FAILED')
    }
  }
  return entries.length
}
