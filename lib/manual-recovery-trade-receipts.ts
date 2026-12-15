import type { Connection } from '@solana/web3.js'
import { listTradeJournal, reconcileTradeJournal } from '../src/tradeJournal'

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
  if (summary.unresolved !== 0) return blocked
  if (summary.failed === 0) return { ...blocked, allowed: true }

  // A terminal journal state alone cannot establish that an attempted trade
  // did not exchange assets. Independently re-read exact finalized failures.
  const failed = listTradeJournal(sessionId).filter(entry => entry.state === 'failed')
  if (failed.length !== summary.failed || failed.some(entry =>
    entry.sessionId !== sessionId || entry.kind !== 'swap' ||
    entry.bundleKey !== undefined || entry.bundleSize !== undefined ||
    !/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(entry.signature)
  ) || new Set(failed.map(entry => entry.signature)).size !== failed.length) return blocked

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
  // still run in the withdrawal endpoint. Unknown and bundle outcomes stay fenced.
  return { ...blocked, allowed: true }
}
