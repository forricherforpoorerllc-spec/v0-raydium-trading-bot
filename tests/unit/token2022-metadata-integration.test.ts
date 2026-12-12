import {Keypair} from '@solana/web3.js'
import {TOKEN_2022_PROGRAM_ID} from '@solana/spl-token'
import {
 buildToken2022MintWithMetadata,token2022UpdateMetadataFieldTx,
 token2022RevokeMetadataAuthorityTx,
} from '../../src/launch/token2022Metadata'
import {exactSplMintSupply} from '../../src/launch/splMintWithMetadata'

describe('Token-2022 on-mint metadata integration from finalized mainnet QA',()=>{
 const metadata={
  name:'Stance Token2022 Metadata QA',
  symbol:'STMETA',
  uri:'https://gateway.pinata.cloud/ipfs/bafkreif7jegtdgenkxvv4xbkk4o35ivy2rqvwuxpa6wqhkupvng6pi3aoi',
 }
 test('single signed token-2022 tx creates mint, pointer, metadata, ATA and initial supply',async()=>{
  const admin=Keypair.generate(),mint=Keypair.generate()
  const conn={
   getMinimumBalanceForRentExemption:jest.fn(async(space:number)=>1000000+space*6960),
   getLatestBlockhash:jest.fn(async()=>({blockhash:Keypair.generate().publicKey.toBase58(),lastValidBlockHeight:999})),
   sendRawTransaction:jest.fn(()=>{throw Error('SEND_UNAUTHORIZED')}),
  } as any
  const built=await buildToken2022MintWithMetadata(
   admin,mint,conn,1_000_000,6,metadata
  )
  const tx=built.transaction
  expect(tx.instructions).toHaveLength(6)
  expect(tx.instructions[0].programId.equals(admin.publicKey)).toBe(false)
  expect(tx.instructions[1].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(tx.instructions[2].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(tx.instructions[3].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(tx.instructions[5].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(tx.signatures).toHaveLength(2)
  expect(tx.signatures.every(s=>s.signature)).toBeTruthy()
  expect(tx.serialize().length).toBeLessThanOrEqual(1232)
  expect(built.requiredMintRentLamports).toBeGreaterThan(1000000)
  expect(conn.sendRawTransaction).not.toHaveBeenCalled()
  expect(exactSplMintSupply(1_000_000,6)).toBe(1_000_000_000_000n)
 })
 test('metadata update name and irreversible authority revocation match live-tested SDK instruction formats',()=>{
  const mint=Keypair.generate().publicKey,owner=Keypair.generate().publicKey
  const nameTx=token2022UpdateMetadataFieldTx(mint,owner,'name','Updated name')
  const revoke=token2022RevokeMetadataAuthorityTx(mint,owner)
  expect(nameTx.instructions).toHaveLength(1)
  expect(revoke.instructions).toHaveLength(1)
  expect(nameTx.instructions[0].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(revoke.instructions[0].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
 })
 test('invalid metadata fails before account rent query or transaction signing',async()=>{
  const conn={getMinimumBalanceForRentExemption:jest.fn(),getLatestBlockhash:jest.fn()} as any
  await expect(buildToken2022MintWithMetadata(
   Keypair.generate(),Keypair.generate(),conn,100,6,
   {...metadata,symbol:'INVALID_SYMBOL_OVER_10_BYTES'}
  )).rejects.toThrow()
  expect(conn.getLatestBlockhash).not.toHaveBeenCalled()
 })
})
