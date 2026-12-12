/**
 * Metaplex Token Metadata CreateMetadataAccountV3 for classic SPL-token mints.
 *
 * Uses the documented on-chain ABI (instruction discriminator 33, DataV2).
 * Does NOT add an incompatible Token-2022 extension to a legacy SPL mint.
 * https://github.com/metaplex-foundation/mpl-token-metadata/blob/main/clients/js/src/generated/instructions/createMetadataAccountV3.ts
 *
 * Do not silently skip this instruction: the mint and Metadata PDA are
 * created in one atomic transaction in the dashboard launch path.
 */
import {Connection,PublicKey,SystemProgram,SYSVAR_RENT_PUBKEY,TransactionInstruction} from '@solana/web3.js'

export const METAPLEX_TOKEN_METADATA_PROGRAM = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s')

export interface FungibleMetadataFields {
  name: string
  symbol: string
  uri: string
}

function validateText(input: string, maxBytes: number, label: string): Buffer {
  if(typeof input !== 'string' || !input.trim() || input.includes('\0'))
    throw new Error('INVALID_SPL_METADATA_'+label)
  const bytes = Buffer.from(input,'utf8')
  if(bytes.length > maxBytes)
    throw new Error('SPL_METADATA_'+label+'_EXCEEDS_'+maxBytes+'_UTF8_BYTES')
  return bytes
}

export function validateFungibleMetadata(fields: FungibleMetadataFields): void {
  validateText(fields.name,32,'NAME')
  validateText(fields.symbol,10,'SYMBOL')
  validateText(fields.uri,200,'URI')
  let url: URL
  try {url = new URL(fields.uri)} catch {throw new Error('INVALID_SPL_METADATA_URI_URL')}
  if(url.protocol !== 'https:' || !url.hostname)
    throw new Error('SPL_METADATA_URI_MUST_BE_PUBLIC_HTTPS')
}

export function findFungibleMetadataPda(mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from('metadata'),METAPLEX_TOKEN_METADATA_PROGRAM.toBuffer(),mint.toBuffer()],
    METAPLEX_TOKEN_METADATA_PROGRAM
  )[0]
}

function borshString(input: string): Buffer {
  const bytes=Buffer.from(input,'utf8')
  const len=Buffer.alloc(4)
  len.writeUInt32LE(bytes.length,0)
  return Buffer.concat([len,bytes])
}

/**
 * DataV2:
 * name, symbol, URI (Borsh strings),
 * seller_fee_basis_points (u16, 0),
 * creators None, collection None, uses None,
 * is_mutable true, collection_details None.
 */
export function buildFungibleMetadataInstruction(
  mint: PublicKey,
  authority: PublicKey,
  fields: FungibleMetadataFields,
): TransactionInstruction {
  validateFungibleMetadata(fields)
  const data=Buffer.concat([
    Buffer.from([33]), // CreateMetadataAccountV3 discriminator.
    borshString(fields.name),
    borshString(fields.symbol),
    borshString(fields.uri),
    Buffer.from([0,0]), // seller fee basis points
    Buffer.from([0,0,0]), // creators, collection, uses = None
    Buffer.from([1,0]), // mutable = true; collection details = None
  ])
  return new TransactionInstruction({
    programId:METAPLEX_TOKEN_METADATA_PROGRAM,
    keys:[
      {pubkey:findFungibleMetadataPda(mint),isWritable:true,isSigner:false},
      {pubkey:mint,isWritable:false,isSigner:false},
      {pubkey:authority,isWritable:false,isSigner:true},
      {pubkey:authority,isWritable:true,isSigner:true},
      {pubkey:authority,isWritable:false,isSigner:true},
      {pubkey:SystemProgram.programId,isWritable:false,isSigner:false},
      {pubkey:SYSVAR_RENT_PUBKEY,isWritable:false,isSigner:false},
    ],
    data,
  })
}

function readString(data: Buffer, cursor: {value: number}): string {
  if(cursor.value+4>data.length)throw new Error('SPL_METADATA_TRUNCATED_STRING_LENGTH')
  const length=data.readUInt32LE(cursor.value)
  cursor.value+=4
  if(length>data.length-cursor.value || length>10000)throw new Error('SPL_METADATA_INVALID_BORSH_STRING')
  const value=data.subarray(cursor.value,cursor.value+length).toString('utf8')
  cursor.value+=length
  return value.replace(/\0+$/g,'')
}

export function decodeFungibleMetadataAccount(data: Buffer): {
  mint: PublicKey; updateAuthority: PublicKey; name: string; symbol: string; uri: string
} {
  if(data.length<1+32+32+4*3)throw new Error('SPL_METADATA_ACCOUNT_TOO_SHORT')
  // MetadataV1 account discriminator (Key::MetadataV1).
  if(data[0]!==4)throw new Error('NOT_A_METAPLEX_METADATA_ACCOUNT')
  const authority=new PublicKey(data.subarray(1,33))
  const mint=new PublicKey(data.subarray(33,65))
  const cursor={value:65}
  const name=readString(data,cursor),symbol=readString(data,cursor),uri=readString(data,cursor)
  return {mint,updateAuthority:authority,name,symbol,uri}
}

export async function verifyFungibleMetadataAccount(
  connection: Pick<Connection,'getAccountInfo'>,
  mint: PublicKey,
  authority: PublicKey,
  fields: FungibleMetadataFields,
): Promise<PublicKey> {
  const pda=findFungibleMetadataPda(mint)
  const info=await connection.getAccountInfo(pda,'confirmed')
  if(!info || !info.owner.equals(METAPLEX_TOKEN_METADATA_PROGRAM))
    throw new Error('METAPLEX_METADATA_ACCOUNT_MISSING_AFTER_MINT')
  const decoded=decodeFungibleMetadataAccount(Buffer.from(info.data))
  if(!decoded.mint.equals(mint) || !decoded.updateAuthority.equals(authority) ||
    decoded.name!==fields.name || decoded.symbol!==fields.symbol || decoded.uri!==fields.uri)
    throw new Error('METAPLEX_METADATA_ONCHAIN_FIELDS_MISMATCH')
  return pda
}
