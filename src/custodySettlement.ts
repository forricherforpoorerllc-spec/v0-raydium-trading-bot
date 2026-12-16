/**
 * Fund-custody transfer submission.
 *
 * Sign exactly once with the fetched blockhash; never create/resend a
 * different transaction after an uncertain RPC response. RPC submission
 * acceptance does not constitute execution. This helper uses confirmed
 * signature status, including lookup of the history cache.
 */
import { Connection, Keypair, Transaction, TransactionMessage, VersionedTransaction, SystemProgram, SystemInstruction } from '@solana/web3.js';
import bs58 from 'bs58';
import { prepareCustodyJournal, markCustodyJournal } from './custodyJournal';

export interface CustodyTransferOptions {
  pollIntervalMs?: number;
  timeoutMs?: number;
  submissionTimeoutMs?: number;
  sessionId?: string;
  purpose?: string;
}

/** Suppress any secret-bearing RPC endpoint URLs in persisted diagnostics. */
function safeRpcError(error: any): string {
  return String(error?.message ?? error).replace(/https?:\/\/[^\s"'<>]+/gi, '[RPC URL hidden]').slice(0,200);
}

export async function submitCustodyTransfer(
  connection: Connection,
  transaction: Transaction,
  feePayer: Keypair,
  signers: Keypair[] = [],
  options: CustodyTransferOptions = {},
): Promise<string> {
  // This shared boundary protects EVERY caller (dashboard APIs, CLI, launch,
  // token authority, admin rescue, and scheduled sweep). DRY_RUN must never
  // sign and broadcast native-SOL or token custody transactions, even if a
  // higher-level route forgot its own guard.
  if (process.env.DRY_RUN === 'true')
    throw Error('CUSTODY_DRY_RUN_BROADCAST_FORBIDDEN')

  // An RPC load balancer may serve a stale blockhash. Ensure sufficient
  // remaining lifetime BEFORE signing/sending. Only read-only RPC calls
  // may be retried; never re-sign a transaction with uncertain status.
  let latest: Awaited<ReturnType<Connection['getLatestBlockhashAndContext']>> | undefined;
  let remainingBlocks = -1;
  for (let attempt=0; attempt<3; attempt++) {
    const candidate=await connection.getLatestBlockhashAndContext('confirmed');
    const currentHeight=await connection.getBlockHeight('confirmed');
    if (!Number.isSafeInteger(candidate.value.lastValidBlockHeight) ||
        !Number.isSafeInteger(currentHeight)) throw Error('CUSTODY_RPC_INVALID_BLOCK_HEIGHT');
    const remaining=candidate.value.lastValidBlockHeight-currentHeight;
    if (remaining >= 100) { latest=candidate; remainingBlocks=remaining; break; }
    if (attempt===2) throw Error('CUSTODY_RPC_STALE_BLOCKHASH_NO_BROADCAST: remaining_blocks='+remaining);
    await new Promise<void>(r=>setTimeout(r,200));
  }
  if (!latest) throw Error('CUSTODY_RPC_FRESH_BLOCKHASH_UNAVAILABLE');

  // The mainnet public RPC may reject an otherwise valid small platform fee
  // during sendRawTransaction preflight on a different load-balanced backend.
  // Validate the EXACT single-system-transfer instructions using the live RPC
  // without signing, then allow the ORIGINAL signed fee packet to be submitted
  // without a second server-side preflight. Other custody sends stay unchanged.
  const isSpotFee = /^spotfee_[0-9a-f]{32}$/.test(options.purpose || '');
  if (isSpotFee) {
    if (signers.length !== 0 || transaction.instructions.length !== 1 ||
        !transaction.instructions[0].programId.equals(SystemProgram.programId) ||
        SystemInstruction.decodeInstructionType(transaction.instructions[0]) !== 'Transfer' ||
        !transaction.instructions[0].keys[0]?.pubkey.equals(feePayer.publicKey))
      throw Error('CUSTODY_SPOT_FEE_MUST_BE_SINGLE_PAYER_TRANSFER');
    const probeMessage = new TransactionMessage({
      payerKey:feePayer.publicKey,
      recentBlockhash:latest.value.blockhash,
      instructions:transaction.instructions,
    }).compileToV0Message();
    const probe = await connection.simulateTransaction(new VersionedTransaction(probeMessage), {
      sigVerify:false,replaceRecentBlockhash:true,commitment:'confirmed',
    });
    if (probe.value.err !== null) {
      throw Error('CUSTODY_SPOT_FEE_READONLY_SIMULATION_FAILED_'+
        JSON.stringify(probe.value.err).slice(0,200));
    }
  }
  transaction.feePayer = feePayer.publicKey;
  transaction.recentBlockhash = latest.value.blockhash;
  transaction.sign(feePayer, ...signers);
  if (!transaction.signature) throw new Error('Missing signed custody transaction signature');

  const signature = bs58.encode(transaction.signature);
  // Persist the signed transaction identity BEFORE any network submission.
  // If the process dies after broadcast, restart can reconcile this signature.
  const sessionId = options.sessionId || process.env.BOT_SESSION_ID || 'standalone';
  prepareCustodyJournal(transaction, signature, latest.value.lastValidBlockHeight,
    sessionId, options.purpose);
  const intervalMs = Math.max(1, options.pollIntervalMs ?? 1500);
  const timeoutMs = Math.max(1, options.timeoutMs ?? 45000);
  const submissionTimeoutMs = options.submissionTimeoutMs ?? 12000;
  if (!Number.isSafeInteger(submissionTimeoutMs) ||
      submissionTimeoutMs < 1 || submissionTimeoutMs > 30000)
    throw Error('CUSTODY_INVALID_SUBMISSION_TIMEOUT');
  let sendError: string | null = null;
  let accepted = false;

  // Sign ONCE and submit ONCE from this process. The RPC node may retransmit
  // the IDENTICAL signed bytes/signature to leaders (no duplicate transfer).
  // maxRetries:0 previously disabled this reliability mechanism entirely.
  let sendTimer: ReturnType<typeof setTimeout> | undefined;
  console.log('CUSTODY_SEND_PREPARED '+JSON.stringify({
    signature, contextSlot:latest.context.slot, remainingBlocks,
    lastValidBlockHeight:latest.value.lastValidBlockHeight,
  }));
  try {
    const submittedSignature = await Promise.race([
      connection.sendRawTransaction(transaction.serialize(), {
        // Spot-fee transfers have already passed a fresh read-only
        // simulation with identical instructions and payer. Avoid a second
        // load-balanced preflight rejecting the same signed blockhash.
        skipPreflight: isSpotFee,
        preflightCommitment: 'confirmed',
        // Do not force the blockhash fetch backend's context slot on an
        // RPC load balancer's different submission backend. The same RPC
        // previously rejected a live swap with "Minimum context slot has
        // not been reached". Blockhash freshness is checked before signing.
        maxRetries: 12,
      }),
      new Promise<never>((_,reject)=>{
        sendTimer=setTimeout(()=>reject(Error('RPC_SUBMISSION_HTTP_TIMEOUT')),submissionTimeoutMs);
      }),
    ]);
    if (submittedSignature !== signature) {
      sendError = 'RPC_RETURNED_DIFFERENT_SIGNATURE';
      markCustodyJournal(signature, 'unknown', sendError, sessionId);
    } else {
      accepted = true;
      markCustodyJournal(signature, 'submitted', 'RPC accepted signed signature', sessionId);
    }
  } catch (error: any) {
    // HTTP failure/timeout is UNKNOWN, not proof of a dropped transaction.
    // Poll the pre-journaled signature; NEVER construct a second signature.
    sendError = safeRpcError(error);
    markCustodyJournal(signature, 'unknown', 'RPC_SUBMISSION_ERROR: '+sendError, sessionId);
  } finally {
    if (sendTimer) clearTimeout(sendTimer);
  }
  console.log('CUSTODY_SEND_RESPONSE '+JSON.stringify({
    signature, accepted, error:sendError || undefined,
  }));

  // Do not wait through the blockhash lifetime on a stuck HTTP connection.
  const deadline = Date.now() + timeoutMs;
  let lastStatusError: string | null = null;
  while (Date.now() <= deadline) {
    try {
      const response = await connection.getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      });
      const status = response.value[0];
      if (status?.confirmationStatus === 'finalized' && status.err) {
        markCustodyJournal(signature, 'failed', JSON.stringify(status.err), sessionId);
        throw new Error('CUSTODY_ONCHAIN_FAILED: ' + signature + ': ' + JSON.stringify(status.err));
      }
      if (status?.confirmationStatus === 'finalized' && !status.err) {
        markCustodyJournal(signature, 'confirmed', 'Finalized custody transfer', sessionId);
        return signature;
      }
      const currentHeight = await connection.getBlockHeight('confirmed');
      if (currentHeight > latest.value.lastValidBlockHeight) {
        // Keep initial submission diagnostics in the durable journal.
        const cause='Blockhash expired; rpcAccepted='+accepted+
          (sendError ? '; submitError='+sendError : '')+
          (lastStatusError ? '; statusError='+lastStatusError : '');
        markCustodyJournal(signature, 'unknown', cause, sessionId);
        throw new Error('CUSTODY_OUTCOME_UNKNOWN: '+signature+'; '+cause+
          '; reconcile original signature and balances before any new send');
      }
    } catch (error: any) {
      if (String(error?.message).startsWith('CUSTODY_')) throw error;
      lastStatusError = safeRpcError(error);
    }
    await new Promise<void>(resolve => setTimeout(resolve, intervalMs));
  }
  const cause='Signature receipt timeout; rpcAccepted='+accepted+
    (sendError ? '; submitError='+sendError : '')+
    (lastStatusError ? '; statusError='+lastStatusError : '');
  markCustodyJournal(signature, 'unknown', cause, sessionId);
  throw new Error('CUSTODY_OUTCOME_UNKNOWN: '+signature+'; '+cause+
    '; reconcile original signature and balances before any new send');
}
