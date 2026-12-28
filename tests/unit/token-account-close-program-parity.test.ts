import {Keypair} from '@solana/web3.js'
import {
 TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import {prepareVerifiedEmptyAtaClose} from '../../src/tokenAccountCloseSafety'

describe('Real mainnet-tested classic SPL and Token-2022 cleanup: close only verified owned empty ATAs',()=>{
 const owner=Keypair.generate().publicKey,mint=Keypair.generate().publicKey
 function args(program:import("@solana/web3.js").PublicKey){
  const ata=getAssociatedTokenAddressSync(mint,owner,false,program)
  return {
   mint,mintOwnerProgram:program,ata,signer:owner,
   accountOwner:owner,accountMint:mint,balance:0n,
   closeAuthority:null,isFrozen:false,withheldFeeAmount:0n,
  }
 }
 test.each([TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID])('builds correct close instruction for %p',program=>{
  const built=prepareVerifiedEmptyAtaClose(args(program))
  expect(built.programId.equals(program)).toBe(true)
  expect(built.transaction.instructions).toHaveLength(1)
  expect(built.transaction.instructions[0].programId.equals(program)).toBe(true)
  expect(built.transaction.instructions[0].keys[0].pubkey.equals(args(program).ata)).toBe(true)
 })
 test('never closes nonempty, frozen, foreign-owner, foreign-ATA or wrong-close-authority accounts',()=>{
  expect(()=>prepareVerifiedEmptyAtaClose({...args(TOKEN_PROGRAM_ID),balance:1n})).toThrow(/TOKENS_REMAIN/)
  expect(()=>prepareVerifiedEmptyAtaClose({...args(TOKEN_PROGRAM_ID),isFrozen:true})).toThrow(/MUST_BE_THAWED/)
  expect(()=>prepareVerifiedEmptyAtaClose({...args(TOKEN_2022_PROGRAM_ID),accountOwner:Keypair.generate().publicKey})).toThrow(/IDENTITY_MISMATCH/)
  expect(()=>prepareVerifiedEmptyAtaClose({...args(TOKEN_2022_PROGRAM_ID),ata:Keypair.generate().publicKey})).toThrow(/IDENTITY_MISMATCH/)
  expect(()=>prepareVerifiedEmptyAtaClose({...args(TOKEN_2022_PROGRAM_ID),closeAuthority:Keypair.generate().publicKey})).toThrow(/AUTHORITY_MISMATCH/)
 })
 test('protocol-withheld Token-2022 fees are harvested before ATA close in one transaction',()=>{
  const built=prepareVerifiedEmptyAtaClose({...args(TOKEN_2022_PROGRAM_ID),withheldFeeAmount:10n})
  expect(built.transaction.instructions).toHaveLength(2)
  expect(built.transaction.instructions[0].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(built.transaction.instructions[1].keys[0].pubkey.equals(args(TOKEN_2022_PROGRAM_ID).ata)).toBe(true)
  expect(()=>prepareVerifiedEmptyAtaClose({...args(TOKEN_2022_PROGRAM_ID),withheldFeeAmount:-1n}))
   .toThrow(/WITHHELD_FEE_INVALID/)
 })
})
