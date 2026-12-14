/** Byte-exact preflight for Pump.fun CreateV2 + FIRST creator buy.
 * The two packets are a single ordered Jito request. No extra wallet
 * creation, Jito/RPC network submission or balance mutation happens here.
 */
import {
  PublicKey,SystemInstruction,SystemProgram,TransactionMessage,VersionedTransaction
} from '@solana/web3.js'
import {verifySignedVersionedTransaction} from './verifiedJitoLaunchEnvelope'

const PUMP=new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P')

export interface VerifiedPumpCreatorBundleContext{
  venue:'pumpfun-creator-buy'
  mint:PublicKey
  platformFee:{recipient:PublicKey;lamports:number}
}

export function verifySignedPumpCreatorBundle(
  transactions:VersionedTransaction[],
  owner:PublicKey,
  expectation:VerifiedPumpCreatorBundleContext,
):void{
  if(expectation.venue!=='pumpfun-creator-buy'||
     transactions.length!==2||
     !Number.isSafeInteger(expectation.platformFee.lamports)||
     expectation.platformFee.lamports<=0||
     expectation.platformFee.recipient.equals(owner))
    throw Error('PUMP_CREATOR_BUNDLE_INVALID_EXPECTATION')
  const [create,buy]=transactions
  for(const tx of transactions)verifySignedVersionedTransaction(tx)
  if(!create.message.staticAccountKeys[0]?.equals(owner)||
     !buy.message.staticAccountKeys[0]?.equals(owner)||
     create.message.header.numRequiredSignatures!==2||
     buy.message.header.numRequiredSignatures!==1||
     !create.message.staticAccountKeys.some(k=>k.equals(expectation.mint)))
    throw Error('PUMP_CREATOR_BUNDLE_SIGNER_OR_MINT_MISMATCH')
  if(create.message.recentBlockhash!==buy.message.recentBlockhash)
    throw Error('PUMP_CREATOR_BUNDLE_BLOCKHASH_MISMATCH')
  if(create.message.addressTableLookups.length||buy.message.addressTableLookups.length)
    throw Error('PUMP_CREATOR_BUNDLE_UNRESOLVED_ADDRESS_LOOKUP')
  const createIxs=TransactionMessage.decompile(create.message).instructions
  const buyIxs=TransactionMessage.decompile(buy.message).instructions
  const pumpCreates=createIxs.filter(ix=>ix.programId.equals(PUMP))
  const pumpBuys=buyIxs.filter(ix=>ix.programId.equals(PUMP))
  if(pumpCreates.length!==1||pumpBuys.length!==1||
     !pumpCreates[0].keys.some(k=>k.pubkey.equals(expectation.mint))||
     !pumpBuys[0].keys.some(k=>k.pubkey.equals(expectation.mint)))
    throw Error('PUMP_CREATOR_BUNDLE_CREATE_OR_BUY_WRONG_PROGRAM')
  const feeMatches=(ixs:typeof createIxs)=>{
    let n=0
    for(const ix of ixs){
      if(!ix.programId.equals(SystemProgram.programId))continue
      try{
        const t=SystemInstruction.decodeTransfer(ix)
        if(t.fromPubkey.equals(owner)&&
           t.toPubkey.equals(expectation.platformFee.recipient)){
          if(BigInt(t.lamports.toString())!==BigInt(expectation.platformFee.lamports))
            throw Error('PUMP_CREATOR_BUNDLE_PLATFORM_FEE_AMOUNT_MISMATCH')
          n++
        }
      }catch(error){
        if(error instanceof Error&&
           error.message==='PUMP_CREATOR_BUNDLE_PLATFORM_FEE_AMOUNT_MISMATCH')
          throw error
      }
    }
    return n
  }
  if(feeMatches(createIxs)!==1||feeMatches(buyIxs)!==0)
    throw Error('PUMP_CREATOR_BUNDLE_ATOMIC_CREATE_FEE_NOT_EXACTLY_ONCE')
}
