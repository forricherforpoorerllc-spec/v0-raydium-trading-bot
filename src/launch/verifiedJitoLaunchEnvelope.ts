/**
 * Byte-exact Jito launch envelope preflight. Does not submit ANY transaction.
 * Transport, durable journals and on-chain finalization remain in src/jito.ts.
 *
 * Exactly 1 create, 1-3 independent buyers, and 1 owner-funded tip. The
 * program, pool address and single atomic platform fee are checked BEFORE
 * the proposed bundle may ever reach the live Jito sender.
 */
import {createPublicKey,verify as verifyEd25519} from 'crypto'
import {
  Keypair,PublicKey,SystemInstruction,SystemProgram,TransactionMessage,
  VersionedTransaction
} from '@solana/web3.js'
import {AtomicLaunchFee} from './atomicLaunchFee'

const MAX_SOLANA_PACKET=1232
const MIN_JITO_TIP_LAMPORTS=1000
const MAX_JITO_TIP_LAMPORTS=5000000

export interface VerifiedLaunchJitoEnvelope{
  transactions:VersionedTransaction[]
  signedBase64:string[]
  payerAddresses:string[]
  signatureBase64:string[]
  bytesPerTransaction:number[]
  poolId:string
  buyCount:number
  tipLamports:number
  totalSlots:number
  actualNetworkSubmission:false
}

export function verifySignedVersionedTransaction(tx:VersionedTransaction):void{
  // Next.js and the bot have independently locked copies of web3.js.
  // A valid v0 transaction may have a different constructor identity.
  // Verify its real v0 serialized message and Ed25519 signatures rather
  // than relying on instanceof across these package boundaries.
  if(!tx || typeof tx.serialize!=='function' ||
     !tx.message || typeof tx.message.serialize!=='function' ||
     !Array.isArray(tx.message.staticAccountKeys) ||
     !Array.isArray(tx.signatures) ||
     tx.version!==0)
    throw Error('JITO_LAUNCH_NOT_VERSIONED')
  const message=tx.message
  const needed=message.header.numRequiredSignatures
  if(!Number.isSafeInteger(needed)||needed<1||
    tx.signatures.length!==needed||message.staticAccountKeys.length<needed)
    throw Error('JITO_LAUNCH_MISSING_REQUIRED_SIGNATURES')
  for(let i=0;i<needed;i++){
    const key=message.staticAccountKeys[i]
    const signature=tx.signatures[i]
    if(!key||!signature||signature.length!==64||signature.every(b=>b===0))
      throw Error('JITO_LAUNCH_SIGNATURE_UNSET')
    const verifier=createPublicKey({
      key:Buffer.concat([
        Buffer.from('302a300506032b6570032100','hex'),
        key.toBuffer()
      ]),format:'der',type:'spki'
    })
    if(!verifyEd25519(null,Buffer.from(message.serialize()),verifier,
        Buffer.from(signature)))
      throw Error('JITO_LAUNCH_INVALID_ED25519_SIGNATURE')
  }
  if(tx.serialize().length>MAX_SOLANA_PACKET)
    throw Error('JITO_LAUNCH_TRANSACTION_PACKET_TOO_LARGE')
}

