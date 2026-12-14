/**
 * One SOL balance for the trading UI: on-chain SOL less confirmed unpaid 50bps
 * trade fees. It is the actual amount available to the trader's bot, not an
 * additional dashboard field or a customer prepayment.
 *
 * Trades still need ordinary SOL to pay blockchain rent and network costs.
 * Only the internal BUY planner subtracts that margin; it is not another fee.
 */
import {Connection,PublicKey} from '@solana/web3.js'
import {sumOutstandingLapFees} from './lapTradeFeeLedger'
import {swapConfig} from './swapConfig'

const LAMPORTS=1_000_000_000n
const BPS=50n
const DENOMINATOR=10_000n
// Same conservative network/ATA reserve used by unifiedSpotRouter before BUY.
export const LAP_BUY_SETTLEMENT_MARGIN_LAMPORTS=16_000_000n

export function netLapWalletLamports(
  rawLamports:number,unpaidFeeLamports:bigint,
):bigint{
  if(!Number.isSafeInteger(rawLamports)||rawLamports<0||
     unpaidFeeLamports<0n)
    throw Error('LAP_BALANCE_INVALID')
  const available=BigInt(rawLamports)-unpaidFeeLamports
  return available>0n?available:0n
}

/** The largest buy input whose 50bps charge + normal margin still fit.
 * This is a MAXIMUM, not a new fee or a request to prepay a deposit.
 * The router rechecks the latest actual balance immediately before signing.
 */
export function maxLapBuyLamports(
  netWalletLamports:bigint,margin=LAP_BUY_SETTLEMENT_MARGIN_LAMPORTS,
):bigint{
  if(netWalletLamports<0n||margin<0n)
    throw Error('LAP_BUY_INVALID_BALANCE_OR_MARGIN')
  if(netWalletLamports<=margin)return 0n
  const spendable=netWalletLamports-margin
  return (spendable*DENOMINATOR)/(DENOMINATOR+BPS)
}

export function lapWalletDisplaySol(rawLamports:number,unpaid:bigint):number{
  return Number(netLapWalletLamports(rawLamports,unpaid))/Number(LAMPORTS)
}

/** Live only: never read a mainnet fee journal during offline DRY_RUN. */
export async function getLapWalletSpendableSol(
  connection:Connection,owner:PublicKey,sessionId:string,
):Promise<number>{
  const raw=await connection.getBalance(owner,'confirmed')
  if(!Number.isSafeInteger(raw)||raw<0)
    throw Error('LAP_BALANCE_RPC_UNVERIFIABLE')
  if(swapConfig.DRY_RUN)return raw/Number(LAMPORTS)
  const due=sumOutstandingLapFees(sessionId,owner.toBase58())
  return lapWalletDisplaySol(raw,due)
}
export async function getLapBuyBudgetSol(
  connection:Connection,owner:PublicKey,sessionId:string,
):Promise<number>{
  // Preserve the existing in-memory simulation math during DRY_RUN.
  if(swapConfig.DRY_RUN){
    return Math.max(0,(await getLapWalletSpendableSol(connection,owner,sessionId))
      -swapConfig.RENT_EXEMPT_SWAP_FEE)
  }
  const raw=await connection.getBalance(owner,'confirmed')
  if(!Number.isSafeInteger(raw)||raw<0)
    throw Error('LAP_BALANCE_RPC_UNVERIFIABLE')
  const net=netLapWalletLamports(
    raw,sumOutstandingLapFees(sessionId,owner.toBase58()),
  )
  return Number(maxLapBuyLamports(net))/Number(LAMPORTS)
}
