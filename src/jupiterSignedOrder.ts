/**
 * Validate a wallet-signed, standalone Jupiter v0 order without submitting it.
 *
 * Signing must occur in a user-authorized wallet, never in this dashboard's
 * anonymous-cookie API. This module binds the signed transaction to the exact
 * prepared /order MESSAGE, verifies the Solana Ed25519 taker signature,
 * checks limits and expiry, and rejects any unsupported co-signers.
 *
 * IMPORTANT: a valid signature is NOT an instruction safety review and does
 * not authorize execution. A separate program/account allowlist review,
 * live simulation, durable submission journal and finalized receipt remain
 * mandatory before wiring a real /execute route.
 */
import { createPublicKey, verify } from 'crypto';
import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import bs58 from 'bs58';
import type { JupiterPreparedSpotOrder } from './jupiterOrder';

const MAX_U64 = (1n << 64n) - 1n;
const MAX_TRANSACTION_BYTES = 1232;
// ASN.1 SubjectPublicKeyInfo prefix for 32-byte Ed25519 public keys.
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export interface JupiterSignedOrderLimits {
  maxInputAmountBaseUnits: string;
  minOutputAmountBaseUnits: string;
  maxFeeBps: number;
  currentBlockHeight: number;
  now?: () => Date;
  maxOrderAgeMs?: number;
}

export interface JupiterValidatedSignedOrder {
  source: 'jupiter-v2-wallet-signature-validated';
  requestId: string;
  taker: string;
  signature: string;
  signedTransactionBase64: string;
  inputAmountBaseUnits: string;
  expectedOutputAmountBaseUnits: string;
  // All trading authorization and submission must stay outside this module.
  signerVerified: true;
  exactPreparedMessageVerified: true;
  instructionPolicyReviewed: false;
  submissionAuthorized: false;
  broadcast: false;
}

function units(value: unknown, label: string): bigint {
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value)) {
    throw Error('JUPITER_SIGNED_INVALID_' + label);
  }
  const n = BigInt(value);
  if (n > MAX_U64) throw Error('JUPITER_SIGNED_INVALID_' + label);
  return n;
}

function strictBase64(value: unknown): Buffer {
  if (typeof value !== 'string' || value.length > 1648 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw Error('JUPITER_SIGNED_INVALID_ENCODING');
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length < 80 || bytes.length > MAX_TRANSACTION_BYTES ||
      bytes.toString('base64') !== value) throw Error('JUPITER_SIGNED_INVALID_ENCODING');
  return bytes;
}

