import {launchPlatformFeeLamports} from './launchPricing'
/**
 * Read-only AMM v4 fresh-pool cost quote. Does not construct or submit transactions.
 * Layout references: raydium-io/raydium-amm program/src/state.rs and processor.rs,
 * Initialize2 (post OpenBook-removal). Protocol fee is read from AmmConfig.
 * Account rent is a fresh-account upper bound, not a final transaction quote.
 */
import {Connection,PublicKey,SystemProgram,TransactionMessage,LAMPORTS_PER_SOL} from '@solana/web3.js'
import {getAccount,getAssociatedTokenAddressSync,NATIVE_MINT,TOKEN_PROGRAM_ID} from '@solana/spl-token'
import {exactCpmmPoolAmounts} from './cpmmLiquidityUnits'

const PROGRAM=new PublicKey('675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8')
// 2 Pubkeys + 28 u64 + 31 u64 + one u64 fee in the packed Rust layout.
const FEE_OFFSET=2*32+(28+31)*8
const CONFIG_SIZE=FEE_OFFSET+8
const SIZES={pool:752,targetOrders:2208,lpMint:82,tokenAccount:165} as const

function rentLamports(value:number):bigint {
  if(!Number.isSafeInteger(value)||value<0)throw Error('AMMV4_INVALID_RENT_QUOTE')
  return BigInt(value)
}

export async function quoteAmmV4FreshPoolCosts(
  connection:Pick<Connection,'getAccountInfo'|'getMinimumBalanceForRentExemption'>
){
  const [config]=PublicKey.findProgramAddressSync([Buffer.from('amm_config_account_seed')],PROGRAM)
  const [account,pool,targetOrders,lpMint,tokenAccount]=await Promise.all([
    connection.getAccountInfo(config,'confirmed'),
    connection.getMinimumBalanceForRentExemption(SIZES.pool,'confirmed'),
    connection.getMinimumBalanceForRentExemption(SIZES.targetOrders,'confirmed'),
    connection.getMinimumBalanceForRentExemption(SIZES.lpMint,'confirmed'),
    connection.getMinimumBalanceForRentExemption(SIZES.tokenAccount,'confirmed'),
  ])
  if(!account||!account.owner.equals(PROGRAM)||account.data.length!==CONFIG_SIZE||account.executable)
    throw Error('AMMV4_POOL_FEE_CONFIG_UNVERIFIED')
  const protocolFeeLamports=account.data.readBigUInt64LE(FEE_OFFSET)
  // Two pool vaults and the owner's LP token account; owner WSOL is separate.
  const poolAccountRentLamports=rentLamports(pool)+rentLamports(targetOrders)+
    rentLamports(lpMint)+3n*rentLamports(tokenAccount)
  return {protocolFeeLamports,poolAccountRentLamports,
    tokenAccountRentLamports:rentLamports(tokenAccount),
    freshPoolSubtotalLamports:protocolFeeLamports+poolAccountRentLamports}
}

/** Read the fee for an already prepared message; never sign or send. */
export async function quoteAmmV4MessageFee(
  connection:Pick<Connection,'getFeeForMessage'>,
  message:Parameters<Connection['getFeeForMessage']>[0],
):Promise<bigint>{
  const response=await connection.getFeeForMessage(message,'confirmed')
  if(response.value===null||!Number.isSafeInteger(response.value)||response.value<0)
    throw Error('AMMV4_NETWORK_FEE_QUOTE_UNAVAILABLE')
  return BigInt(response.value)
}

export class AmmV4NativeBudgetError extends Error {
  constructor(readonly requiredLamports:bigint,readonly availableLamports:bigint){
    super('AMMV4_OWNER_INSUFFICIENT_NATIVE_SOL_FOR_WRAP_AND_FEES')
    this.name='AmmV4NativeBudgetError'
  }
}

/** Keep calculations in integer lamports, including the retained payer reserve. */
export function requireAmmV4NativeBudget(
  balanceLamports:bigint,
  expenses:readonly bigint[],
):bigint{
  if(balanceLamports<0n||expenses.some(n=>n<0n))
    throw Error('AMMV4_INVALID_NATIVE_BUDGET')
  const total=expenses.reduce((sum,n)=>sum+n,0n)
  if(balanceLamports<total)throw new AmmV4NativeBudgetError(total,balanceLamports)
  return total
}

export interface AmmV4WalletBudgetRequest {
  liquiditySol:number
  buyerCount:number
  buyerSol:number
  separateTransferLamports:number
}

/** Retain the existing fresh-payer reserve; it is not a charged fee. */
export function quoteAmmV4FreshBuyerFunding(
  buyerSpend:bigint,tokenAccountRent:bigint,systemRent:bigint,
):bigint{
  if(buyerSpend<=0n||tokenAccountRent<0n||systemRent<0n)
    throw Error('AMMV4_INVALID_BUYER_FUNDING')
  return buyerSpend+2n*tokenAccountRent+systemRent+50_000n
}

