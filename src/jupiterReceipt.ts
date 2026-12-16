/**
 * Read-only Solana mainnet reconciliation of a previously signed and submitted
 * standalone Jupiter v0 spot order. Does not sign, submit, retry, or recover.
 *
 * Only a finalized chain receipt whose FULL transaction MESSAGE matches the
 * exact originally prepared Jupiter order can satisfy this check.
 *
 * The caller must explicitly provide a minimum token output and a maximum
 * total net SOL debit (including network fee, priority fee and account rent).
 * Unknown chain status, missing receipt fields or RPC errors NEVER authorize
 * a new submission.
 *
 * This is a custody/settlement check, not an audit of the programs embedded
 * in Jupiter's transaction. Signer-side instruction review is separate.
 */
import { Connection, PublicKey, VersionedTransaction } from '@solana/web3.js';
import bs58 from 'bs58';
import { JupiterPreparedSpotOrder } from './jupiterOrder';
import { JUPITER_SOL_MINT } from './jupiterQuote';

const U64_MAX = (1n << 64n) - 1n;
type ReceiptRpc = Pick<Connection, 'getSignatureStatuses' | 'getTransaction'>;

export interface JupiterReceiptPolicy {
  /** Exact transaction signature returned by an authorized external signer. */
  signature: string;
  /** Required actual INCREASE in the taker's output token holdings. */
  minOutputBaseUnits: string;
  /** Maximum net lamports deducted from the taker across the transaction. */
  maxNetSolDebitLamports: string;
}

export interface JupiterReceiptResult {
  kind:
    | 'pending-or-unknown'
    | 'finalized-execution-failed'
    | 'finalized-policy-violation'
    | 'finalized-verified';
  reason: string;
  signature: string;
  finalizedSlot: number | null;
  tokenIncreaseBaseUnits: string | null;
  netSolDebitLamports: string | null;
  networkFeeLamports: string | null;
  /** Never interpret unresolved or policy failures as permission to resend. */
  safeToResubmit: false;
  verifiedExactPreparedMessage: boolean;
}

function baseUnits(value: unknown, label: string, allowZero = false): bigint {
  if (typeof value !== 'string' ||
      !(allowZero ? /^(0|[1-9][0-9]*)$/ : /^[1-9][0-9]*$/).test(value)) {
    throw Error('JUPITER_RECEIPT_INVALID_' + label);
  }
  const n = BigInt(value);
  if (n > U64_MAX) throw Error('JUPITER_RECEIPT_INVALID_' + label);
  return n;
}

function unresolved(signature: string, reason: string, slot: number | null = null):
  JupiterReceiptResult {
  return {kind:'pending-or-unknown', reason, signature, finalizedSlot:slot,
    tokenIncreaseBaseUnits:null,netSolDebitLamports:null,networkFeeLamports:null,
    safeToResubmit:false,verifiedExactPreparedMessage:false};
}

type TokenEntry = {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string };
};

/** A missing owner on an output-mint account is not sufficient for ownership proof. */
function sumOwnedOutput(
  rows: TokenEntry[], owner: string, mint: string,
): { total: bigint; hasOwner: boolean } {
  let total=0n;
  let hasOwner=false;
  const indices=new Set<number>();
  for (const row of rows) {
    if (row.mint!==mint) continue;
    if (!Number.isSafeInteger(row.accountIndex) || row.accountIndex < 0) {
      throw Error('JUPITER_RECEIPT_BAD_TOKEN_ACCOUNT_INDEX');
    }
    if (row.owner===undefined || row.owner===null) {
      throw Error('JUPITER_RECEIPT_UNKNOWN_OUTPUT_ACCOUNT_OWNER');
    }
    if (row.owner!==owner) continue;
    if (indices.has(row.accountIndex)) {
      throw Error('JUPITER_RECEIPT_DUPLICATE_OUTPUT_ACCOUNT_INDEX');
    }
    indices.add(row.accountIndex);
    hasOwner=true;
    total+=baseUnits(row.uiTokenAmount?.amount,'TOKEN_AMOUNT',true);
  }
  return {total,hasOwner};
}

