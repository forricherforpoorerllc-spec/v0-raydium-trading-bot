/**
 * Verify an ATOMIC launch-platform fee from the ORIGINAL finalized Solana
 * pool-creation transaction. Never builds, signs or broadcasts anything.
 *
 * Used only for launch attempts that explicitly recorded feeMode='atomic-create'
 * before submission. Legacy separately collected fees retain their own
 * custody journal and are not silently reclassified.
 */
import {
  Connection,PublicKey,SystemInstruction,SystemProgram,TransactionMessage
} from '@solana/web3.js'

export type AtomicLaunchFeeReceipt={
  proven:boolean
  signature:string
  slot:number|null
  reason:string
}

/** Requires an exact outgoing owner transfer, just ONCE, in a successful
 * V0 transaction whose first signature matches the launch attempt.
 * An unverified RPC receipt is never permission to resend the transaction.
 */
export async function verifyFinalizedAtomicLaunchFee(
  connection:Connection,
  signature:string,
  ownerWallet:string,
  feeRecipient:string,
  feeLamports:number
):Promise<AtomicLaunchFeeReceipt>{
  const fail=(reason:string,slot:number|null=null):AtomicLaunchFeeReceipt=>({
    proven:false,signature,slot,reason
  })
  if(typeof signature!=='string'||!signature||
    !Number.isSafeInteger(feeLamports)||feeLamports<1||
    feeLamports>100*1_000_000_000)
    throw Error('ATOMIC_LAUNCH_FEE_RECEIPT_INVALID_EXPECTATION')
  const owner=new PublicKey(ownerWallet)
  const recipient=new PublicKey(feeRecipient)
  if(owner.equals(recipient)||recipient.equals(PublicKey.default))
    throw Error('ATOMIC_LAUNCH_FEE_RECEIPT_INVALID_RECIPIENT')
  const chain=await connection.getTransaction(signature,{
    commitment:'finalized',maxSupportedTransactionVersion:0
  })
  if(!chain)return fail('ORIGINAL_ATOMIC_FEE_TRANSACTION_NOT_FOUND')
  if(chain.meta?.err)return fail('ORIGINAL_ATOMIC_FEE_TRANSACTION_FAILED',chain.slot)
  if(chain.transaction.signatures[0]!==signature)
    return fail('ORIGINAL_ATOMIC_FEE_SIGNATURE_MISMATCH',chain.slot)
  if(chain.version!==0)
    return fail('ORIGINAL_ATOMIC_FEE_REQUIRES_V0_TRANSACTION',chain.slot)
  const msg=chain.transaction.message
  if(msg.addressTableLookups.length!==0)
    return fail('ORIGINAL_ATOMIC_FEE_ADDRESS_LOOKUP_REQUIRES_RESOLUTION',chain.slot)
  const decompiled=TransactionMessage.decompile(msg)
  if(!decompiled.payerKey.equals(owner))
    return fail('ORIGINAL_ATOMIC_FEE_PAYER_MISMATCH',chain.slot)
  let transfersToPlatform=0,exactTransfers=0
  for(const ix of decompiled.instructions){
    if(!ix.programId.equals(SystemProgram.programId))continue
    try{
      const transfer=SystemInstruction.decodeTransfer(ix)
      if(!transfer.fromPubkey.equals(owner)||
        !transfer.toPubkey.equals(recipient))continue
      transfersToPlatform++
      if(transfer.lamports===BigInt(feeLamports))exactTransfers++
    }catch{
      // Ignore other system instructions, not arbitrary SOL transfers.
    }
  }
  if(transfersToPlatform!==1||exactTransfers!==1)
    return fail('ORIGINAL_ATOMIC_FEE_NOT_EXACTLY_ONE_EXPECTED_TRANSFER',chain.slot)
  return {
    proven:true,signature,slot:chain.slot,
    reason:'Original finalized V0 launch creation contains exactly one authorized owner platform fee transfer'
  }
}
