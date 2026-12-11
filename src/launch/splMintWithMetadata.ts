/**
 * Classic SPL token + Metaplex Metadata PDA, created as ONE atomic transaction.
 * No mint is sent if the metadata instruction cannot be included or validated.
 */
import {
 Connection,Keypair,PublicKey,SystemProgram,Transaction,
} from '@solana/web3.js'
import {
 TOKEN_PROGRAM_ID,MINT_SIZE,createInitializeMintInstruction,createMintToInstruction,
 createAssociatedTokenAccountInstruction,getAssociatedTokenAddressSync,
 getMinimumBalanceForRentExemptMint,
} from '@solana/spl-token'
import {submitCustodyTransfer} from '../custodySettlement'
import {
 buildFungibleMetadataInstruction,validateFungibleMetadata,
 verifyFungibleMetadataAccount,type FungibleMetadataFields,
} from './metaplexMetadata'

/** Supply expressed as decimal token units, converted without float multiplication. */
export function exactSplMintSupply(totalSupply: number,decimals: number): bigint {
 if(!Number.isFinite(totalSupply)||totalSupply<=0||
    !Number.isSafeInteger(decimals)||decimals<0||decimals>9)
  throw new Error('INVALID_SPL_SUPPLY_OR_DECIMALS')
 const str=String(totalSupply)
 if(!/^\d+(?:\.\d+)?$/.test(str))throw new Error('SPL_SUPPLY_MUST_BE_DECIMAL_NUMBER')
 const [integer,fraction='']=str.split('.')
 if(fraction.length>decimals)throw new Error('SPL_SUPPLY_EXCEEDS_MINT_DECIMAL_PRECISION')
 const raw=BigInt(integer)*10n**BigInt(decimals)+BigInt(fraction.padEnd(decimals,'0')||'0')
 if(raw<=0n||raw>18446744073709551615n)throw new Error('SPL_SUPPLY_OUTSIDE_U64')
 return raw
}

export async function buildAtomicSplMintWithMetadata(
 admin: Keypair,
 mint: Keypair,
 connection: Pick<Connection,'getMinimumBalanceForRentExemption' | 'getLatestBlockhash'>,
 totalSupply: number,
 decimals: number,
 metadata: FungibleMetadataFields,
): Promise<Transaction> {
 validateFungibleMetadata(metadata)
 const supplyRaw=exactSplMintSupply(totalSupply,decimals)
 const rent=await getMinimumBalanceForRentExemptMint(connection as Connection)
 const ata=getAssociatedTokenAddressSync(mint.publicKey,admin.publicKey)
 const tx=new Transaction().add(
  SystemProgram.createAccount({
   fromPubkey:admin.publicKey,newAccountPubkey:mint.publicKey,
   space:MINT_SIZE,lamports:rent,programId:TOKEN_PROGRAM_ID,
  }),
  createInitializeMintInstruction(mint.publicKey,decimals,admin.publicKey,admin.publicKey),
  createAssociatedTokenAccountInstruction(admin.publicKey,ata,admin.publicKey,mint.publicKey),
  createMintToInstruction(mint.publicKey,ata,admin.publicKey,supplyRaw),
  buildFungibleMetadataInstruction(mint.publicKey,admin.publicKey,metadata),
 )
 const {blockhash}=await connection.getLatestBlockhash('confirmed')
 tx.recentBlockhash=blockhash
 tx.feePayer=admin.publicKey
 tx.sign(admin,mint)
 if(tx.serialize().length>1232)
   throw new Error('SPL_MINT_WITH_METADATA_EXCEEDS_TRANSACTION_LIMIT_NO_BROADCAST')
 return tx
}

export async function createSPLTokenWithMetadata(
 admin: Keypair,connection: Connection,totalSupply:number,decimals:number,
 metadata: FungibleMetadataFields,launchRecoveryId:string,
 mint:Keypair=Keypair.generate(),
):Promise<{mintAddress:string;metadataAccount:string;mintSignature:string}> {
 // Caller may supply a pre-registered mint address for crash-safe recovery.
 // The classic CLI retains the previous generated-keypair default.
 const tx=await buildAtomicSplMintWithMetadata(admin,mint,connection,totalSupply,decimals,metadata)
 // journal-before-send and one canonical mint signature per launch attempt;
 // never submit another replacement mint automatically on ambiguous outcomes.
 const mintSignature=await submitCustodyTransfer(
  connection,tx,admin,[mint],{sessionId:launchRecoveryId}
 )
 const pda=await verifyFungibleMetadataAccount(connection,mint.publicKey,admin.publicKey,metadata)
 return {
  mintAddress:mint.publicKey.toBase58(),
  metadataAccount:pda.toBase58(),mintSignature,
 }
}
