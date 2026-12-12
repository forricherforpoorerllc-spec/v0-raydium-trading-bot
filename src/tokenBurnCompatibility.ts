/**
 * Shared checked burn construction for classic SPL and Token-2022.
 *
 * Program identity comes from the actual on-chain mint owner, never from
 * user input. The corresponding ATA and BurnChecked instruction MUST use
 * that same Token Program. This is not a transfer-fee withdrawal operation.
 */
import {PublicKey,Transaction} from '@solana/web3.js'
import {
 createBurnCheckedInstruction,TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,
} from '@solana/spl-token'

const U64_MAX=(1n<<64n)-1n
export function programForTokenBurn(mintAccountOwner:PublicKey):PublicKey{
 if(mintAccountOwner.equals(TOKEN_PROGRAM_ID))return TOKEN_PROGRAM_ID
 if(mintAccountOwner.equals(TOKEN_2022_PROGRAM_ID))return TOKEN_2022_PROGRAM_ID
 throw new Error('BURN_UNSUPPORTED_MINT_OWNER')
}

export function exactTokenBurnAmount(
 amount:number|string|undefined,decimals:number,
 balance:bigint,burnAll:boolean,
):bigint{
 if(!Number.isSafeInteger(decimals)||decimals<0||decimals>18)
  throw new Error('BURN_UNSUPPORTED_MINT_DECIMALS')
 if(balance<=0n||balance>U64_MAX)throw new Error('BURN_INVALID_TOKEN_BALANCE')
 if(burnAll)return balance
 if(typeof amount!=='number'&&typeof amount!=='string')
  throw new Error('BURN_AMOUNT_REQUIRED')
 if(typeof amount==='number' && !Number.isFinite(amount))
  throw new Error('BURN_AMOUNT_NOT_FINITE')
 const str=String(amount)
 if(!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(str))
  throw new Error('BURN_AMOUNT_MUST_BE_NONNEGATIVE_DECIMAL_STRING')
 const [whole,fraction='']=str.split('.')
 if(fraction.length>decimals)throw new Error('BURN_AMOUNT_EXCEEDS_MINT_PRECISION')
 const raw=BigInt(whole)*10n**BigInt(decimals)+
  BigInt(fraction.padEnd(decimals,'0')||'0')
 if(raw<=0n)throw new Error('BURN_AMOUNT_MUST_BE_POSITIVE')
 if(raw>balance)throw new Error('BURN_AMOUNT_EXCEEDS_VERIFIED_BALANCE')
 return raw
}

export function makeVerifiedTokenBurnTransaction(args:{
 mint:PublicKey
 mintProgramOwner:PublicKey
 tokenAccount:PublicKey
 tokenAccountOwner:PublicKey
 signer:PublicKey
 decimals:number
 verifiedBalance:bigint
 amount?:number|string
 burnAll:boolean
}):{transaction:Transaction;burnAmount:bigint;tokenProgram:PublicKey}{
 const tokenProgram=programForTokenBurn(args.mintProgramOwner)
 if(!args.tokenAccountOwner.equals(args.signer))
  throw new Error('BURN_SIGNER_NOT_TOKEN_OWNER')
 const burnAmount=exactTokenBurnAmount(args.amount,args.decimals,
   args.verifiedBalance,args.burnAll)
 const ix=createBurnCheckedInstruction(
  args.tokenAccount,args.mint,args.signer,
  burnAmount,args.decimals,[],tokenProgram,
 )
 return {transaction:new Transaction().add(ix),burnAmount,tokenProgram}
}
