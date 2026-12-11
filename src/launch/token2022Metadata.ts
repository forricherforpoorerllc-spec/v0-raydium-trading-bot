/**
 * Token-2022 metadata-pointer/on-mint metadata. Built from the same Solana SDK
 * instructions and account layout that passed the real 3-stage mainnet QA.
 *
 * This is a different token program from classic SPL/Metaplex metadata.
 * The mint, pointer, metadata, owner ATA and initial supply are one atomic
 * signed transaction; unsupported conditions fail before any broadcast.
 */
import {
 Connection,Keypair,PublicKey,SystemProgram,Transaction,
} from '@solana/web3.js'
import {
 ExtensionType,TOKEN_2022_PROGRAM_ID,TYPE_SIZE,LENGTH_SIZE,getMintLen,
 createInitializeMetadataPointerInstruction,createInitializeMintInstruction,
 createAssociatedTokenAccountInstruction,createMintToInstruction,
 getAssociatedTokenAddressSync,getMint,getTokenMetadata,getMetadataPointerState,
 getAccount,
} from '@solana/spl-token'
import {
 pack,createInitializeInstruction,createUpdateFieldInstruction,
 createUpdateAuthorityInstruction,
} from '@solana/spl-token-metadata'
import {submitCustodyTransfer} from '../custodySettlement'
import {validateFungibleMetadata,type FungibleMetadataFields} from './metaplexMetadata'
import {exactSplMintSupply} from './splMintWithMetadata'
import {
  createToken2022FeeConfigIx,validateToken2022TransferFee,
  type Token2022TransferFeeSelection,
} from './token2022TransferFee'

export type Token2022MetadataFields=FungibleMetadataFields

export async function buildToken2022MintWithMetadata(
 admin:Keypair,mint:Keypair,
 connection:Pick<Connection,'getMinimumBalanceForRentExemption'|'getLatestBlockhash'>,
 totalSupply:number,decimals:number,fields:Token2022MetadataFields,
 feeSelection?:Token2022TransferFeeSelection,
):Promise<{transaction:Transaction;requiredMintRentLamports:number;ownerTokenAccount:PublicKey}>{
 validateFungibleMetadata(fields)
 const rawSupply=exactSplMintSupply(totalSupply,decimals)
 if(feeSelection)validateToken2022TransferFee(feeSelection)
 const mintSize=getMintLen(feeSelection
  ?[ExtensionType.MetadataPointer,ExtensionType.TransferFeeConfig]
  :[ExtensionType.MetadataPointer])
 const metadataPrototype={
  updateAuthority:admin.publicKey,mint:mint.publicKey,
  name:fields.name,symbol:fields.symbol,uri:fields.uri,
  additionalMetadata:[] as [string,string][],
 }
 // QA verified that Token-2022 MetadataPointer reallocates on initialize;
 // fund the mint for its FINAL on-mint TLV metadata size before allocation.
 const finalRentSpace=mintSize+TYPE_SIZE+LENGTH_SIZE+pack(metadataPrototype).length
 const rent=await connection.getMinimumBalanceForRentExemption(finalRentSpace,'confirmed')
 const ata=getAssociatedTokenAddressSync(
  mint.publicKey,admin.publicKey,false,TOKEN_2022_PROGRAM_ID,
 )
 const transaction=new Transaction().add(
  SystemProgram.createAccount({
   fromPubkey:admin.publicKey,newAccountPubkey:mint.publicKey,
   lamports:rent,space:mintSize,programId:TOKEN_2022_PROGRAM_ID,
  }),
  createInitializeMetadataPointerInstruction(
   mint.publicKey,admin.publicKey,mint.publicKey,TOKEN_2022_PROGRAM_ID,
  ),
  ...(feeSelection
    ?[createToken2022FeeConfigIx(mint.publicKey,admin.publicKey,feeSelection)]
    :[]),
  createInitializeMintInstruction(
   mint.publicKey,decimals,admin.publicKey,admin.publicKey,TOKEN_2022_PROGRAM_ID,
  ),
  createInitializeInstruction({
   programId:TOKEN_2022_PROGRAM_ID,metadata:mint.publicKey,
   updateAuthority:admin.publicKey,mint:mint.publicKey,mintAuthority:admin.publicKey,
   name:fields.name,symbol:fields.symbol,uri:fields.uri,
  }),
  createAssociatedTokenAccountInstruction(
   admin.publicKey,ata,admin.publicKey,mint.publicKey,TOKEN_2022_PROGRAM_ID,
  ),
  createMintToInstruction(
   mint.publicKey,ata,admin.publicKey,rawSupply,[],TOKEN_2022_PROGRAM_ID,
  ),
 )
 const {blockhash}=await connection.getLatestBlockhash('confirmed')
 transaction.feePayer=admin.publicKey
 transaction.recentBlockhash=blockhash
 transaction.sign(admin,mint)
 if(transaction.serialize().length>1232)
  throw Error('TOKEN2022_MINT_METADATA_TRANSACTION_TOO_LARGE_NO_BROADCAST')
 return {transaction,requiredMintRentLamports:rent,ownerTokenAccount:ata}
}