export async function reconcileFinalizedStandaloneJupiterOrder(
  rpc: ReceiptRpc,
  order: JupiterPreparedSpotOrder,
  policy: JupiterReceiptPolicy,
): Promise<JupiterReceiptResult> {
  if (order.source!=='jupiter-v2-unexecuted-order' ||
      order.readyForAutomaticExecution!==false ||
      order.signed!==false || order.broadcast!==false) {
    throw Error('JUPITER_RECEIPT_WRONG_ORDER_TYPE');
  }
  const inputMint=new PublicKey(order.inputMint).toBase58();
  const outputMint=new PublicKey(order.outputMint).toBase58();
  const taker=new PublicKey(order.taker).toBase58();
  if (inputMint!==JUPITER_SOL_MINT || outputMint===inputMint ||
      order.feePayer!==taker || order.requiredSigners.length!==1 ||
      order.requiredSigners[0]!==taker) {
    throw Error('JUPITER_RECEIPT_UNSUPPORTED_ORDER');
  }
  const minOutput=baseUnits(policy.minOutputBaseUnits,'MIN_OUTPUT');
  const maximumDebit=baseUnits(policy.maxNetSolDebitLamports,'MAX_NET_SOL_DEBIT');
  const intendedInput=baseUnits(order.inputAmountBaseUnits,'ORDER_INPUT');
  if (maximumDebit < intendedInput) throw Error('JUPITER_RECEIPT_MAX_DEBIT_BELOW_INPUT');

  let bytes: Uint8Array;
  try { bytes=bs58.decode(policy.signature); } catch {
    throw Error('JUPITER_RECEIPT_INVALID_SIGNATURE');
  }
  if (bytes.length!==64) throw Error('JUPITER_RECEIPT_INVALID_SIGNATURE');

  // Once an outcome is uncertain, only read the original signature.
  let status: Awaited<ReturnType<Connection['getSignatureStatuses']>>;
  try {
    status=await rpc.getSignatureStatuses([policy.signature],{searchTransactionHistory:true});
  } catch {
    throw Error('JUPITER_RECEIPT_STATUS_RPC_UNAVAILABLE');
  }
  const entry=status?.value?.[0];
  if (!entry) return unresolved(policy.signature,'SIGNATURE_NOT_FOUND');
  if (entry.confirmationStatus!=='finalized') {
    return unresolved(policy.signature,'SIGNATURE_NOT_FINALIZED');
  }
  if (!Number.isSafeInteger(entry.slot) || entry.slot < 0) {
    return unresolved(policy.signature,'SIGNATURE_STATUS_INVALID_SLOT');
  }

  let receipt: Awaited<ReturnType<Connection['getTransaction']>>;
  try {
    receipt=await rpc.getTransaction(policy.signature,{
      commitment:'finalized',
      maxSupportedTransactionVersion:0,
    });
  } catch {
    throw Error('JUPITER_RECEIPT_TRANSACTION_RPC_UNAVAILABLE');
  }
  if (!receipt || !receipt.meta || !receipt.transaction) {
    return unresolved(policy.signature,'FINALIZED_TRANSACTION_META_UNAVAILABLE',entry.slot);
  }
  if (receipt.version!==0 || receipt.slot!==entry.slot ||
      receipt.transaction.signatures[0]!==policy.signature ||
      receipt.transaction.message.staticAccountKeys?.[0]?.toBase58()!==taker) {
    return unresolved(policy.signature,'FINALIZED_TRANSACTION_IDENTITY_MISMATCH',entry.slot);
  }

  let original: VersionedTransaction;
  try {
    original=VersionedTransaction.deserialize(Buffer.from(order.transactionBase64,'base64'));
    if (original.version!==0) throw Error();
  } catch {
    throw Error('JUPITER_RECEIPT_INVALID_PREPARED_ORDER_BYTES');
  }
  // Verify exact transaction instructions, accounts, blockhash and lookup
  // tables. This prevents accepting an unrelated finalized swap involving
  // the same token, account and signature status.
  const chainMessage=Buffer.from(receipt.transaction.message.serialize());
  const orderMessage=Buffer.from(original.message.serialize());
  if (!chainMessage.equals(orderMessage)) {
    return unresolved(policy.signature,'FINALIZED_MESSAGE_DOES_NOT_MATCH_PREPARED_ORDER',entry.slot);
  }
  if (entry.err || receipt.meta.err) {
    return {
      kind:'finalized-execution-failed',reason:'CHAIN_EXECUTION_FAILED',
      signature:policy.signature,finalizedSlot:receipt.slot,
      tokenIncreaseBaseUnits:null,netSolDebitLamports:null,
      networkFeeLamports:String(receipt.meta.fee),
      safeToResubmit:false,verifiedExactPreparedMessage:true,
    };
  }

  const meta=receipt.meta;
  if (!Array.isArray(meta.preBalances) || !Array.isArray(meta.postBalances) ||
      !Number.isSafeInteger(meta.preBalances[0]) ||
      !Number.isSafeInteger(meta.postBalances[0]) ||
      meta.preBalances[0] < 0 || meta.postBalances[0] < 0 ||
      !Number.isSafeInteger(meta.fee) || meta.fee < 0 ||
      !Array.isArray(meta.preTokenBalances) || !Array.isArray(meta.postTokenBalances)) {
    return unresolved(policy.signature,'FINALIZED_BALANCE_METADATA_MISSING',receipt.slot);
  }

  let before: {total:bigint;hasOwner:boolean};
  let after: {total:bigint;hasOwner:boolean};
  try {
    before=sumOwnedOutput(meta.preTokenBalances as TokenEntry[],taker,outputMint);
    after=sumOwnedOutput(meta.postTokenBalances as TokenEntry[],taker,outputMint);
  } catch {
    return unresolved(policy.signature,'FINALIZED_TOKEN_METADATA_UNVERIFIABLE',receipt.slot);
  }
  if (!before.hasOwner && !after.hasOwner) {
    return unresolved(policy.signature,'OUTPUT_TOKEN_OWNER_NOT_PROVEN',receipt.slot);
  }

  const tokenDelta=after.total-before.total;
  const nativeDebit=BigInt(meta.preBalances[0])-BigInt(meta.postBalances[0]);
  const verified={
    signature:policy.signature,finalizedSlot:receipt.slot,
    tokenIncreaseBaseUnits:tokenDelta.toString(),
    netSolDebitLamports:nativeDebit.toString(),
    networkFeeLamports:String(meta.fee),
    safeToResubmit:false as const,verifiedExactPreparedMessage:true,
  };
  if (tokenDelta < minOutput) {
    return {kind:'finalized-policy-violation',reason:'MIN_OUTPUT_NOT_MET',...verified};
  }
  if (nativeDebit < 0n || nativeDebit > maximumDebit) {
    return {kind:'finalized-policy-violation',reason:'NET_SOL_DEBIT_OUTSIDE_CAP',...verified};
  }
  return {kind:'finalized-verified',reason:'EXACT_MESSAGE_AND_BALANCES_RECONCILED',...verified};
}
