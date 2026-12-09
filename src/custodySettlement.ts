/**
 * Fund-custody transfer submission.
 *
 * Sign exactly once with the fetched blockhash; never create/resend a
 * different transaction after an uncertain RPC response. RPC submission
 * acceptance does not constitute execution. This helper uses confirmed
 * signature status, including lookup of the history cache.
 */
import { Connection, Keypair, Transaction } from '@solana/web3.js';
import bs58 from 'bs58';
import { prepareCustodyJournal, markCustodyJournal } from './custodyJournal';

export interface CustodyTransferOptions {
  pollIntervalMs?: number;
  timeoutMs?: number;
  sessionId?: string;
}

export async function submitCustodyTransfer(
  connection: Connection,
  transaction: Transaction,
  feePayer: Keypair,
  signers: Keypair[] = [],
  options: CustodyTransferOptions = {},
): Promise<string> {
  const latest = await connection.getLatestBlockhash('confirmed');
  transaction.feePayer = feePayer.publicKey;
  transaction.recentBlockhash = latest.blockhash;
  transaction.sign(feePayer, ...signers);
  if (!transaction.signature) throw new Error('Missing signed custody transaction signature');

  const signature = bs58.encode(transaction.signature);
  // Persist the signed transaction identity BEFORE any network submission.
  // If the process dies after broadcast, restart can reconcile this signature.
  const sessionId = options.sessionId || process.env.BOT_SESSION_ID || 'standalone';
  prepareCustodyJournal(transaction, signature, latest.lastValidBlockHeight, sessionId);
  const intervalMs = Math.max(1, options.pollIntervalMs ?? 1500);
  const timeoutMs = Math.max(1, options.timeoutMs ?? 45000);
  let sendError: string | null = null;

  try {
    const submittedSignature = await connection.sendRawTransaction(transaction.serialize(), {
      skipPreflight: false,
      preflightCommitment: 'confirmed',
      maxRetries: 0,
    });
    if (submittedSignature !== signature) {
      sendError = 'RPC returned a signature different from the signed transaction';
      markCustodyJournal(signature, 'unknown', sendError, sessionId);
    } else {
      markCustodyJournal(signature, 'submitted', '', sessionId);
    }
  } catch (error: any) {
    // Network failure can occur after the RPC accepted the transaction.
    // Poll the SAME signature; do not construct a replacement transfer.
    sendError = error?.message || String(error);
    // The RPC may have accepted the transfer before losing the response.
    markCustodyJournal(signature, 'unknown', sendError, sessionId);
  }

  const deadline = Date.now() + timeoutMs;
  let lastStatusError: string | null = null;
  while (Date.now() <= deadline) {
    try {
      const response = await connection.getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      });
      const status = response.value[0];
      if (status?.err) {
        markCustodyJournal(signature, 'failed', JSON.stringify(status.err), sessionId);
        throw new Error('CUSTODY_ONCHAIN_FAILED: ' + signature + ': ' + JSON.stringify(status.err));
      }
      if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') {
        markCustodyJournal(signature, 'confirmed', '', sessionId);
        return signature;
      }
      const currentHeight = await connection.getBlockHeight('confirmed');
      if (currentHeight > latest.lastValidBlockHeight) {
        // Do not automatically resubmit even after expiry; a delayed RPC
        // status can still conceal an already landed transfer.
        markCustodyJournal(signature, 'unknown', 'Blockhash expired without verified receipt', sessionId);
        throw new Error('CUSTODY_OUTCOME_UNKNOWN: blockhash expired without verified receipt: ' + signature);
      }
    } catch (error: any) {
      if (String(error?.message).startsWith('CUSTODY_')) throw error;
      lastStatusError = error?.message || String(error);
    }
    await new Promise<void>(resolve => setTimeout(resolve, intervalMs));
  }
  markCustodyJournal(signature, 'unknown', 'Signature receipt timeout', sessionId);
  throw new Error(
    'CUSTODY_OUTCOME_UNKNOWN: transfer ' + signature + ' was not verified within ' +
    timeoutMs + 'ms; reconcile signature and balances before any retry. ' +
    (sendError ? 'Submit: ' + sendError + '. ' : '') +
    (lastStatusError ? 'Status: ' + lastStatusError : ''),
  );
}