export async function verifyToken2022MintMetadata(
 connection:Connection,mint:PublicKey,authority:PublicKey,
 fields:Token2022MetadataFields,rawSupply:bigint,
):Promise<{metadataAccount:PublicKey;ownerTokenAccount:PublicKey}> {
 const info=await getMint(connection,mint,'confirmed',TOKEN_2022_PROGRAM_ID)
 if(info.supply!==rawSupply)throw Error('TOKEN2022_SUPPLY_MISMATCH')
 const ptr=getMetadataPointerState(info)
 if(!ptr?.metadataAddress?.equals(mint))
  throw Error('TOKEN2022_ONMINT_METADATA_POINTER_MISMATCH')
 const meta=await getTokenMetadata(connection,mint,'confirmed',TOKEN_2022_PROGRAM_ID)
 if(!meta||!meta.mint.equals(mint)||meta.name!==fields.name||
  meta.symbol!==fields.symbol||meta.uri!==fields.uri||
  !meta.updateAuthority?.equals(authority))
  throw Error('TOKEN2022_ONMINT_METADATA_FIELDS_MISMATCH')
 const ownerTokenAccount=getAssociatedTokenAddressSync(
  mint,authority,false,TOKEN_2022_PROGRAM_ID,
 )
 const token=await getAccount(connection,ownerTokenAccount,'confirmed',TOKEN_2022_PROGRAM_ID)
 if(token.amount!==rawSupply||!token.mint.equals(mint)||!token.owner.equals(authority))
  throw Error('TOKEN2022_OWNER_TOKEN_BALANCE_MISMATCH')
 return {metadataAccount:mint,ownerTokenAccount}
}

export async function createToken2022WithOnMintMetadata(
 admin:Keypair,connection:Connection,totalSupply:number,decimals:number,
 fields:Token2022MetadataFields,launchRecoveryId:string,
 feeSelection?:Token2022TransferFeeSelection,
 mint:Keypair=Keypair.generate(),
):Promise<{mintAddress:string;metadataAccount:string;mintSignature:string}> {
 // Caller may register the mint's public address before its only possible send.
 // Default preserves existing CLI, QA and independent builder behavior.
 const {transaction}=await buildToken2022MintWithMetadata(
  admin,mint,connection,totalSupply,decimals,fields,feeSelection,
 )
 const sig=await submitCustodyTransfer(
  connection,transaction,admin,[mint],{sessionId:launchRecoveryId},
 )
 const expected=exactSplMintSupply(totalSupply,decimals)
 const checked=await verifyToken2022MintMetadata(
  connection,mint.publicKey,admin.publicKey,fields,expected,
 )
 return {
  mintAddress:mint.publicKey.toBase58(),
  metadataAccount:checked.metadataAccount.toBase58(),
  mintSignature:sig,
 }
}

/** These mutate only metadata. On-chain authority signatures are still required. */
export function token2022UpdateMetadataFieldTx(
 mint:PublicKey,authority:PublicKey,
 field:'name'|'symbol'|'uri',value:string,
):Transaction {
 if(field==='name')validateFungibleMetadata({name:value,symbol:'T',uri:'https://example.com/t.json'})
 if(field==='symbol')validateFungibleMetadata({name:'T',symbol:value,uri:'https://example.com/t.json'})
 if(field==='uri')validateFungibleMetadata({name:'T',symbol:'T',uri:value})
 return new Transaction().add(createUpdateFieldInstruction({
  programId:TOKEN_2022_PROGRAM_ID,metadata:mint,updateAuthority:authority,field,value,
 }))
}
export function token2022RevokeMetadataAuthorityTx(
 mint:PublicKey,authority:PublicKey,
):Transaction {
 return new Transaction().add(createUpdateAuthorityInstruction({
  programId:TOKEN_2022_PROGRAM_ID,metadata:mint,
  oldAuthority:authority,newAuthority:null,
 }))
}
