/** Exact persisted, finalized bot-transaction counts (not wallet balances).
 * Derive from the existing durable session journal; do not make one new RPC
 * signature-history request per wallet on each dashboard refresh.
 */
import type {TradeJournalEntry} from '../src/tradeJournal';

export function confirmedSessionTransactionCounts(
  entries:readonly Pick<TradeJournalEntry,'payer'|'signature'|'state'|'kind'>[],
):Map<string,number>{
  const signaturesByWallet=new Map<string,Set<string>>();
  for(const tx of entries){
    if(tx.state!=='confirmed'||
       (tx.kind!=='swap'&&tx.kind!=='jito-bundle')||
       !tx.payer||!tx.signature)continue;
    const existing=signaturesByWallet.get(tx.payer)||new Set<string>();
    existing.add(tx.signature);
    signaturesByWallet.set(tx.payer,existing);
  }
  return new Map([...signaturesByWallet].map(([payer,set])=>[payer,set.size]));
}
