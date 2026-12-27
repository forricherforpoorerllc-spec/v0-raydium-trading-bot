import {Keypair} from '@solana/web3.js'
import {
  ExtensionType,TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,
} from '@solana/spl-token'
import {
  assertSupportedTokenCustodyMintExtensions,
  assertSupportedTokenCustodyAccountExtensions,
} from '../../src/walletTokenCustody'
import {prepareCustodyTokenAccountCloseInstructions} from '../../src/token2022CloseWithFees'
const pk=()=>Keypair.generate().publicKey
const owner=pk(),mint=pk(),address=pk()
function account(opts:Record<string,unknown>={}){
  return {address,mint,owner,amount:0n,isFrozen:false,
    closeAuthority:null,tlvData:Buffer.alloc(0),...opts} as any
}
function feeTlv(amount:bigint){
  const data=Buffer.alloc(12)
  data.writeUInt16LE(ExtensionType.TransferFeeAmount,0)
  data.writeUInt16LE(8,2)
  data.writeBigUInt64LE(amount,4)
  return data
}
describe('Token-2022 fee-aware recovery instructions (no network/broadcast)',()=>{
  test('admits only the known CPMM mint and account extension set',()=>{
    expect(()=>assertSupportedTokenCustodyMintExtensions([
      ExtensionType.MetadataPointer,ExtensionType.TokenMetadata,
      ExtensionType.TransferFeeConfig,ExtensionType.InterestBearingConfig,
      ExtensionType.ScaledUiAmountConfig,
    ])).not.toThrow()
    expect(()=>assertSupportedTokenCustodyAccountExtensions([
      ExtensionType.ImmutableOwner,ExtensionType.TransferFeeAmount,
    ])).not.toThrow()
    expect(()=>assertSupportedTokenCustodyMintExtensions([
      ExtensionType.TransferHook,
    ])).toThrow(/Unsupported/)
    expect(()=>assertSupportedTokenCustodyAccountExtensions([
      ExtensionType.MemoTransfer,
    ])).toThrow(/Unsupported/)
  })
  test('classic SPL empty account uses one close instruction',()=>{
    const result=prepareCustodyTokenAccountCloseInstructions({
      account:account(),programId:TOKEN_PROGRAM_ID,owner,destination:owner})
    expect(result).toHaveLength(1)
    expect(result[0].programId.equals(TOKEN_PROGRAM_ID)).toBe(true)
  })
  test('fee-bearing zero-amount Token-2022 account harvests then closes atomically',()=>{
    const result=prepareCustodyTokenAccountCloseInstructions({
      account:account({tlvData:feeTlv(123n)}),
      programId:TOKEN_2022_PROGRAM_ID,owner,destination:owner})
    expect(result).toHaveLength(2)
    expect(result.every(x=>x.programId.equals(TOKEN_2022_PROGRAM_ID))).toBe(true)
    expect(result[0].keys.some(x=>x.pubkey.equals(mint))).toBe(true)
    expect(result[1].keys[0].pubkey.equals(address)).toBe(true)
  })
  test('zero withheld fees do not send unnecessary harvest',()=>{
    const result=prepareCustodyTokenAccountCloseInstructions({
      account:account({tlvData:feeTlv(0n)}),
      programId:TOKEN_2022_PROGRAM_ID,owner,destination:owner})
    expect(result).toHaveLength(1)
  })
  test('wrong owner, close authority, frozen or nonempty account always rejects',()=>{
    for(const [opts,code] of [
      [{owner:pk()},'CUSTODY_CLOSE_OWNER_MISMATCH'],
      [{closeAuthority:pk()},'CUSTODY_CLOSE_AUTHORITY_MISMATCH'],
      [{amount:1n},'CUSTODY_CLOSE_TOKENS_REMAIN'],
      [{isFrozen:true},'CUSTODY_CLOSE_FROZEN_ACCOUNT'],
    ] as const){
      expect(()=>prepareCustodyTokenAccountCloseInstructions({
        account:account(opts),programId:TOKEN_2022_PROGRAM_ID,
        owner,destination:owner})).toThrow(code)
    }
  })
})
