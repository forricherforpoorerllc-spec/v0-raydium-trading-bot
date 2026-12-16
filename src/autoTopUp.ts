/**
 * Serialized SOL refills for the existing per-wallet / grouped-Jito buy paths.
 * No separate funding worker, no new swap route, no duplicate unsigned retry.
 * The worker survives a dashboard refresh and reads ON/OFF each check.
 */
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'
import WalletWithNumber from './wallet'
import { sendSol } from './utility'
import { getLapBuyBudgetSol, getLapWalletSpendableSol } from './lapFeeBalance'
import { getSimSolBalance } from './RaydiumSwap'
import { swapConfig } from './swapConfig'
import {
  AutoTopUpNotice, getAutoTopUpSettings, getAutoTopUpTargetSol,
  noticeAutoTopUpIssue, planAutoTopUp, reserveAutoTopUp, settleAutoTopUp,
} from '../lib/auto-top-up-state'

let notification: ((event: AutoTopUpNotice) => void) | null = null
export function setAutoTopUpEventCallback(callback: (event: AutoTopUpNotice) => void): void {
  notification = callback
}
let fundingQueue: Promise<void> = Promise.resolve()
function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const pending = fundingQueue.then(fn, fn)
  fundingQueue = pending.then(() => undefined, () => undefined)
  return pending
}
function notify(event: AutoTopUpNotice | null): void {
  if (event) notification?.(event)
}
export async function maybeTopUpForBuy(params: {
  sessionId: string
  connection: Connection
  adminPrivateKey: string
  wallet: PublicKey
  walletNumber: number
  buyBudgetSol: number
  canFund: () => boolean
}): Promise<number> {
  const { sessionId, connection, adminPrivateKey, wallet, walletNumber,
    buyBudgetSol, canFund } = params
  if (!canFund() || !getAutoTopUpSettings(sessionId).enabled) return buyBudgetSol
  // The inexpensive early check avoids queuing healthy wallets.
  const targetSol = getAutoTopUpTargetSol(sessionId)
  const fastFloor = Math.max(0.00002, Math.max(0, targetSol - 0.016) * 0.3)
  if (buyBudgetSol >= fastFloor) return buyBudgetSol

  return serialized(async () => {
    if (!canFund() || !getAutoTopUpSettings(sessionId).enabled) return buyBudgetSol
    const owner = wallet.toBase58()
    const currentSpendable = swapConfig.DRY_RUN
      ? getSimSolBalance(owner)
      : await getLapWalletSpendableSol(connection, wallet, sessionId)
    const currentBudget = swapConfig.DRY_RUN
      ? Math.max(0, currentSpendable - swapConfig.RENT_EXEMPT_SWAP_FEE)
      : await getLapBuyBudgetSol(connection, wallet, sessionId)
    const lamports = planAutoTopUp(currentSpendable, currentBudget, targetSol)
    if (lamports === 0) return currentBudget

    const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminPrivateKey))
    const currentAdmin = swapConfig.DRY_RUN
      ? Math.floor(getSimSolBalance(adminKeypair.publicKey.toBase58()) * LAMPORTS_PER_SOL)
      : await connection.getBalance(adminKeypair.publicKey, 'confirmed')
    if (!Number.isSafeInteger(currentAdmin) || currentAdmin < 0)
      throw new Error('Auto Top-Up admin balance could not be verified')
    // The admin retains enough SOL to pay future normal network fees / Jito
    // tips. This is a reserve, not another platform fee.
    const adminReserve = Math.max(20_000_000,
      swapConfig.JITO_ENABLED ? swapConfig.JITO_TIP_LAMPORTS * 6 : 0)
    if (currentAdmin < lamports + adminReserve) {
      notify(noticeAutoTopUpIssue(sessionId, 'admin_low', walletNumber,
        'Admin SOL is insufficient for the next wallet refill. Add SOL to the admin wallet.'))
      return 0
    }
    if (!canFund()) return currentBudget
    // Any read-only preflight must finish BEFORE reserving the transaction,
    // otherwise an RPC outage creates a false unresolved custody transfer.
    const preTransferLamports = swapConfig.DRY_RUN ? 0
      : await connection.getBalance(wallet, 'confirmed')
    if (!swapConfig.DRY_RUN &&
        (!Number.isSafeInteger(preTransferLamports) || preTransferLamports < 0))
      throw new Error('TOP_UP_RECIPIENT_PREFLIGHT_UNVERIFIABLE')
    if (!canFund()) return currentBudget
    const reservation = reserveAutoTopUp(sessionId, walletNumber, owner, lamports)
    if ('reason' in reservation) {
      if (reservation.reason === 'limit') {
        notify(noticeAutoTopUpIssue(sessionId, 'limit', walletNumber,
          'Auto Top-Up session limit reached. Increase the limit or fund wallets manually after trading stops.'))
      }
      // Unknown previous transfer or cap: never send a second transfer.
      return 0
    }

    let signature: string | undefined
    try {
      // Preflight has already completed, and the transfer is now durably
      // reserved before the first signed custody submission.
      const adminWallet = WalletWithNumber.fromPrivateKey(adminPrivateKey, 0)
      signature = await sendSol(adminWallet, wallet, lamports / LAMPORTS_PER_SOL,
        connection, lamports)
      if (!swapConfig.DRY_RUN) {
        // Confirm both the signed custody receipt and recipient credit.
        // If a later RPC is stale, retain the original transaction identity.
        const expected = preTransferLamports + lamports
        let credited = false
        for (let i = 0; i < 4; i++) {
          const observed = await connection.getBalance(wallet, 'confirmed')
          if (observed >= expected) { credited = true; break }
          await new Promise(resolve => setTimeout(resolve, 350))
        }
        if (!credited) throw new Error('TOP_UP_RECIPIENT_BALANCE_UNVERIFIED')
      }
    } catch (error) {
      // An RPC timeout after signing does NOT prove a failed transfer.
      // Persist "unknown", emit one actionable notice, and never replay it.
      const event = settleAutoTopUp(sessionId, reservation.id, 'unknown', signature)
      notify(event)
      return 0
    }
    // Once confirmed, never reclassify a completed transfer because a
    // subsequent read-only trading budget check happened to fail.
    const event = settleAutoTopUp(sessionId, reservation.id, 'confirmed', signature)
    notify(event)
    return swapConfig.DRY_RUN
      ? Math.max(0, getSimSolBalance(owner) - swapConfig.RENT_EXEMPT_SWAP_FEE)
      : await getLapBuyBudgetSol(connection, wallet, sessionId)
  })
}
