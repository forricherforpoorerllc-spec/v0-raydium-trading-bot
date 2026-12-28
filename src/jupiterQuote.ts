/**
 * Read-only Jupiter Swap V2 route discovery.
 *
 * Intentionally not wired into multi-wallet trading strategies or execution.
 * This module obtains and validates a quote; it cannot sign, construct, or
 * broadcast transactions, and never accepts a wallet private key.
 *
 * Official API: GET https://api.jup.ag/swap/v2/order without a taker.
 */
import {waitForJupiterGeneralApiBudget} from './jupiterApiRateGate';
import { PublicKey } from '@solana/web3.js';

export const JUPITER_SOL_MINT = 'So11111111111111111111111111111111111111112';
const QUOTE_ENDPOINT = 'https://api.jup.ag/swap/v2/order';
const MAX_U64 = (1n << 64n) - 1n;

export interface JupiterQuoteRequest {
  inputMint: string;
  outputMint: string;
  amountBaseUnits: string;
  timeoutMs?: number;
}

export interface JupiterRouteQuote {
  source: 'jupiter-v2-quote-only';
  inputMint: string;
  outputMint: string;
  inputAmount: string;
  outputAmount: string;
  router: string;
  feeBps: number | null;
  priceImpactPct: string | null;
  venues: string[];
  fetchedAt: string;
  canExecute: false;
  transaction: null;
}

function validateMint(address: string, name: string): string {
  try {
    const normalized = new PublicKey(address).toBase58();
    if (normalized !== address) throw Error('NON_CANONICAL_MINT');
    return normalized;
  } catch {
    throw new Error('JUPITER_INVALID_' + name);
  }
}

function parseAmount(value: unknown, label: string): bigint {
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value)) {
    throw new Error('JUPITER_INVALID_' + label);
  }
  const amount = BigInt(value);
  if (amount <= 0n || amount > MAX_U64) {
    throw new Error('JUPITER_INVALID_' + label);
  }
  return amount;
}

export async function getJupiterRouteQuote(
  request: JupiterQuoteRequest,
  options: { fetchImpl?: typeof fetch; apiKey?: string; now?: () => Date } = {},
): Promise<JupiterRouteQuote> {
  const inputMint = validateMint(request.inputMint, 'INPUT_MINT');
  const outputMint = validateMint(request.outputMint, 'OUTPUT_MINT');
  if (inputMint === outputMint) throw Error('JUPITER_IDENTICAL_MINTS');
  const amount = parseAmount(request.amountBaseUnits, 'INPUT_AMOUNT');
  const timeoutMs = request.timeoutMs ?? 12_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30_000) {
    throw Error('JUPITER_INVALID_TIMEOUT');
  }
  const apiKey = options.apiKey ?? process.env.JUPITER_API_KEY ?? '';
  const fetchImpl = options.fetchImpl ?? fetch;
  // Share Jupiter's free-tier 1 RPS budget across both the quote and order APIs.
  // Injected/mock fetches bypass the gate; /execute uses its separate bucket.
  if (!options.fetchImpl) await waitForJupiterGeneralApiBudget(Boolean(apiKey));
  const params = new URLSearchParams({
    inputMint,
    outputMint,
    amount: amount.toString(),
  });
  // NO taker, payer, user wallet, signing, transaction execution, or modifying
  // route settings. Jupiter's quote-only API must return transaction: null.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetchImpl(QUOTE_ENDPOINT + '?' + params.toString(), {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
      },
    });
  } catch (error: any) {
    if (controller.signal.aborted) throw Error('JUPITER_QUOTE_TIMEOUT');
    // No URL in errors: a configured API key must never reach logs.
    throw Error('JUPITER_QUOTE_NETWORK_FAILURE: ' + String(error?.name ?? 'unknown'));
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    throw new Error('JUPITER_QUOTE_HTTP_' + response.status);
  }
  let body: any;
  try {
    body = await response.json();
  } catch {
    throw Error('JUPITER_QUOTE_MALFORMED_JSON');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Error('JUPITER_QUOTE_INVALID_BODY');
  }
  if (body.transaction !== null) {
    throw Error('JUPITER_UNEXPECTED_TRANSACTION_QUOTE_ONLY');
  }
  const receivedIn = parseAmount(body.inAmount, 'RESPONSE_INPUT');
  const receivedOut = parseAmount(body.outAmount, 'RESPONSE_OUTPUT');
  if (receivedIn !== amount) throw Error('JUPITER_INPUT_AMOUNT_MISMATCH');
  if (typeof body.router !== 'string' || !/^[a-z0-9_-]{1,48}$/i.test(body.router)) {
    throw Error('JUPITER_INVALID_ROUTER');
  }
  const feeBps = body.feeBps === null || body.feeBps === undefined
    ? null : body.feeBps;
  if (feeBps !== null && (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10_000)) {
    throw Error('JUPITER_INVALID_FEE');
  }
  const priceImpactPct = body.priceImpactPct === undefined || body.priceImpactPct === null
    ? null : String(body.priceImpactPct);
  if (priceImpactPct !== null &&
      (!/^-?\d+(?:\.\d+)?$/.test(priceImpactPct) ||
       !Number.isFinite(Number(priceImpactPct)))) {
    throw Error('JUPITER_INVALID_PRICE_IMPACT');
  }
  const venues: string[] = [];
  if (Array.isArray(body.routePlan)) {
    for (const step of body.routePlan) {
      const label = step?.swapInfo?.label ?? step?.label;
      if (typeof label === 'string' && label.trim() && label.length <= 100 &&
          !venues.includes(label)) venues.push(label);
    }
  }
  return Object.freeze({
    source: 'jupiter-v2-quote-only' as const,
    inputMint,
    outputMint,
    inputAmount: receivedIn.toString(),
    outputAmount: receivedOut.toString(),
    router: body.router,
    feeBps,
    priceImpactPct,
    venues,
    fetchedAt: (options.now ?? (() => new Date()))().toISOString(),
    canExecute: false as const,
    transaction: null,
  });
}
