/**
 * Raydium CPMM mint eligibility, taken from the current CPMM on-chain
 * Token-2022 extension allow-list (not from a token symbol or client flag).
 * Do not bypass the program's rules or collect a non-refundable pool fee for
 * a mint the program is known to reject.
 */
import {Connection,PublicKey} from '@solana/web3.js'
import {
  ExtensionType,TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,
  getExtensionTypes,unpackMint
} from '@solana/spl-token'

export const CPMM_TOKEN_2022_ALLOWED_EXTENSIONS=new Set<ExtensionType>([
  ExtensionType.TransferFeeConfig,
  ExtensionType.MetadataPointer,
  ExtensionType.TokenMetadata,
  ExtensionType.InterestBearingConfig,
  ExtensionType.ScaledUiAmountConfig,
])

export function assertCpmmSupportedExtensions(extensions:readonly ExtensionType[]):void {
  const unsupported=extensions.filter(e=>!CPMM_TOKEN_2022_ALLOWED_EXTENSIONS.has(e))
  if(unsupported.length)
    throw Error('CPMM_TOKEN_2022_UNSUPPORTED_EXTENSIONS: '+
      unsupported.map(e=>ExtensionType[e]||String(e)).join(', '))
}

export async function readCpmmMint(
  connection:Connection,mint:PublicKey,
):Promise<{
  programId:PublicKey;decimals:number;supply:bigint;
  tokenStandard:'spl'|'token2022';hasTransferFee:boolean;
}> {
  const raw=await connection.getAccountInfo(mint,'confirmed')
  if(!raw)throw Error('CPMM_MINT_NOT_FOUND')
  const token2022=raw.owner.equals(TOKEN_2022_PROGRAM_ID)
  if(!token2022&&!raw.owner.equals(TOKEN_PROGRAM_ID))
    throw Error('CPMM_MINT_IS_NOT_A_SUPPORTED_SOLANA_TOKEN_PROGRAM')
  const parsed=unpackMint(mint,raw,raw.owner)
  const extensions=token2022?getExtensionTypes(parsed.tlvData):[]
  if(token2022)assertCpmmSupportedExtensions(extensions)
  if(!Number.isInteger(parsed.decimals)||parsed.decimals<0||parsed.decimals>9)
    throw Error('CPMM_MINT_DECIMALS_OUT_OF_RANGE')
  return {
    programId:raw.owner,decimals:parsed.decimals,supply:parsed.supply,
    tokenStandard:token2022?'token2022':'spl',
    hasTransferFee:extensions.includes(ExtensionType.TransferFeeConfig),
  }
}
