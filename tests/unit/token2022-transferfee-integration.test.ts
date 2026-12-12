import {Keypair} from '@solana/web3.js'
import {TOKEN_2022_PROGRAM_ID} from '@solana/spl-token'
import {
 validateToken2022TransferFee,createToken2022FeeConfigIx,
 buildToken2022OwnedFeeTransfer,buildToken2022OwnedFeeWithdrawal,
} from '../../src/launch/token2022TransferFee'
import {buildToken2022MintWithMetadata} from '../../src/launch/token2022Metadata'

describe('Signed Token-2022 transfer fee preflight parity — NO BROADCAST',()=>{
 test('fee extension always requires opt-in and rejects out of range parameters',()=>{
  expect(validateToken2022TransferFee({basisPoints:150,maximumFeeBaseUnits:'10000'}))
    .toEqual({basisPoints:150,maximumFeeBaseUnits:10000n})
  expect(()=>validateToken2022TransferFee({basisPoints:10001,maximumFeeBaseUnits:'10000'}))
    .toThrow(/BASIS_POINTS/)
  expect(()=>validateToken2022TransferFee({basisPoints:150,maximumFeeBaseUnits:'1.00'}))
    .toThrow(/RAW_INTEGER/)
 })
 test('combined metadata + fee extension is in one signed mint without sending',async()=>{
  const admin=Keypair.generate(),mint=Keypair.generate()
  const conn={
   getMinimumBalanceForRentExemption:jest.fn(async(size:number)=>size*7000+900000),
   getLatestBlockhash:jest.fn(async()=>({blockhash:Keypair.generate().publicKey.toBase58()})),
   sendRawTransaction:jest.fn(()=>{throw Error('BROADCAST_FORBIDDEN')}),
  } as any
  const fields={name:'Transfer Fee Metadata QA',symbol:'TFQA',
   uri:'https://gateway.pinata.cloud/ipfs/bafkreif7jegtdgenkxvv4xbkk4o35ivy2rqvwuxpa6wqhkupvng6pi3aoi'}
  const selected={basisPoints:150,maximumFeeBaseUnits:'10000'}
  const combined=await buildToken2022MintWithMetadata(admin,mint,conn,1000,6,fields,selected)
  expect(combined.transaction.instructions).toHaveLength(7)
  expect(combined.transaction.instructions[2].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(combined.transaction.serialize().length).toBeLessThanOrEqual(1232)
  expect(combined.transaction.signatures.every(s=>s.signature)).toBeTruthy()
  const without=await buildToken2022MintWithMetadata(
   admin,Keypair.generate(),conn,1000,6,fields,
  )
  expect(without.transaction.instructions).toHaveLength(6)
  expect(conn.sendRawTransaction).not.toHaveBeenCalled()
 })
 test('owned transfer and withheld-fee withdrawal use Token-2022 instructions',()=>{
  const mint=Keypair.generate().publicKey,from=Keypair.generate().publicKey
  const to=Keypair.generate().publicKey,owner=Keypair.generate().publicKey
  const transfer=buildToken2022OwnedFeeTransfer({
    mint,from,to,owner,amount:100_000_000n,decimals:6,expectedFee:10000n,
  })
  const withdraw=buildToken2022OwnedFeeWithdrawal({
    mint,sourceTokenAccount:from,destinationTokenAccount:to,owner,
  })
  expect(transfer.instructions[0].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(withdraw.instructions[0].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(()=>buildToken2022OwnedFeeWithdrawal({
    mint,sourceTokenAccount:from,destinationTokenAccount:from,owner,
  })).toThrow(/SOURCE_DESTINATION_SAME/)
 })
})