export function prepareVerifiedLaunchJitoEnvelope(params:{
  create:VersionedTransaction
  buys:VersionedTransaction[]
  targetProgramId:PublicKey
  targetPoolId:PublicKey
  launchFee:AtomicLaunchFee|null
  tipPayer:Keypair
  tipRecipient:PublicKey
  tipLamports:number
}):VerifiedLaunchJitoEnvelope{
  const {create,buys,targetProgramId,targetPoolId,launchFee,
    tipPayer,tipRecipient,tipLamports}=params
  if(!Array.isArray(buys)||buys.length<1||buys.length>3)
    throw Error('JITO_LAUNCH_REQUIRES_1_TO_3_BUYERS')
  if(!Number.isSafeInteger(tipLamports)||tipLamports<MIN_JITO_TIP_LAMPORTS||
    tipLamports>MAX_JITO_TIP_LAMPORTS)
    throw Error('JITO_LAUNCH_INVALID_TIP_LAMPORTS')
  if(tipRecipient.equals(tipPayer.publicKey)||tipRecipient.equals(PublicKey.default))
    throw Error('JITO_LAUNCH_INVALID_TIP_RECIPIENT')
  const tradeTxs=[create,...buys]
  for(const tx of tradeTxs){
    verifySignedVersionedTransaction(tx)
    if(tx.message.addressTableLookups.length)
      throw Error('JITO_LAUNCH_ADDRESS_LOOKUPS_REQUIRE_VERIFIED_RESOLUTION')
  }
  const payerAddresses=tradeTxs.map(t=>t.message.staticAccountKeys[0].toBase58())
  if(new Set(payerAddresses).size!==payerAddresses.length)
    throw Error('JITO_LAUNCH_DUPLICATE_BUYER_OR_CREATOR_PAYER')
  const blockhash=create.message.recentBlockhash
  if(tradeTxs.some(t=>t.message.recentBlockhash!==blockhash))
    throw Error('JITO_LAUNCH_MULTIPLE_BLOCKHASHES_NOT_ALLOWED')
  for(const [index,tx] of tradeTxs.entries()){
    const ixs=TransactionMessage.decompile(tx.message).instructions
    const correct=ixs.some(ix=>ix.programId.equals(targetProgramId)&&
      ix.keys.some(k=>k.pubkey.equals(targetPoolId)))
    if(!correct)throw Error('JITO_LAUNCH_WRONG_POOL_OR_VENUE_IN_SLOT_'+index)
  }
  const createIxs=TransactionMessage.decompile(create.message).instructions
  const transfers=createIxs.flatMap(ix=>{
    if(!ix.programId.equals(SystemProgram.programId))return []
    try{return [SystemInstruction.decodeTransfer(ix)]}catch{return []}
  })
  if(launchFee&&launchFee.lamports>0){
    // Exactly one platform-directed transfer must exist, not merely one
    // correctly sized transfer alongside an extra incorrectly sized charge.
    // A missing or duplicate platform charge must reject the whole launch
    // envelope before any signed bytes are broadcast.
    const toPlatform=transfers.filter(t=>
      t.toPubkey.equals(launchFee.recipient))
    const matches=toPlatform.filter(t=>
      t.fromPubkey.equals(create.message.staticAccountKeys[0])&&
      t.lamports===BigInt(launchFee.lamports))
    if(toPlatform.length!==1||matches.length!==1)
      throw Error('JITO_LAUNCH_ATOMIC_PLATFORM_FEE_NOT_EXACTLY_ONCE')
  }
  const tipIx=SystemProgram.transfer({
    fromPubkey:tipPayer.publicKey,toPubkey:tipRecipient,lamports:tipLamports
  })
  const tip=new VersionedTransaction(new TransactionMessage({
    payerKey:tipPayer.publicKey,recentBlockhash:blockhash,
    instructions:[tipIx]
  }).compileToV0Message())
  tip.sign([tipPayer])
  verifySignedVersionedTransaction(tip)
  const transactions=[...tradeTxs,tip]
  if(transactions.length>5)throw Error('JITO_LAUNCH_BUNDLE_OVER_FIVE_SLOTS')
  return {
    transactions,
    signedBase64:transactions.map(t=>Buffer.from(t.serialize()).toString('base64')),
    payerAddresses:[...payerAddresses,tipPayer.publicKey.toBase58()],
    signatureBase64:transactions.map(t=>Buffer.from(t.signatures[0]).toString('base64')),
    bytesPerTransaction:transactions.map(t=>t.serialize().length),
    poolId:targetPoolId.toBase58(),buyCount:buys.length,tipLamports,
    totalSlots:transactions.length,actualNetworkSubmission:false
  }
}
