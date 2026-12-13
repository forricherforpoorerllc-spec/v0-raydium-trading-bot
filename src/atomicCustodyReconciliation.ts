/**
 * Restart-safe reconciliation for an atomic administrator + platform payout.
 *
 * This module NEVER signs, rebuilds, resends or creates a new transfer.
 * The exact source transaction is found through the existing durable custody
 * journal's operation identity; the transaction is accepted only after its
 * original signature and both transfer instructions are verified at finality.
 *
 * Operation IDs are explicit and must remain stable through restarts.
 * They are distinct from the transaction signature, which may only become
 * known after the original transfer has been signed and journaled.
 */
import {createHash} from 'crypto';
import {Connection} from '@solana/web3.js';
import {
  listCustodyJournal,markCustodyJournal,CustodyJournalEntry,
} from './custodyJournal';
import {
  AtomicCustodySplitPlan,AtomicCustodySplitReceipt,
  AtomicCustodySplitDeps,verifyAtomicCustodySplit,
} from './atomicCustodySplit';

const SESSION=/^[A-Za-z0-9_.-]{1,128}$/;
const OPERATION=/^[A-Za-z0-9_.-]{1,96}$/;
/** Stable, unique journal purpose. Reusing an ID never authorizes a second payout. */
export function atomicCustodyPurpose(sessionId:string,operationId:string):string{
  if(!SESSION.test(sessionId)||!OPERATION.test(operationId))
    throw Error('ATOMIC_SPLIT_BAD_OPERATION_ID');
  return 'atomic_'+createHash('sha256')
    .update(sessionId+'\0'+operationId).digest('hex').slice(0,40);
}

function matchingJournal(
  plan:AtomicCustodySplitPlan,sessionId:string,operationId:string,
):CustodyJournalEntry{
  const purpose=atomicCustodyPurpose(sessionId,operationId);
  const matching=listCustodyJournal(sessionId)
    .filter(entry=>entry.purpose===purpose);
  if(matching.length===0)throw Error('ATOMIC_SPLIT_ORIGINAL_SIGNATURE_NOT_FOUND');
  if(matching.length!==1)throw Error('ATOMIC_SPLIT_DUPLICATE_OPERATION_SIGNATURES');
  const entry=matching[0];
  if(entry.payer!==plan.administrator.toBase58())
    throw Error('ATOMIC_SPLIT_JOURNALED_FEE_PAYER_MISMATCH');
  if(entry.state==='failed')
    throw Error('ATOMIC_SPLIT_ORIGINAL_TRANSFER_FAILED');
  return entry;
}

/** Inspect just the original signed transfer, then record finality in custody.
 * A receipt cannot be marked verified merely because the journal says confirmed.
 * Any RPC error, absent receipt or mismatch remains unresolved, never retried.
 */
export async function reconcileAtomicCustodyOperation(
  connection:Connection,plan:AtomicCustodySplitPlan,
  sessionId:string,operationId:string,
  deps:AtomicCustodySplitDeps={},
):Promise<AtomicCustodySplitReceipt>{
  const entry=matchingJournal(plan,sessionId,operationId);
  // The custody signature may already be finalized while the RPC's
  // parsed-transaction index is briefly behind. Retry ONLY read-only lookups.
  // No new signature, fee transfer or bundle is ever submitted here.
  const read=deps.read??connection.getParsedTransaction.bind(connection);
  let parsed:Awaited<ReturnType<Connection['getParsedTransaction']>>=null;
  let lastReadError:unknown;
  for(let attempt=0;attempt<4;attempt++){
    try{
      parsed=await read(entry.signature,{
        commitment:'finalized',maxSupportedTransactionVersion:0,
      });
      lastReadError=undefined;
      if(parsed)break;
    }catch(error){
      lastReadError=error;
    }
    if(attempt<3)await new Promise<void>(resolve=>
      setTimeout(resolve,150*(attempt+1)));
  }
  if(!parsed){
    if(lastReadError)throw Error('ATOMIC_SPLIT_READ_ONLY_RECONCILIATION_UNAVAILABLE');
    throw Error('ATOMIC_SPLIT_ORIGINAL_RECEIPT_NOT_INDEXED');
  }
  const receipt=await verifyAtomicCustodySplit(
    connection,plan,entry.signature,{...deps,read:async()=>parsed},
  );
  // A successful read validates both destination transfers atomically.
  if(entry.state!=='confirmed'){
    markCustodyJournal(entry.signature,'confirmed',
      'Exact atomic administrator and platform split verified',sessionId);
  }
  return receipt;
}
