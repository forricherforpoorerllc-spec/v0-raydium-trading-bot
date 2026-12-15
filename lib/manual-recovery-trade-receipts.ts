import { PublicKey, type Connection } from '@solana/web3.js'
import { listTradeJournal, reconcileTradeJournal, type TradeJournalEntry } from '../src/tradeJournal'

/** Only release owner withdrawal when exact preflight evidence is corroborated
 * by finalized chain progress, expired signed blockhash, and historical absence.
 * Never relabel the underlying receipt or grant permission to resume trading.
 */
async function verifyPreflightRejection(conn: Connection, entry: TradeJournalEntry): Promise<boolean> {
  const proof = entry.preflightRejection
  if (!proof || entry.state !== 'unknown' ||
      !Number.isSafeInteger(proof.observedSlot) || proof.observedSlot < 1 ||
      !Number.isSafeInteger(proof.lastValidBlockHeight) || proof.lastValidBlockHeight < 1) return false
  try {
    if (new PublicKey(proof.blockhash).toBase58() !== proof.blockhash) return false
  } catch { return false }
  const firstAvailable = await conn.getFirstAvailableBlock()
  if (!Number.isSafeInteger(firstAvailable) || firstAvailable < 0 ||
      firstAvailable > proof.observedSlot) return false
  const height = await conn.getBlockHeight('finalized')
  if (!Number.isSafeInteger(height) || height <= proof.lastValidBlockHeight + 150) return false
  const validity = await conn.isBlockhashValid(proof.blockhash, {
    commitment: 'finalized', minContextSlot: proof.observedSlot,
  })
  if (validity?.value !== false || !Number.isSafeInteger(validity.context?.slot) ||
      validity.context.slot < proof.observedSlot + 151) return false
  const statuses = await conn.getSignatureStatuses([entry.signature], {searchTransactionHistory: true})
  if (!Number.isSafeInteger(statuses?.context?.slot) || statuses.context.slot < validity.context.slot ||
      !Array.isArray(statuses.value) || statuses.value.length !== 1 || statuses.value[0] !== null) return false
  return (await conn.getTransaction(entry.signature, {
    commitment: 'finalized', maxSupportedTransactionVersion: 0,
  })) === null
}

/**
 * Owner-initiated withdrawal only, after the caller has acquired its existing
 * custody locks and verified that the worker has stopped. Never authorizes a
 * new trade, modifies restart fences, or releases unattended custody.
 */
export async function reviewManualRecoveryTradeReceipts(
  conn: Connection, sessionId: string,
): Promise<{ allowed: boolean; unresolved: number; failed: number }> {
  const summary = await reconcileTradeJournal(conn, sessionId)
  const blocked = { allowed: false, unresolved: summary.unresolved, failed: summary.failed }
  if (summary.unresolved === 0 && summary.failed === 0) return { ...blocked, allowed: true }

  const entries = listTradeJournal(sessionId)
  const pending = entries.filter(entry => entry.state !== 'confirmed' && entry.state !== 'failed')
  const failed = entries.filter(entry => entry.state === 'failed')
  const exceptions = [...pending, ...failed]
  if (pending.length !== summary.unresolved || failed.length !== summary.failed || exceptions.some(entry =>
    entry.sessionId !== sessionId || entry.kind !== 'swap' ||
    entry.bundleKey !== undefined || entry.bundleSize !== undefined ||
    !/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(entry.signature)
  ) || new Set(exceptions.map(entry => entry.signature)).size !== exceptions.length) return blocked

  for (const entry of pending) {
    if (!(await verifyPreflightRejection(conn, entry))) return blocked
  }

  // A terminal journal state alone cannot establish that an attempted trade
  // did not exchange assets. Independently re-read exact finalized failures.
  for (let i = 0; i < failed.length; i += 50) {
    const group = failed.slice(i, i + 50)
    const reply = await conn.getSignatureStatuses(
      group.map(entry => entry.signature), { searchTransactionHistory: true },
    )
    if (!Array.isArray(reply?.value) || reply.value.length !== group.length) return blocked
    if (group.some((entry, j) => {
      const status = reply.value[j]
      return status?.confirmationStatus !== 'finalized' ||
        !status.err || !Number.isSafeInteger(status.slot) || status.slot < 1 ||
        (entry.slot !== undefined && entry.slot !== status.slot)
    })) return blocked
  }
  // Existing custody-journal, ownership, token-inventory and fee checks
  // still run in the withdrawal endpoint. Unproven unknown and bundle outcomes stay fenced.
  return { ...blocked, allowed: true }
}
