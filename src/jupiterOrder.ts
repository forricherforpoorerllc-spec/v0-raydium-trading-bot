/**
 * Jupiter Swap V2 /order — isolated single-wallet transaction preparation.
 *
 * Importable alongside the existing direct Raydium/Pump adapters.
 * Does NOT sign, broadcast, call /execute, load a private key, or connect
 * to the multiwallet volume and holder-count strategies.
 *
 * Obtaining a transaction is not proof that its instructions are safe:
 * a separate signer-side policy review and a fresh simulation are mandatory
 * before anybody authorizes a real trade.
 */
import {waitForJupiterGeneralApiBudget} from './jupiterApiRateGate';
import { PublicKey, VersionedTransaction } from '@solana/web3.js';

const ENDPOINT = 'https://api.jup.ag/swap/v2/order';
const MAX_U64 = (1n << 64n) - 1n;
const MAX_SOLANA_TX_BYTES = 1232;

export interface JupiterSpotOrderRequest {
  inputMint: string;
  outputMint: string;
  inputAmountBaseUnits: string;
  maxInputAmountBaseUnits: string;
  taker: string; // Public key only. No secret key accepted by this API.
  /** Undefined delegates to Jupiter's native real-time slippage estimator. */
  slippageBps?: number;
  maxFeeBps: number;
  timeoutMs?: number;
  /** Compatibility fallback only: exclude unsupported RFQ co-signers. */
  excludeRouters?: 'jupiterz' | 'jupiterz,dflow,okx';
  /** Hard Jupiter managed-landing fee maximum; server limits this to 50k lamports. */
  priorityFeeLamports?: number;
  broadcastFeeType?: 'maxCap';
}

export interface JupiterPreparedSpotOrder {
  source: 'jupiter-v2-unexecuted-order';
  inputMint: string;
  outputMint: string;
  taker: string;
  inputAmountBaseUnits: string;
  expectedOutputAmountBaseUnits: string;
  quotedFeeBps: number;
  router: string;
  requestId: string;
  transactionBase64: string;
  transactionBytes: number;
  messageVersion: string;
  feePayer: string;
  requiredSigners: string[];
  lastValidBlockHeight: number | null;
  expiresAt: number | null;
  fetchedAt: string;
  readyForAutomaticExecution: false;
  signed: false;
  broadcast: false;
}

function canonical(address: string, label: string): string {
  try {
    const value = new PublicKey(address).toBase58();
    if (value !== address) throw Error();
    return value;
  } catch {
    throw Error('JUPITER_ORDER_INVALID_' + label);
  }
}
function amount(v: unknown, label: string): bigint {
  if (typeof v !== 'string' || !/^[1-9][0-9]*$/.test(v)) {
    throw Error('JUPITER_ORDER_INVALID_' + label);
  }
  const n = BigInt(v);
  if (n > MAX_U64) throw Error('JUPITER_ORDER_INVALID_' + label);
  return n;
}
function integer(v: unknown, label: string, min: number, max: number): number {
  if (!Number.isSafeInteger(v) || (v as number) < min || (v as number) > max) {
    throw Error('JUPITER_ORDER_INVALID_' + label);
  }
  return v as number;
}