/** Read-only conservative fresh-pool quote, before reservation or signing. */
export async function quoteAmmV4WalletBudget(
  connection:Connection,owner:PublicKey,input:AmmV4WalletBudgetRequest,
){
  if(!input||typeof input!=='object'||
    typeof input.liquiditySol!=='number'||!Number.isFinite(input.liquiditySol)||
    !Number.isSafeInteger(input.buyerCount)||input.buyerCount<1||input.buyerCount>3||
    typeof input.buyerSol!=='number'||!Number.isFinite(input.buyerSol)||
    !Number.isSafeInteger(input.separateTransferLamports)||
    input.separateTransferLamports<1_000||input.separateTransferLamports>5_000_000)
    throw Error('AMMV4_INVALID_WALLET_BUDGET_REQUEST')
  // Reuse the existing exact decimal-to-lamport parser.
  const liquidityLamports=exactCpmmPoolAmounts(1n,100,input.liquiditySol).solLamports
  const spend=Math.floor(input.buyerSol*LAMPORTS_PER_SOL)
  const platformFee=launchPlatformFeeLamports('raydium-amm-v4',input.buyerCount)
  if(!Number.isSafeInteger(spend)||spend<=0||
     !Number.isSafeInteger(platformFee)||platformFee<=0)
    throw Error('AMMV4_INVALID_WALLET_BUDGET_AMOUNT')
  const buyerSpendLamports=BigInt(spend)
  const platformFeeLamports=BigInt(platformFee)
  const ownerWsol=getAssociatedTokenAddressSync(NATIVE_MINT,owner)
  const [pool,rawWsol,systemRent,block,balance]=await Promise.all([
    quoteAmmV4FreshPoolCosts(connection),
    connection.getAccountInfo(ownerWsol,'confirmed'),
    connection.getMinimumBalanceForRentExemption(0,'confirmed'),
    connection.getLatestBlockhash('confirmed'),
    connection.getBalance(owner,'confirmed'),
  ])
  let ownerWrappedLamports=0n
  if(rawWsol){
    if(!rawWsol.owner.equals(TOKEN_PROGRAM_ID))
      throw Error('AMMV4_OWNER_WSOL_ACCOUNT_WRONG_PROGRAM')
    const account=await getAccount(connection,ownerWsol,'confirmed',TOKEN_PROGRAM_ID)
    if(!account.owner.equals(owner)||!account.mint.equals(NATIVE_MINT)||account.isFrozen)
      throw Error('AMMV4_OWNER_INVALID_WSOL_ACCOUNT')
    ownerWrappedLamports=account.amount
  }
  const existingWsolUsedLamports=ownerWrappedLamports<liquidityLamports
    ?ownerWrappedLamports:liquidityLamports
  const liquidityTopUpLamports=liquidityLamports-existingWsolUsedLamports
  const ownerWsolRentLamports=rawWsol?0n:pool.tokenAccountRentLamports
  const retainedOwnerRentLamports=rentLamports(systemRent)
  const buyerFundingPerWallet=quoteAmmV4FreshBuyerFunding(
    buyerSpendLamports,pool.tokenAccountRentLamports,retainedOwnerRentLamports)
  const buyerFundingTotalLamports=buyerFundingPerWallet*BigInt(input.buyerCount)
  // Both owner messages use one signer with no compute-budget instruction.
  // This representative message is only quoted, never signed or submitted.
  const feeMessage=new TransactionMessage({
    payerKey:owner,recentBlockhash:block.blockhash,
    instructions:[SystemProgram.transfer({fromPubkey:owner,toPubkey:PROGRAM,lamports:1})],
  }).compileToV0Message()
  const networkFeePerOwnerMessage=await quoteAmmV4MessageFee(connection,feeMessage)
  const networkFeesLamports=2n*networkFeePerOwnerMessage
  const separateTransferLamports=BigInt(input.separateTransferLamports)
  const requiredLamports=liquidityTopUpLamports+ownerWsolRentLamports+
    pool.freshPoolSubtotalLamports+buyerFundingTotalLamports+platformFeeLamports+
    retainedOwnerRentLamports+networkFeesLamports+separateTransferLamports
  return {requiredLamports,availableLamports:rentLamports(balance),
    liquidityLamports,liquidityTopUpLamports,existingWsolUsedLamports,
    ownerWsolRentLamports,retainedOwnerRentLamports,protocolFeeLamports:pool.protocolFeeLamports,
    poolAccountRentLamports:pool.poolAccountRentLamports,buyerSpendLamports,
    buyerFundingPerWallet,buyerFundingTotalLamports,platformFeeLamports,
    networkFeesLamports,separateTransferLamports}
}
