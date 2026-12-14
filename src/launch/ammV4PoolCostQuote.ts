/**
 * Read-only AMM v4 fresh-pool cost quote. Does not construct or submit transactions.
 * Layout references: raydium-io/raydium-amm program/src/state.rs and processor.rs,
 * Initialize2 (post OpenBook-removal). Protocol fee is read from AmmConfig.
 * Account rent is a fresh-account upper bound, not a final transaction quote.
 */
import {Connection,PublicKey} from '@solana/web3.js'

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
    super('AMMV4_INSUFFICIENT_OWNER_SOL_FOR_POOL_AND_ATOMIC_BUYER_FUNDING')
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
