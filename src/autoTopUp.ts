/**
 * Mid-lap refills through the EXISTING verified funding/distribution path.
 * One worker serializes in-session refills, records the exact gross spend
 * and never resubmits an uncertain signed transaction.
 */
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'
import WalletWithNumber from './wallet'
import { distributeSol } from './utility'
import { getLapBuyBudgetSol, getLapWalletSpendableSol } from './lapFeeBalance'
import { getSimSolBalance } from './RaydiumSwap'
import { listCustodyJournal, markCustodyJournal, CustodyJournalEntry } from './custodyJournal'
import { swapConfig } from './swapConfig'
import {
  AutoTopUpNotice, getAutoTopUpSettings, getAutoTopUpTargetSol,
  getPendingAutoTopUp, noticeAutoTopUpIssue, planAutoTopUp,
  reserveAutoTopUp, settleAutoTopUp,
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
async function finalState(connection: Connection, sessionId: string,
  entry: CustodyJournalEntry): Promise<'confirmed' | 'failed' | 'unknown'> {
  if (entry.state === 'confirmed' || entry.state === 'failed') return entry.state
  const data = await connection.getSignatureStatuses([entry.signature],
    { searchTransactionHistory: true })
  const status = data.value[0]
  if (!status || status.confirmationStatus !== 'finalized') return 'unknown'
  const result = status.err ? 'failed' : 'confirmed'
  markCustodyJournal(entry.signature, result,
    result === 'confirmed' ? 'Auto Top-Up original receipt finalized'
      : 'Auto Top-Up original receipt rejected on-chain', sessionId)
  return result
}
/** Never sign another refill until the original reservation is resolved.
 * There is no unsigned second attempt after an ambiguous RPC outcome.
 */
async function reconcilePrevious(connection: Connection, sessionId: string,
  wallet: string): Promise<'clear' | 'blocked' | 'completed'> {
  const previous = getPendingAutoTopUp(sessionId, wallet)
  if (!previous) return 'clear'
  const purpose = 'autotopup_' + previous.id
  const matches = listCustodyJournal(sessionId).filter(e =>
    e.purpose === purpose || e.purpose === purpose + '_fee')
  const recipient = matches.find(e => e.purpose === purpose)
  if (!recipient) {
    // The custody journal is durably created BEFORE any network send.
    // No matching signature means no refill transfer was broadcast.
    settleAutoTopUp(sessionId, previous.id, 'failed')
    return 'clear'
  }
  const recipientState = await finalState(connection, sessionId, recipient)
  if (recipientState === 'failed') {
    settleAutoTopUp(sessionId, previous.id, 'failed', recipient.signature)
    return 'clear'
  }
  if (recipientState !== 'confirmed') return 'blocked'
  const feeExpected = swapConfig.PLATFORM_FEE_BPS > 0 && !!swapConfig.PLATFORM_FEE_WALLET
  const fee = matches.find(e => e.purpose === purpose + '_fee')
  if (feeExpected) {
    if (!fee || await finalState(connection, sessionId, fee) !== 'confirmed')
      return 'blocked'
  }
  notify(settleAutoTopUp(sessionId, previous.id, 'confirmed', recipient.signature))
  return 'completed'
}
export function grossTopUpLamports(netLamports: number, feeBps: number): number {
  if (!Number.isSafeInteger(netLamports) || netLamports <= 0 ||
      !Number.isSafeInteger(feeBps) || feeBps < 0 || feeBps >= 10000)
    throw Error('TOP_UP_INVALID_FUNDING_PLAN')
  let gross = Math.ceil(netLamports * 10000 / (10000 - feeBps))
  if (gross - Math.floor(gross * feeBps / 10000) < netLamports) gross++
  if (!Number.isSafeInteger(gross)) throw Error('TOP_UP_GROSS_EXCEEDS_SAFE_LAMPORTS')
  return gross
}
export async function maybeTopUpForBuy(params: {
  sessionId: string
  connection: Connection
  adminPrivateKey: string
  walletKeypair: Keypair
  walletNumber: number
  buyBudgetSol: number
  canFund: () => boolean
}): Promise<number> {
  const { sessionId, connection, adminPrivateKey, walletKeypair, walletNumber,
    buyBudgetSol, canFund } = params
  if (!canFund() || !getAutoTopUpSettings(sessionId).enabled) return buyBudgetSol
  const targetSol = getAutoTopUpTargetSol(sessionId)
  const floor = Math.max(0.00002, Math.max(0, targetSol - 0.016) * 0.3)
  if (buyBudgetSol >= floor) return buyBudgetSol

  return serialized(async () => {
    if (!canFund() || !getAutoTopUpSettings(sessionId).enabled) return buyBudgetSol
    const wallet = walletKeypair.publicKey
    const owner = wallet.toBase58()
    // A completed but unacknowledged refill can be reconciled read-only by
    // its ORIGINAL custody signatures. Unknown outcomes still block.
    try {
      if (await reconcilePrevious(connection, sessionId, owner) === 'blocked') return 0
    } catch {
      return 0 // network uncertainty must not trigger another signed payment
    }
    const currentSpendable = swapConfig.DRY_RUN ? getSimSolBalance(owner)
      : await getLapWalletSpendableSol(connection, wallet, sessionId)
    const currentBudget = swapConfig.DRY_RUN
      ? Math.max(0, currentSpendable - swapConfig.RENT_EXEMPT_SWAP_FEE)
      : await getLapBuyBudgetSol(connection, wallet, sessionId)
    const netLamports = planAutoTopUp(currentSpendable, currentBudget, targetSol)
    if (netLamports === 0) return currentBudget
    // The 1.5% (or currently configured) distribution charge applies once
    // to a refill, exactly as it does to the initial and rotated wallets.
    // Per-finalized-trade 0.5% fees remain governed by the trading router.
    const grossLamports = grossTopUpLamports(netLamports, swapConfig.PLATFORM_FEE_BPS)
    const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminPrivateKey))
    const currentAdmin = swapConfig.DRY_RUN
      ? Math.floor(getSimSolBalance(adminKeypair.publicKey.toBase58()) * LAMPORTS_PER_SOL)
      : await connection.getBalance(adminKeypair.publicKey, 'confirmed')
    if (!Number.isSafeInteger(currentAdmin) || currentAdmin < 0)
      throw new Error('Auto Top-Up admin balance could not be verified')
    const adminReserve = Math.max(20_000_000,
      swapConfig.JITO_ENABLED ? swapConfig.JITO_TIP_LAMPORTS * 6 : 0)
    if (currentAdmin < grossLamports + adminReserve) {
      notify(noticeAutoTopUpIssue(sessionId, 'admin_low', walletNumber,
        'Admin SOL is insufficient for the next wallet refill. Add SOL to the admin wallet.'))
      return 0
    }
    if (!canFund()) return currentBudget
    // Do all independent RPC preflight reads before reserving money.
    if (!swapConfig.DRY_RUN) {
      const pre = await connection.getBalance(wallet, 'confirmed')
      if (!Number.isSafeInteger(pre) || pre < 0)
        throw new Error('TOP_UP_RECIPIENT_PREFLIGHT_UNVERIFIABLE')
    }
    if (!canFund()) return currentBudget
    const reservation = reserveAutoTopUp(sessionId, walletNumber, owner,
      grossLamports, grossLamports - Math.floor(grossLamports * swapConfig.PLATFORM_FEE_BPS / 10000))
    if ('reason' in reservation) {
      if (reservation.reason === 'limit') {
        notify(noticeAutoTopUpIssue(sessionId, 'limit', walletNumber,
          'Auto Top-Up session limit reached. Increase the limit or fund wallets manually after trading stops.'))
      }
      return 0
    }

    const purpose = 'autotopup_' + reservation.id
    try {
      const adminWallet = WalletWithNumber.fromPrivateKey(adminPrivateKey, 0)
      const targetWallet = WalletWithNumber.fromPrivateKey(
        bs58.encode(walletKeypair.secretKey), walletNumber)
      const result = await distributeSol(adminWallet, [targetWallet],
        grossLamports / LAMPORTS_PER_SOL, connection,
        { exactTotalLamports: grossLamports, requireUnfunded: false,
          maxConcurrency: 1, purpose })
      const signature = result.recipientSignatures?.[0] || undefined
      notify(settleAutoTopUp(sessionId, reservation.id, 'confirmed', signature))
      return swapConfig.DRY_RUN
        ? Math.max(0, getSimSolBalance(owner) - swapConfig.RENT_EXEMPT_SWAP_FEE)
        : await getLapBuyBudgetSol(connection, wallet, sessionId)
    } catch {
      // If no custody signature was durably prepared, nothing went on-chain
      // and the reservation may be safely released for a future attempt.
      // Otherwise, keep the reserved amount blocked pending reconciliation.
      let signed: CustodyJournalEntry[] = []
      try {
        signed = listCustodyJournal(sessionId).filter(e =>
          e.purpose === purpose || e.purpose === purpose + '_fee')
      } catch {
        // A failed journal read must NEVER be interpreted as no send.
        const notice = settleAutoTopUp(sessionId, reservation.id, 'unknown')
        notify(notice)
        return 0
      }
      if (signed.length === 0) {
        settleAutoTopUp(sessionId, reservation.id, 'failed')
        return 0
      }
      const notice = settleAutoTopUp(sessionId, reservation.id, 'unknown',
        signed.find(e => e.purpose === purpose)?.signature)
      notify(notice)
      return 0
    }
  })
}
