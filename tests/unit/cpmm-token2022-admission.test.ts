import {ExtensionType} from '@solana/spl-token'
import {assertCpmmSupportedExtensions} from '../../src/launch/cpmmMintSupport'

describe('Raydium CPMM Token-2022 admission preflight',()=>{
  test('allows the exact extensions that the current CPMM program accepts',()=>{
    expect(()=>assertCpmmSupportedExtensions([
      ExtensionType.MetadataPointer,ExtensionType.TokenMetadata,
      ExtensionType.TransferFeeConfig,ExtensionType.InterestBearingConfig,
      ExtensionType.ScaledUiAmountConfig,
    ])).not.toThrow()
    expect(()=>assertCpmmSupportedExtensions([])).not.toThrow()
  })
  test.each([
    ExtensionType.NonTransferable,
    ExtensionType.TransferHook,
    ExtensionType.ConfidentialTransferMint,
    ExtensionType.PermanentDelegate,
    ExtensionType.MintCloseAuthority,
    ExtensionType.DefaultAccountState,
  ])('rejects unsupported extension %s before paying a pool fee',(extension)=>{
    expect(()=>assertCpmmSupportedExtensions([ExtensionType.MetadataPointer,extension]))
      .toThrow(/CPMM_TOKEN_2022_UNSUPPORTED_EXTENSIONS/)
  })
})
