import {Keypair,PublicKey} from '@solana/web3.js'
import {
 METAPLEX_TOKEN_METADATA_PROGRAM,buildFungibleMetadataInstruction,
 decodeFungibleMetadataAccount,findFungibleMetadataPda,
 verifyFungibleMetadataAccount,validateFungibleMetadata,
} from '../../src/launch/metaplexMetadata'
import {
 exactSplMintSupply,buildAtomicSplMintWithMetadata,
} from '../../src/launch/splMintWithMetadata'

const fields={name:'Dashboard Token QA',symbol:'DTQA',uri:'https://ipfs.io/ipfs/bafybeigdyrztauzbzl5yfrkxsbl3krlrjkewgiwdzctne6g2jwqthxdtii'}
const bstr=(str:string)=>{
 const a=Buffer.from(str,'utf8'),b=Buffer.alloc(4);b.writeUInt32LE(a.length,0)
 return Buffer.concat([b,a])
}

describe('Legacy SPL Metaplex V3 — no broadcast',()=>{
 test('CreateMetadataAccountV3 ABI uses discriminator 33, correct DataV2 and account roles',()=>{
  const admin=Keypair.generate().publicKey,mint=Keypair.generate().publicKey
  const ix=buildFungibleMetadataInstruction(mint,admin,fields)
  expect(ix.programId.equals(METAPLEX_TOKEN_METADATA_PROGRAM)).toBe(true)
  expect(ix.keys.map(k=>[k.isSigner,k.isWritable])).toEqual([
   [false,true],[false,false],[true,false],[true,true],[true,false],[false,false],[false,false],
  ])
  expect(ix.keys[0].pubkey.equals(findFungibleMetadataPda(mint))).toBe(true)
  expect(ix.keys[1].pubkey.equals(mint)).toBe(true)
  expect(ix.data).toEqual(Buffer.concat([
   Buffer.from([33]),bstr(fields.name),bstr(fields.symbol),bstr(fields.uri),
   Buffer.from([0,0,0,0,0,1,0])
  ]))
 })

 test('reject malformed or oversized metadata before constructing an instruction',()=>{
  expect(()=>validateFungibleMetadata({...fields,name:'x'.repeat(33)})).toThrow(/NAME_EXCEEDS/)
  expect(()=>validateFungibleMetadata({...fields,symbol:'é'.repeat(6)})).toThrow(/SYMBOL_EXCEEDS/)
  expect(()=>validateFungibleMetadata({...fields,uri:'https://a.example/'+ 'b'.repeat(200)})).toThrow(/URI_EXCEEDS/)
  expect(()=>validateFungibleMetadata({...fields,uri:'javascript:alert(1)'})).toThrow(/PUBLIC_HTTPS/)
  expect(()=>validateFungibleMetadata({...fields,name:'bad\0name'})).toThrow(/INVALID/)
 })

 test('full supply conversion avoids JS float multiplication and enforces u64 limit',()=>{
  expect(exactSplMintSupply(1_000_000_000,9)).toBe(1_000_000_000_000_000_000n)
  expect(exactSplMintSupply(42.25,6)).toBe(42_250_000n)
  expect(()=>exactSplMintSupply(10,11)).toThrow()
  expect(()=>exactSplMintSupply(20_000_000_000,9)).toThrow(/U64/)
  expect(()=>exactSplMintSupply(0.0000000001,9)).toThrow()
 })

 test('mint, ATA, supply, metadata PDA share ONE signed transaction, under packet limit',async()=>{
  const admin=Keypair.generate(),mint=Keypair.generate()
  const conn={
   getMinimumBalanceForRentExemption:jest.fn(async()=>2039280),
   getLatestBlockhash:jest.fn(async()=>({blockhash:Keypair.generate().publicKey.toBase58(),lastValidBlockHeight:1})),
  } as any
  const tx=await buildAtomicSplMintWithMetadata(admin,mint,conn,1_000_000_000,9,fields)
  expect(tx.instructions).toHaveLength(5)
  expect(tx.instructions[4].programId.equals(METAPLEX_TOKEN_METADATA_PROGRAM)).toBe(true)
  expect(tx.serialize().length).toBeLessThanOrEqual(1232)
  expect(tx.signatures).toHaveLength(2)
  expect(tx.signatures.every(s=>s.signature !==null)).toBe(true)
  expect(conn.getLatestBlockhash).toHaveBeenCalledTimes(1)
 })

 test('metadata account decoding verifies mint, authority, name, symbol and URI',async()=>{
  const admin=Keypair.generate().publicKey,mint=Keypair.generate().publicKey
  const data=Buffer.concat([
   Buffer.from([4]),admin.toBuffer(),mint.toBuffer(),
   bstr(fields.name),bstr(fields.symbol),bstr(fields.uri),
   Buffer.from([0,0,0,0,0,1])
  ])
  const decoded=decodeFungibleMetadataAccount(data)
  expect(decoded).toMatchObject(fields)
  const conn={getAccountInfo:jest.fn(async()=>({
   owner:METAPLEX_TOKEN_METADATA_PROGRAM,data,
  }))} as any
  const pda=await verifyFungibleMetadataAccount(conn,mint,admin,fields)
  expect(pda.equals(findFungibleMetadataPda(mint))).toBe(true)
  await expect(verifyFungibleMetadataAccount(conn,mint,admin,{...fields,symbol:'WRONG'}))
   .rejects.toThrow(/MISMATCH/)
 })
})
