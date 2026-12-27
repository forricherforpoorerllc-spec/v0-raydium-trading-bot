import {PublicKey,Transaction} from '@solana/web3.js'
import {
 TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,
 getAssociatedTokenAddressSync,createCloseAccountInstruction,
 createHarvestWithheldTokensToMintInstruction,
} from '@solana/spl-token'
import {programForTokenBurn} from './tokenBurnCompatibility'

/** Only close the signing owner's deterministic, empty ATA.
 * All amounts come from actual decoded RPC state, not a request body.
 */
export function prepareVerifiedEmptyAtaClose(args:{
 mint:PublicKey;mintOwnerProgram:PublicKey;ata:PublicKey;signer:PublicKey
 accountOwner:PublicKey;accountMint:PublicKey;balance:bigint
 closeAuthority:PublicKey|null;isFrozen:boolean;withheldFeeAmount?:bigint
}):{transaction:Transaction;programId:PublicKey}{
 const programId=programForTokenBurn(args.mintOwnerProgram)
 const expectedAta=getAssociatedTokenAddressSync(
  args.mint,args.signer,false,programId,
 )
 if(!expectedAta.equals(args.ata)||!args.accountOwner.equals(args.signer)||
    !args.accountMint.equals(args.mint))
  throw Error('CLOSE_ACCOUNT_IDENTITY_MISMATCH')
 if(args.closeAuthority&&!args.closeAuthority.equals(args.signer))
  throw Error('CLOSE_ACCOUNT_AUTHORITY_MISMATCH')
 if(args.isFrozen)throw Error('CLOSE_ACCOUNT_MUST_BE_THAWED')
 if(args.balance!==0n)throw Error('CLOSE_ACCOUNT_TOKENS_REMAIN')
 const withheld=args.withheldFeeAmount||0n
 if(withheld<0n)throw Error('CLOSE_ACCOUNT_WITHHELD_FEE_INVALID')
 if(withheld>0n&&!programId.equals(TOKEN_2022_PROGRAM_ID))
  throw Error('CLOSE_ACCOUNT_WITHHELD_FEE_WRONG_PROGRAM')
 // Transfer-fee amounts are owned by the configured mint-withdraw authority.
 // Permissionless harvest and close execute atomically in the original signed
 // custody transaction, recovering wallet rent without stranding fee balances.
 const transaction=new Transaction()
 if(withheld>0n)
  transaction.add(createHarvestWithheldTokensToMintInstruction(
   args.mint,[args.ata],programId))
 transaction.add(createCloseAccountInstruction(
  args.ata,args.signer,args.signer,[],programId))
 return {programId,transaction}
}
