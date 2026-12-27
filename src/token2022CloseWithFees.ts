/**
 * Safe account closure for SPL and Token-2022 fee-bearing mints.
 * A zero spendable balance can still carry protocol-withheld Token-2022
 * fees. Those fees belong to the mint's fee-withdraw authority. The
 * permissionless harvest moves them to that mint, not to the platform.
 * Harvest and close share one signed, journaled atomic transaction.
 */
import {PublicKey,TransactionInstruction} from '@solana/web3.js'
import {
  type Account,TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,
  ExtensionType,getExtensionTypes,getTransferFeeAmount,
  createHarvestWithheldTokensToMintInstruction,createCloseAccountInstruction,
} from '@solana/spl-token'
import {assertSupportedTokenCustodyAccountExtensions} from './walletTokenCustody'

export function prepareCustodyTokenAccountCloseInstructions(args:{
  account:Account;programId:PublicKey;owner:PublicKey;destination:PublicKey;
}):TransactionInstruction[]{
  const {account,programId,owner,destination}=args
  if(!programId.equals(TOKEN_PROGRAM_ID)&&!programId.equals(TOKEN_2022_PROGRAM_ID))
    throw Error('CUSTODY_CLOSE_UNKNOWN_TOKEN_PROGRAM')
  if(!account.owner.equals(owner))throw Error('CUSTODY_CLOSE_OWNER_MISMATCH')
  if(account.closeAuthority&&!account.closeAuthority.equals(owner))
    throw Error('CUSTODY_CLOSE_AUTHORITY_MISMATCH')
  if(account.amount!==0n)throw Error('CUSTODY_CLOSE_TOKENS_REMAIN')
  if(account.isFrozen)throw Error('CUSTODY_CLOSE_FROZEN_ACCOUNT')
  const instructions:TransactionInstruction[]=[]
  if(programId.equals(TOKEN_2022_PROGRAM_ID)){
    const extensions=getExtensionTypes(account.tlvData)
    assertSupportedTokenCustodyAccountExtensions(extensions)
    const withheld=getTransferFeeAmount(account)?.withheldAmount??0n
    if(withheld<0n)throw Error('CUSTODY_CLOSE_NEGATIVE_WITHHELD_FEES')
    if(withheld>0n){
      if(!extensions.includes(ExtensionType.TransferFeeAmount))
        throw Error('CUSTODY_CLOSE_FEE_EXTENSION_MISSING')
      instructions.push(createHarvestWithheldTokensToMintInstruction(
        account.mint,[account.address],programId))
    }
  }
  instructions.push(createCloseAccountInstruction(
    account.address,destination,owner,[],programId))
  return instructions
}
