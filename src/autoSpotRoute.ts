/**
 * Deterministic automatic route selection for a single, owner-authorized spot
 * swap. PURE decision engine: no credentials, polling, signing or broadcasting.
 *
 * Intentionally separate from the legacy maker/volume/holder strategies.
 * The caller must obtain executable, independently validated quotes for
 * exactly the SAME mint pair and input amount. Discovery-only candidates
 * cannot be treated as priced routes.
 */
export type AutoSpotVenue = 'raydium-direct' | 'jupiter';
export type AutoSpotQuote = {
  venue: AutoSpotVenue;
  inputMint: string;
  outputMint: string;
  inputAmountBaseUnits: string;
  expectedOutputBaseUnits: string;
  estimatedNativeFeeLamports: string;
  observedAtMs: number;
};
export type AutoSpotDecision = {
  chosen: AutoSpotVenue;
  compared: boolean;
  reason: 'net-value' | 'direct-within-tolerance' | 'only-valid-route';
  directScore: string | null;
  jupiterScore: string | null;
};
const SOL = 'So11111111111111111111111111111111111111112';
const U64 = (1n << 64n) - 1n;
function quantity(raw: string, label: string, canZero = false): bigint {
  if(typeof raw !== 'string' ||
      !(canZero ? /^(0|[1-9][0-9]*)$/ : /^[1-9][0-9]*$/).test(raw))
    throw Error('AUTO_SPOT_INVALID_' + label);
  const n = BigInt(raw);
  if(n > U64) throw Error('AUTO_SPOT_INVALID_' + label);
  return n;
}
export function chooseAuthorizedSpotRoute(
  request: {inputMint: string; outputMint: string; inputAmountBaseUnits: string},
  quotes: readonly AutoSpotQuote[],
  options: {nowMs?: number; maxAgeMs?: number; directToleranceBps?: number} = {},
): AutoSpotDecision {
  if(!request || typeof request.inputMint !== 'string' ||
     typeof request.outputMint !== 'string' || request.inputMint === request.outputMint ||
     (request.inputMint !== SOL && request.outputMint !== SOL))
    throw Error('AUTO_SPOT_UNSUPPORTED_PAIR');
  const input = quantity(request.inputAmountBaseUnits, 'INPUT');
  const nowMs = options.nowMs ?? Date.now();
  const maxAge = options.maxAgeMs ?? 8000;
  const tolerance = options.directToleranceBps ?? 10; // 0.10%, NOT a hard venue preference
  if(!Number.isSafeInteger(nowMs) || !Number.isSafeInteger(maxAge) ||
     maxAge < 1 || maxAge > 30000 || !Number.isSafeInteger(tolerance) ||
     tolerance < 0 || tolerance > 100) throw Error('AUTO_SPOT_INVALID_POLICY');
  const eligible = new Map<AutoSpotVenue, bigint>();
  for(const quote of quotes) {
    if(!quote || (quote.venue !== 'raydium-direct' && quote.venue !== 'jupiter') ||
       quote.inputMint !== request.inputMint ||
       quote.outputMint !== request.outputMint ||
       quote.inputAmountBaseUnits !== request.inputAmountBaseUnits ||
       !Number.isSafeInteger(quote.observedAtMs) ||
       quote.observedAtMs > nowMs + 500 ||
       nowMs - quote.observedAtMs > maxAge ||
       eligible.has(quote.venue)) throw Error('AUTO_SPOT_INVALID_OR_STALE_QUOTE');
    const output = quantity(quote.expectedOutputBaseUnits, 'OUTPUT');
    const nativeFee = quantity(quote.estimatedNativeFeeLamports, 'NATIVE_FEE', true);
    if(nativeFee > 200000n) throw Error('AUTO_SPOT_UNBOUNDED_NATIVE_FEE');
    // Exact bigint comparison: input SOL scores output per total SOL cost.
    // Output SOL scores actual expected SOL less network costs.
    const score = request.inputMint === SOL ?
      (output * input) / (input + nativeFee) : output > nativeFee ?
      output - nativeFee : 0n;
    if(score <= 0n) throw Error('AUTO_SPOT_NONPOSITIVE_NET_OUTPUT');
    eligible.set(quote.venue, score);
  }
  const direct = eligible.get('raydium-direct');
  const jupiter = eligible.get('jupiter');
  if(direct === undefined && jupiter === undefined) throw Error('AUTO_SPOT_NO_EXECUTABLE_QUOTE');
  if(direct === undefined || jupiter === undefined) {
    return {chosen:direct === undefined ? 'jupiter' : 'raydium-direct',compared:false,
      reason:'only-valid-route',directScore:direct?.toString()??null,jupiterScore:jupiter?.toString()??null};
  }
  // Favor proven direct execution only if it is within 0.10% of Jupiter's
  // estimated net value. Do not automatically route all Raydium pairs direct.
  const directWins = direct * 10000n >= jupiter * BigInt(10000 - tolerance);
  return {
    chosen:directWins?'raydium-direct':'jupiter',compared:true,
    reason:directWins && direct < jupiter?'direct-within-tolerance':'net-value',
    directScore:direct.toString(),jupiterScore:jupiter.toString(),
  };
}
