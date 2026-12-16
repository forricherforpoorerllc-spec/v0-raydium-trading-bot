/**
 * Jupiter Swap V2 /execute result classifier — read-only.
 *
 * IMPORTANT: a provider's Success status is NOT a finalized chain receipt,
 * and a Failed/timeout/HTTP error is NOT proof that nothing was submitted.
 * Never automatically resubmit a signed Jupiter transaction or create a new
 * order based on any of these states. Reconcile the ORIGINAL signature via
 * reconcileFinalizedStandaloneJupiterOrder instead.
 *
 * This module does not call /execute, sign, send, retry or touch wallets.
 */
import bs58 from 'bs58';
import type { JupiterValidatedSignedOrder } from './jupiterSignedOrder';

export interface JupiterExecuteResponseSnapshot {
  httpStatus: number | null;
  // Opaque untrusted JSON from Jupiter; never log it.
  body: unknown;
}

export interface JupiterExecuteOutcome {
  kind:
    | 'provider-reported-success-unfinalized'
    | 'provider-reported-failure-unfinalized'
    | 'provider-reported-output-shortfall'
    | 'pending-or-unknown';
  reason: string;
  signature: string;
  requestId: string;
  providerCode: number | null;
  providerInputAmountBaseUnits: string | null;
  providerOutputAmountBaseUnits: string | null;
  requiresChainReconciliation: true;
  safeToResubmit: false;
  finalized: false;
}

const MAX_U64 = (1n << 64n) - 1n;
function parsedUnits(v: unknown): bigint | null {
  if (typeof v !== 'string' || !/^(0|[1-9][0-9]*)$/.test(v)) return null;
  const n = BigInt(v);
  return n <= MAX_U64 ? n : null;
}
function validSignature(input: unknown): string | null {
  if (typeof input !== 'string' || input.length < 80 || input.length > 100) return null;
  try {
    const decoded = bs58.decode(input);
    return decoded.length === 64 && bs58.encode(decoded) === input ? input : null;
  } catch {
    return null;
  }
}
export function classifyStandaloneJupiterExecuteResponse(
  validated: JupiterValidatedSignedOrder,
  response: JupiterExecuteResponseSnapshot,
  minActualOutputBaseUnits: string,
): JupiterExecuteOutcome {
  if (!validated || validated.source !== 'jupiter-v2-wallet-signature-validated' ||
      validated.signerVerified !== true ||
      validated.exactPreparedMessageVerified !== true ||
      validated.instructionPolicyReviewed !== false ||
      validated.submissionAuthorized !== false ||
      validated.broadcast !== false) {
    throw Error('JUPITER_EXEC_OUTCOME_UNTRUSTED_SIGNED_ORDER');
  }
  if (!validSignature(validated.signature)) {
    throw Error('JUPITER_EXEC_OUTCOME_INVALID_ORDER_SIGNATURE');
  }
  const minOutput = parsedUnits(minActualOutputBaseUnits);
  if (minOutput === null || minOutput <= 0n) {
    throw Error('JUPITER_EXEC_OUTCOME_INVALID_MIN_OUTPUT');
  }
  const base = {
    signature: validated.signature, requestId: validated.requestId,
    requiresChainReconciliation: true as const,
    safeToResubmit: false as const, finalized: false as const,
  };
  const unresolved = (reason: string, code: number | null = null): JupiterExecuteOutcome => ({
    ...base, kind:'pending-or-unknown', reason, providerCode:code,
    providerInputAmountBaseUnits:null, providerOutputAmountBaseUnits:null,
  });
  if (!Number.isInteger(response.httpStatus) ||
      (response.httpStatus as number) < 200 || (response.httpStatus as number) >= 300) {
    return unresolved('PROVIDER_HTTP_NOT_SUCCESS_OR_MISSING');
  }
  const body = response.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return unresolved('PROVIDER_MALFORMED_RESPONSE');
  }
  const raw = body as Record<string, unknown>;
  const code = Number.isSafeInteger(raw.code) && (raw.code as number) >= -100000 &&
    (raw.code as number) <= 100000 ? raw.code as number : null;
  const signature = validSignature(raw.signature);
  if (signature !== validated.signature) {
    // If Jupiter returns another signature, don't trust status or infer
    // finality for the original taker-signed message.
    return unresolved('PROVIDER_SIGNATURE_IDENTITY_MISMATCH', code);
  }
  if (raw.status !== 'Success' && raw.status !== 'Failed') {
    return unresolved('PROVIDER_STATUS_UNKNOWN', code);
  }
  const input = parsedUnits(raw.totalInputAmount);
  const output = parsedUnits(raw.totalOutputAmount);
  if (raw.status === 'Failed') {
    return {
      ...base, kind:'provider-reported-failure-unfinalized',
      reason:'PROVIDER_REPORTED_FAILED_CHECK_ON_CHAIN', providerCode:code,
      providerInputAmountBaseUnits:input?.toString() ?? null,
      providerOutputAmountBaseUnits:output?.toString() ?? null,
    };
  }
  if (input === null || output === null) {
    return unresolved('PROVIDER_SUCCESS_WITHOUT_VALID_AMOUNTS', code);
  }
  if (output < minOutput) {
    return {
      ...base, kind:'provider-reported-output-shortfall',
      reason:'PROVIDER_OUTPUT_BELOW_POLICY_MINIMUM', providerCode:code,
      providerInputAmountBaseUnits:input.toString(),
      providerOutputAmountBaseUnits:output.toString(),
    };
  }
  return {
    ...base, kind:'provider-reported-success-unfinalized',
    reason:'PROVIDER_SUCCESS_AWAITING_FINALIZED_CHAIN_RECEIPT', providerCode:code,
    providerInputAmountBaseUnits:input.toString(),
    providerOutputAmountBaseUnits:output.toString(),
  };
}
