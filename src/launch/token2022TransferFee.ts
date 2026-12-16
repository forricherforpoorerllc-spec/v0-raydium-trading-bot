/**
 * Token-2022 transfer-fee helpers backed by the same SPL SDK primitives
 * used in the signed, no-broadcast QA acceptance (real funded job skipped).
 *
 * A configured fee changes token economics. Never silently enable it.
 */
import {PublicKey,Transaction} from '@solana/web3.js'
import {
 TOKEN_2022_PROGRAM_ID,createInitializeTransferFeeConfigInstruction,
 createWithdrawWithheldTokensFromAccountsInstruction,
 createTransferCheckedWithFeeInstruction,
} from '@solana/spl-token'

export interface Token2022TransferFeeSelection {
 basisPoints:number
 maximumFeeBaseUnits:string
}
const U64MAX=18446744073709551615n
export function validateToken2022TransferFee(
 fee:Token2022TransferFeeSelection,
):{basisPoints:number;maximumFeeBaseUnits:bigint}{
 if(!Number.isSafeInteger(fee.basisPoints)||fee.basisPoints<0||fee.basisPoints>10000)
  throw Error('TOKEN2022_FEE_BASIS_POINTS_OUT_OF_RANGE')
 if(typeof fee.maximumFeeBaseUnits!=='string'||!/^\d+$/.test(fee.maximumFeeBaseUnits))
  throw Error('TOKEN2022_FEE_MAXIMUM_MUST_BE_RAW_INTEGER_STRING')
 const maximumFeeBaseUnits=BigInt(fee.maximumFeeBaseUnits)
 if(maximumFeeBaseUnits<0n||maximumFeeBaseUnits>U64MAX)
  throw Error('TOKEN2022_FEE_MAXIMUM_OUT_OF_U64_RANGE')
 return {basisPoints:fee.basisPoints,maximumFeeBaseUnits}
}
export function createToken2022FeeConfigIx(
 mint:PublicKey,admin:PublicKey,selection:Token2022TransferFeeSelection,
){
 const fee=validateToken2022TransferFee(selection)
 return createInitializeTransferFeeConfigInstruction(
  mint,admin,admin,fee.basisPoints,fee.maximumFeeBaseUnits,TOKEN_2022_PROGRAM_ID,
 )
}
/** Operates only between token accounts controlled by the same signer.
 * This is an explicit user-directed transfer; never a market-making loop.
 */
export function buildToken2022OwnedFeeTransfer(args:{
 mint:PublicKey;from:PublicKey;to:PublicKey;owner:PublicKey
 amount:bigint;decimals:number;expectedFee:bigint
}):Transaction{
 if(args.amount<=0n||args.amount>U64MAX||
    args.expectedFee<0n||args.expectedFee>U64MAX||
    !Number.isInteger(args.decimals)||args.decimals<0||args.decimals>18)
  throw Error('TOKEN2022_FEE_TRANSFER_INVALID_AMOUNT')
 if(args.from.equals(args.to))
  throw Error('TOKEN2022_FEE_TRANSFER_SELF_ACCOUNT')
 return new Transaction().add(createTransferCheckedWithFeeInstruction(
  args.from,args.mint,args.to,args.owner,
  args.amount,args.decimals,args.expectedFee,[],TOKEN_2022_PROGRAM_ID,
 ))
}
/** Withdraw fees withheld on one *owned* Token-2022 token account into
 * a different token account of the same wallet.
 */
export function buildToken2022OwnedFeeWithdrawal(args:{
 mint:PublicKey;sourceTokenAccount:PublicKey
 destinationTokenAccount:PublicKey;owner:PublicKey
}):Transaction{
 if(args.sourceTokenAccount.equals(args.destinationTokenAccount))
  throw Error('TOKEN2022_FEE_WITHDRAWAL_SOURCE_DESTINATION_SAME')
 return new Transaction().add(createWithdrawWithheldTokensFromAccountsInstruction(
  args.mint,args.destinationTokenAccount,args.owner,[],
  [args.sourceTokenAccount],TOKEN_2022_PROGRAM_ID,
 ))
}
