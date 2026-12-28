import {Keypair} from '@solana/web3.js'
import {ExtensionType,TOKEN_2022_PROGRAM_ID,TOKEN_PROGRAM_ID} from '@solana/spl-token'
import {assertRaydiumCpmmMintCompatibility} from '../../src/launch/verifiedCpmmPoolBuilder'

describe('Raydium CPMM existing-token compatibility (read-only, no wallet or broadcast)',()=>{
  test('classic SPL remains accepted',()=>{
    expect(()=>assertRaydiumCpmmMintCompatibility(TOKEN_PROGRAM_ID,6,6,[])).not.toThrow()
  })
  test('Token-2022 metadata-pointer and on-mint metadata are eligible',()=>{
    expect(()=>assertRaydiumCpmmMintCompatibility(TOKEN_2022_PROGRAM_ID,9,9,[
      ExtensionType.MetadataPointer,ExtensionType.TokenMetadata,
    ])).not.toThrow()
  })
  test('Token-2022 metadata plus transfer-fee configuration are eligible',()=>{
    expect(()=>assertRaydiumCpmmMintCompatibility(TOKEN_2022_PROGRAM_ID,6,6,[
      ExtensionType.TransferFeeConfig,ExtensionType.MetadataPointer,ExtensionType.TokenMetadata,
    ])).not.toThrow()
  })
  test('reject mismatched mint decimals before pool fees or transactions',()=>{
    expect(()=>assertRaydiumCpmmMintCompatibility(TOKEN_2022_PROGRAM_ID,9,6,[]))
      .toThrow('CPMM_MINT_DECIMALS_MISMATCH')
  })
  test('reject unsupported Token-2022 mint extensions before pool fees',()=>{
    expect(()=>assertRaydiumCpmmMintCompatibility(TOKEN_2022_PROGRAM_ID,6,6,[
      ExtensionType.TransferHook,
    ])).toThrow('CPMM_TOKEN2022_UNSUPPORTED_MINT_EXTENSION')
  })
  test('reject unrelated mint program',()=>{
    expect(()=>assertRaydiumCpmmMintCompatibility(Keypair.generate().publicKey,6,6,[]))
      .toThrow('CPMM_SPL_OR_TOKEN2022_MINT_REQUIRED')
  })
})
