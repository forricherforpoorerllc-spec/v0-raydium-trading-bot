/**
 * Shared launch fee policy for the new Raydium / Pump.fun launch adapters.
 *
 * Builds, signs and validates transactions ONLY. No RPC broadcast, no network
 * sends, no side effects. A platform fee belongs inside the same creation
 * transaction (or accepted atomic transaction group) as the launch.
 */
import {
  AddressLookupTableAccount, Keypair, PublicKey, SystemProgram, SystemInstruction, TransactionInstruction, TransactionMessage,
  VersionedTransaction, LAMPORTS_PER_SOL,
} from '@solana/web3.js'

export interface AtomicLaunchFee {
  recipient: PublicKey
  lamports: number
}

export interface LaunchFeeAdjustedTransaction {
  transaction: VersionedTransaction
  feeAmountLamports: number
  feeRecipient: string | null
  sizeBytes: number
  primarySignature: Uint8Array
}

export function validateAtomicLaunchFee(fee: AtomicLaunchFee | null, payer:PublicKey): void {
  if(fee===null)return
  if(!Number.isSafeInteger(fee.lamports)||fee.lamports<0||fee.lamports>100*LAMPORTS_PER_SOL)
    throw Error('LAUNCH_ATOMIC_FEE_INVALID_LAMPORTS')
  if(fee.lamports>0 && fee.recipient.equals(payer))
    throw Error('LAUNCH_ATOMIC_FEE_SELF_TRANSFER')
  if(fee.lamports>0 && fee.recipient.equals(PublicKey.default))
    throw Error('LAUNCH_ATOMIC_FEE_INVALID_RECIPIENT')
}

export function appendAtomicLaunchFee(
  original:VersionedTransaction,
  payer:Keypair,
  additionalSigners:Keypair[],
  fee:AtomicLaunchFee|null,
  options?:{addressLookupTableAccounts?:AddressLookupTableAccount[];recentBlockhash?:string;additionalInstructions?:TransactionInstruction[]},
):LaunchFeeAdjustedTransaction{
  validateAtomicLaunchFee(fee,payer.publicKey)
  // Next.js and src install separate copies of @solana/web3.js.
  // instanceof incorrectly rejects genuine v0 transactions across them.
  // Rehydrate to our pinned web3.js type before decoding/rewriting.
  if(!original || original.version!==0 ||
    typeof original.serialize!=='function')
    throw Error('LAUNCH_ATOMIC_FEE_REQUIRES_V0_TRANSACTION')
  const canonical=VersionedTransaction.deserialize(original.serialize())
  // Preserve SDK-provided address lookups; never reinterpret ALT indices as
  // static addresses. The caller must supply the real, fetched ALT accounts.
  const lookups=canonical.message.addressTableLookups
  const byAddress=new Map((options?.addressLookupTableAccounts||[]).map(
    account=>[account.key.toBase58(),account]))
  const tables:AddressLookupTableAccount[]=lookups.map(lookup=>{
    const table=byAddress.get(lookup.accountKey.toBase58())
    if(!table)throw Error('LAUNCH_ATOMIC_FEE_UNRESOLVED_ADDRESS_TABLE')
    for(const index of [...lookup.writableIndexes,...lookup.readonlyIndexes])
      if(index>=table.state.addresses.length)
        throw Error('LAUNCH_ATOMIC_FEE_INVALID_ADDRESS_TABLE_INDEX')
    return table
  })
  const decoded=lookups.length
    ?TransactionMessage.decompile(canonical.message,{addressLookupTableAccounts:tables})
    :TransactionMessage.decompile(canonical.message)
  if(!decoded.payerKey.equals(payer.publicKey))
    throw Error('LAUNCH_ATOMIC_FEE_UNEXPECTED_PAYER')
  // No duplicate fee instruction: fee settlement is wholly embedded in the
  // signed creation transaction, so reruns must reconcile this same signature.
  const nextInstructions:TransactionInstruction[]=[...decoded.instructions,...(options?.additionalInstructions||[])]
  if(fee && fee.lamports>0){
    for(const ix of nextInstructions){
      if(!ix.programId.equals(SystemProgram.programId))continue
      try{
        const t=SystemInstruction.decodeTransfer(ix)
        if(t.fromPubkey.equals(payer.publicKey)&&t.toPubkey.equals(fee.recipient))
          throw Error('LAUNCH_ATOMIC_FEE_DUPLICATE_RECIPIENT_TRANSFER')
      }catch(e:any){
        if(String(e?.message||e).includes('LAUNCH_ATOMIC_FEE_DUPLICATE_RECIPIENT_TRANSFER'))
          throw e
        // Other standard System instructions are not platform fee transfers.
      }
    }
    nextInstructions.push(SystemProgram.transfer({
      fromPubkey:payer.publicKey,toPubkey:fee.recipient,lamports:fee.lamports
    }))
  }
  const message=new TransactionMessage({
    payerKey:payer.publicKey,
    recentBlockhash:options?.recentBlockhash||decoded.recentBlockhash,
    instructions:nextInstructions
  }).compileToV0Message(tables)
  const transaction=new VersionedTransaction(message)
  const extra=additionalSigners.filter(x=>!x.publicKey.equals(payer.publicKey))
  const signingKeys=[payer,...extra]
  if(new Set(signingKeys.map(x=>x.publicKey.toBase58())).size!==signingKeys.length)
    throw Error('LAUNCH_ATOMIC_FEE_DUPLICATE_SIGNER')
  transaction.sign(signingKeys)
  if(transaction.signatures.length!==message.header.numRequiredSignatures ||
     transaction.signatures.some(x=>x.every(b=>b===0)))
    throw Error('LAUNCH_ATOMIC_FEE_MISSING_REQUIRED_SIGNATURE')
  const sizeBytes=transaction.serialize().length
  if(sizeBytes>1232)
    throw Error('LAUNCH_ATOMIC_FEE_TRANSACTION_PACKET_EXCEEDS_1232')
  const primarySignature=new Uint8Array(transaction.signatures[0])
  return {
    transaction,sizeBytes,primarySignature,
    feeAmountLamports:fee?.lamports||0,feeRecipient:fee&&fee.lamports>0?fee.recipient.toBase58():null
  }
}

export function makeZeroSpendLaunchFeePreview(someFee:AtomicLaunchFee|null,payer:PublicKey):{
  platformFeeLamports:number;feeRecipient:string|null
}{
  validateAtomicLaunchFee(someFee,payer)
  return {
    platformFeeLamports:someFee?.lamports||0,
    feeRecipient:someFee?.lamports?someFee.recipient.toBase58():null
  }
}