export function validateWalletSignedStandaloneJupiterOrder(
  order: JupiterPreparedSpotOrder,
  signedTransactionBase64: string,
  limits: JupiterSignedOrderLimits,
): JupiterValidatedSignedOrder {
  if (!order || order.source !== 'jupiter-v2-unexecuted-order' ||
      order.readyForAutomaticExecution !== false ||
      order.signed !== false || order.broadcast !== false ||
      order.messageVersion !== 'v0') throw Error('JUPITER_SIGNED_INVALID_ORDER_STATE');
  const taker = new PublicKey(order.taker).toBase58();
  if (order.feePayer !== taker || order.requiredSigners.length !== 1 ||
      order.requiredSigners[0] !== taker) {
    // JupiterZ market-maker signatures and sponsored fee payers need a
    // distinct, explicitly audited multi-signer path.
    throw Error('JUPITER_SIGNED_UNSUPPORTED_SIGNERS');
  }
  const amount = units(order.inputAmountBaseUnits, 'ORDER_AMOUNT');
  const maxAmount = units(limits.maxInputAmountBaseUnits, 'INPUT_CAP');
  const output = units(order.expectedOutputAmountBaseUnits, 'EXPECTED_OUTPUT');
  const minOutput = units(limits.minOutputAmountBaseUnits, 'MIN_OUTPUT');
  if (amount > maxAmount) throw Error('JUPITER_SIGNED_INPUT_CAP_EXCEEDED');
  if (output < minOutput) throw Error('JUPITER_SIGNED_OUTPUT_BELOW_MINIMUM');
  if (!Number.isSafeInteger(limits.maxFeeBps) || limits.maxFeeBps < 0 ||
      limits.maxFeeBps > 1000 ||
      !Number.isSafeInteger(order.quotedFeeBps) || order.quotedFeeBps < 0 ||
      order.quotedFeeBps > limits.maxFeeBps) {
    throw Error('JUPITER_SIGNED_FEE_CAP_EXCEEDED');
  }
  if (!Number.isSafeInteger(limits.currentBlockHeight) || limits.currentBlockHeight < 1 ||
      !Number.isSafeInteger(order.lastValidBlockHeight) ||
      (order.lastValidBlockHeight as number) < limits.currentBlockHeight) {
    throw Error('JUPITER_SIGNED_EXPIRED_OR_UNKNOWN_BLOCKHEIGHT');
  }
  const nowMs = (limits.now ?? (() => new Date()))().getTime();
  const createdMs = Date.parse(order.fetchedAt);
  const maxAge = limits.maxOrderAgeMs ?? 30000;
  if (!Number.isFinite(nowMs) || !Number.isFinite(createdMs) ||
      !Number.isSafeInteger(maxAge) || maxAge < 1000 || maxAge > 120000 ||
      createdMs > nowMs + 5000 || nowMs - createdMs > maxAge) {
    throw Error('JUPITER_SIGNED_STALE_ORDER');
  }
  if (order.expiresAt !== null) {
    if (!Number.isSafeInteger(order.expiresAt) || order.expiresAt <= 0) {
      throw Error('JUPITER_SIGNED_INVALID_EXPIRE_AT');
    }
    const expiryMs = order.expiresAt < 100000000000 ? order.expiresAt * 1000 : order.expiresAt;
    if (nowMs >= expiryMs) throw Error('JUPITER_SIGNED_EXPIRED_ORDER');
  }

  let prepared: VersionedTransaction, signed: VersionedTransaction;
  const preparedBytes = strictBase64(order.transactionBase64);
  const signedBytes = strictBase64(signedTransactionBase64);
  if (preparedBytes.length !== order.transactionBytes) {
    throw Error('JUPITER_SIGNED_PREPARED_SIZE_MISMATCH');
  }
  try {
    prepared = VersionedTransaction.deserialize(preparedBytes);
    signed = VersionedTransaction.deserialize(signedBytes);
  } catch {
    throw Error('JUPITER_SIGNED_MALFORMED_TRANSACTION');
  }
  if (prepared.version !== 0 || signed.version !== 0 ||
      prepared.message.header.numRequiredSignatures !== 1 ||
      signed.message.header.numRequiredSignatures !== 1 ||
      prepared.signatures.length !== 1 || signed.signatures.length !== 1 ||
      prepared.message.staticAccountKeys[0]?.toBase58() !== taker ||
      signed.message.staticAccountKeys[0]?.toBase58() !== taker) {
    throw Error('JUPITER_SIGNED_UNEXPECTED_FEE_PAYER_OR_SIGNERS');
  }
  const preparedMessage = Buffer.from(prepared.message.serialize());
  const signedMessage = Buffer.from(signed.message.serialize());
  if (!preparedMessage.equals(signedMessage)) {
    throw Error('JUPITER_SIGNED_MESSAGE_CHANGED');
  }
  const sig = Buffer.from(signed.signatures[0]);
  if (sig.length !== 64 || sig.every(byte => byte === 0)) {
    throw Error('JUPITER_SIGNED_MISSING_SIGNATURE');
  }
  const publicKey = createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, new PublicKey(taker).toBuffer()]),
    format: 'der', type: 'spki',
  });
  if (!verify(null, signedMessage, publicKey, sig)) {
    throw Error('JUPITER_SIGNED_INVALID_SIGNATURE');
  }
  return Object.freeze({
    source: 'jupiter-v2-wallet-signature-validated' as const,
    requestId: order.requestId,
    taker, signature: bs58.encode(sig), signedTransactionBase64,
    inputAmountBaseUnits: amount.toString(),
    expectedOutputAmountBaseUnits: output.toString(),
    signerVerified: true as const, exactPreparedMessageVerified: true as const,
    instructionPolicyReviewed: false as const,
    submissionAuthorized: false as const, broadcast: false as const,
  });
}
