import {Keypair,PublicKey} from '@solana/web3.js'
import {TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID} from '@solana/spl-token'
import {programForTokenBurn,exactTokenBurnAmount,makeVerifiedTokenBurnTransaction}
 from '../../src/tokenBurnCompatibility'

describe('SPL Token and Token-2022 — verified burn integration, NO BROADCAST',()=>{
 const mint=Keypair.generate().publicKey
 const signer=Keypair.generate().publicKey
 const ata=Keypair.generate().publicKey
 test('selects only actual token program owners (never user-provided guessed program)',()=>{
  expect(programForTokenBurn(TOKEN_PROGRAM_ID).equals(TOKEN_PROGRAM_ID)).toBe(true)
  expect(programForTokenBurn(TOKEN_2022_PROGRAM_ID).equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(()=>programForTokenBurn(Keypair.generate().publicKey)).toThrow(/UNSUPPORTED/)
 })
 test.each([TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID])(
  'constructs checked burn using the exact on-chain program for %p',
  (program)=>{
   const built=makeVerifiedTokenBurnTransaction({
    mint,mintProgramOwner:program,tokenAccount:ata,
    tokenAccountOwner:signer,signer,decimals:6,verifiedBalance:123456789n,
    amount:'12.345678',burnAll:false,
   })
   expect(built.tokenProgram.equals(program)).toBe(true)
   expect(built.burnAmount).toBe(12_345_678n)
   expect(built.transaction.instructions).toHaveLength(1)
   expect(built.transaction.instructions[0].programId.equals(program)).toBe(true)
   expect(built.transaction.instructions[0].keys[0].pubkey.equals(ata)).toBe(true)
   expect(built.transaction.instructions[0].keys[1].pubkey.equals(mint)).toBe(true)
   expect(built.transaction.instructions[0].keys[2].pubkey.equals(signer)).toBe(true)
  },
 )
 test('exact raw-unit calculation supports 9 and 18 decimals without floating multiplication',()=>{
  expect(exactTokenBurnAmount('0.000000001',9,10n,false)).toBe(1n)
  expect(exactTokenBurnAmount('0.000000000000000001',18,20n,false)).toBe(1n)
  expect(exactTokenBurnAmount(undefined,9,5n,true)).toBe(5n)
  expect(exactTokenBurnAmount('9.100000',6,10_000_000n,false)).toBe(9_100_000n)
 })
 test('invalid precision, missing balance and foreign signer fail before any transaction exists',()=>{
  expect(()=>exactTokenBurnAmount('1.0000001',6,10_000_000n,false)).toThrow(/EXCEEDS_MINT_PRECISION/)
  expect(()=>exactTokenBurnAmount('2',6,10n,false)).toThrow(/EXCEEDS_VERIFIED_BALANCE/)
  expect(()=>exactTokenBurnAmount('0',6,10n,false)).toThrow(/MUST_BE_POSITIVE/)
  expect(()=>exactTokenBurnAmount('1e5',6,10_000_000n,false)).toThrow(/DECIMAL_STRING/)
  expect(()=>exactTokenBurnAmount(undefined,6,0n,true)).toThrow(/INVALID_TOKEN_BALANCE/)
  expect(()=>makeVerifiedTokenBurnTransaction({
   mint,mintProgramOwner:TOKEN_2022_PROGRAM_ID,tokenAccount:ata,
   tokenAccountOwner:Keypair.generate().publicKey,signer,
   decimals:6,verifiedBalance:100n,amount:'0.00001',burnAll:false,
  })).toThrow(/SIGNER_NOT_TOKEN_OWNER/)
 })
})