export async function prepareStandaloneJupiterOrder(
  request: JupiterSpotOrderRequest,
  options: { fetchImpl?: typeof fetch; apiKey?: string; now?: () => Date } = {},
): Promise<JupiterPreparedSpotOrder> {
  const inputMint = canonical(request.inputMint, 'INPUT_MINT');
  const outputMint = canonical(request.outputMint, 'OUTPUT_MINT');
  const taker = canonical(request.taker, 'TAKER');
  if (inputMint === outputMint) throw Error('JUPITER_ORDER_IDENTICAL_MINTS');
  const input = amount(request.inputAmountBaseUnits, 'INPUT_AMOUNT');
  const limit = amount(request.maxInputAmountBaseUnits, 'MAX_AMOUNT');
  if (input > limit) throw Error('JUPITER_ORDER_AMOUNT_EXCEEDS_CAP');
  const slippageBps = request.slippageBps===undefined?undefined:
    integer(request.slippageBps, 'SLIPPAGE_BPS', 1, 1000);
  const maxFeeBps = integer(request.maxFeeBps, 'MAX_FEE_BPS', 0, 1000);
  const timeout = integer(request.timeoutMs ?? 12000, 'TIMEOUT_MS', 1000, 30000);
  const apiKey = options.apiKey ?? process.env.JUPITER_API_KEY ?? '';
  if (request.excludeRouters !== undefined && request.excludeRouters !== 'jupiterz' &&
      request.excludeRouters !== 'jupiterz,dflow,okx') {
    throw Error('JUPITER_ORDER_UNSUPPORTED_ROUTER_EXCLUSION');
  }
  const query = new URLSearchParams({
    inputMint, outputMint, amount: input.toString(), taker,
    // Node web3.js v1 in this bot only supports Solana transaction v0.
    // Explicitly pin the API output, even when Jupiter changes defaults.
    maxSupportedTransactionVersion: '0',
  });
  if (slippageBps!==undefined) query.set('slippageBps',String(slippageBps));
  if (request.excludeRouters) query.set('excludeRouters',request.excludeRouters);
  // Jupiter V2 supports an upstream priority-fee cap. Keep our independent
  // instruction-level total-lamport audit as a second, mandatory check.
  if(request.priorityFeeLamports!==undefined){
    const feeCap=integer(request.priorityFeeLamports,'PRIORITY_FEE_LAMPORTS',0,50000);
    if(request.broadcastFeeType!=='maxCap')
      throw Error('JUPITER_ORDER_UNSAFE_BROADCAST_FEE_TYPE');
    query.set('priorityFeeLamports',String(feeCap));
    query.set('broadcastFeeType','maxCap');
  }else if(request.broadcastFeeType!==undefined){
    throw Error('JUPITER_ORDER_UNSAFE_BROADCAST_FEE_TYPE');
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  // Share Jupiter's free-tier 1 RPS budget across both the quote and order APIs.
  // Injected/mock fetches bypass the gate; /execute uses its separate bucket.
  if (!options.fetchImpl) await waitForJupiterGeneralApiBudget(Boolean(apiKey));
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  let response: Response;
  try {
    response = await fetchImpl(ENDPOINT + '?' + query.toString(), {
      method:'GET', signal:abort.signal,
      headers: { Accept:'application/json', ...(apiKey ? { 'x-api-key':apiKey } : {}) },
    });
  } catch (e: any) {
    if (abort.signal.aborted) throw Error('JUPITER_ORDER_TIMEOUT');
    // Deliberately never print provider errors; they may include key-bearing URLs.
    throw Error('JUPITER_ORDER_NETWORK_ERROR');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw Error('JUPITER_ORDER_HTTP_' + response.status);
  let body: any;
  try {
    body = await response.json();
  } catch {
    throw Error('JUPITER_ORDER_INVALID_JSON');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Error('JUPITER_ORDER_INVALID_RESPONSE');
  }
  if (typeof body.transaction !== 'string' || !body.transaction.trim()) {
    // Includes quote-only, no builder support, or returned API errorCode.
    const route = typeof body.router === 'string' && /^(metis|jupiterz|dflow|okx)$/.test(body.router)
      ? body.router : 'unknown-router';
    const code = Number.isSafeInteger(body.errorCode) && body.errorCode >= 0 && body.errorCode <= 999
      ? String(body.errorCode) : 'unknown-code';
    throw Error('JUPITER_ORDER_TRANSACTION_UNAVAILABLE_' + route + '_' + code);
  }
  if (body.transaction.length > 10000 ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(body.transaction)) {
    throw Error('JUPITER_ORDER_INVALID_TRANSACTION_ENCODING');
  }
  if (typeof body.requestId !== 'string' || !/^[\w.-]{1,256}$/.test(body.requestId)) {
    throw Error('JUPITER_ORDER_INVALID_REQUEST_ID');
  }
  const reportedInput = amount(body.inAmount, 'RESPONSE_INPUT');
  const reportedOutput = amount(body.outAmount, 'RESPONSE_OUTPUT');
  if (reportedInput !== input) throw Error('JUPITER_ORDER_INPUT_MISMATCH');
  const feeBps = integer(body.feeBps ?? 0, 'FEE_BPS', 0, 10000);
  if (feeBps > maxFeeBps) throw Error('JUPITER_ORDER_FEE_EXCEEDS_CAP');
  const router = String(body.router ?? '');
  if (!/^[a-z0-9_-]{1,48}$/i.test(router)) throw Error('JUPITER_ORDER_INVALID_ROUTER');
  let serialized: Buffer;
  let tx: VersionedTransaction;
  try {
    serialized = Buffer.from(body.transaction,'base64');
    if (serialized.length < 80 || serialized.length > MAX_SOLANA_TX_BYTES) throw Error();
    tx = VersionedTransaction.deserialize(serialized);
    if (tx.version !== 0) throw Error();
  } catch {
    throw Error('JUPITER_ORDER_INVALID_V0_TRANSACTION');
  }
  if (body.transactionVersion !== undefined && body.transactionVersion !== null &&
      body.transactionVersion !== 0 && body.transactionVersion !== '0') {
    throw Error('JUPITER_ORDER_RESPONSE_VERSION_MISMATCH');
  }
  const { staticAccountKeys, header } = tx.message;
  const signerCount = header.numRequiredSignatures;
  if (!Number.isInteger(signerCount) || signerCount < 1 ||
      signerCount > staticAccountKeys.length || signerCount !== tx.signatures.length) {
    throw Error('JUPITER_ORDER_BAD_SIGNER_HEADER');
  }
  const requiredSigners = staticAccountKeys.slice(0, signerCount).map(k=>k.toBase58());
  if (!requiredSigners.includes(taker)) throw Error('JUPITER_ORDER_TAKER_NOT_REQUIRED_SIGNER');
  // Deliberately reject sponsored / RFQ alternate fee payer.
  const feePayer = staticAccountKeys[0].toBase58();
  if (feePayer !== taker) throw Error('JUPITER_ORDER_EXTERNAL_FEE_PAYER_UNSUPPORTED');
  // This standalone path intentionally supports exactly one wallet signer.
  // JupiterZ RFQ co-signatures require an audited partial-signing protocol.
  if (signerCount !== 1) throw Error('JUPITER_ORDER_MULTISIGNER_UNSUPPORTED');
  // Jupiter may serialize the Solana block height as a decimal JSON string.
  // Parse without losing integer precision or accepting coercive numeric values.
  const rawHeight = body.lastValidBlockHeight;
  const parsedHeight = (typeof rawHeight === 'string' && /^[1-9][0-9]*$/.test(rawHeight))
    ? Number(rawHeight) : rawHeight;
  const lastValidBlockHeight = rawHeight == null ? null :
    integer(parsedHeight,'LAST_VALID_HEIGHT',1,Number.MAX_SAFE_INTEGER);
  const expiresAt = body.expireAt == null ? null :
    integer(body.expireAt,'EXPIRE_AT',1,Number.MAX_SAFE_INTEGER);
  return Object.freeze({
    source:'jupiter-v2-unexecuted-order' as const, inputMint, outputMint, taker,
    inputAmountBaseUnits:reportedInput.toString(),
    expectedOutputAmountBaseUnits:reportedOutput.toString(),
    quotedFeeBps:feeBps, router, requestId:body.requestId,
    transactionBase64:body.transaction, transactionBytes:serialized.length,
    messageVersion:'v0',feePayer,requiredSigners,
    lastValidBlockHeight,expiresAt,
    fetchedAt:(options.now??(()=>new Date()))().toISOString(),
    readyForAutomaticExecution:false as const,signed:false as const,broadcast:false as const,
  });
}

/**
 * Try all Jupiter routers first. If the chosen route requires a co-signer or
 * external fee payer that this single-wallet path cannot safely handle,
 * re-quote once with JupiterZ excluded. No signing or submission occurs here.
 * Other incompatible routes fail closed; we do not silently change slippage.
 */
export async function prepareCompatibleStandaloneJupiterOrder(
  request: JupiterSpotOrderRequest,
  options: { fetchImpl?: typeof fetch; apiKey?: string; now?: () => Date } = {},
): Promise<JupiterPreparedSpotOrder> {
  try {
    return await prepareStandaloneJupiterOrder(request, options);
  } catch (error: unknown) {
    const code = error instanceof Error ? error.message : '';
    if (!request.excludeRouters && (
      code === 'JUPITER_ORDER_EXTERNAL_FEE_PAYER_UNSUPPORTED' ||
      code === 'JUPITER_ORDER_MULTISIGNER_UNSUPPORTED')) {
      return prepareStandaloneJupiterOrder({...request,excludeRouters:'jupiterz'},options);
    }
    throw error;
  }
}
