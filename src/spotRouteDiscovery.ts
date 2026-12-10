/**
 * Solana standalone spot route discovery across existing direct DEX adapters
 * and Jupiter. This module does not select an executable transaction, sign,
 * broadcast, or integrate with volume/holder/automated multiwallet strategies.
 *
 * A direct pool candidate is not a priced executable quote. Never compare
 * a direct candidate with Jupiter's priced quote as though they are equivalent.
 */
import { PublicKey } from '@solana/web3.js';
import { getPoolInfoForToken, PoolState } from './pool-keys';
import { getJupiterRouteQuote, JupiterRouteQuote, JUPITER_SOL_MINT } from './jupiterQuote';

export interface SpotRouteDiscoveryRequest {
  inputMint: string;
  outputMint: string;
  amountBaseUnits: string;
}

export interface SpotDirectCandidate {
  provider: 'direct';
  venue: 'Raydium' | 'Pump.fun/PumpSwap';
  poolType: PoolState['poolType'];
  poolId: string;
  pumpStage: PoolState['pumpStage'] | null;
  status: 'pool-discovered-quote-required';
}

export interface SpotJupiterCandidate {
  provider: 'jupiter';
  status: 'priced-quote-execution-not-enabled';
  quote: JupiterRouteQuote;
}

export interface SpotRouteDiscoveryResult {
  inputMint: string;
  outputMint: string;
  amountBaseUnits: string;
  directCandidate: SpotDirectCandidate | null;
  jupiterCandidate: SpotJupiterCandidate | null;
  errors: Array<'DIRECT_DISCOVERY_UNAVAILABLE' | 'JUPITER_QUOTE_UNAVAILABLE'>;
  selection: 'direct-only-candidate' | 'jupiter-only-quote' | 'compare-after-direct-quote' | 'no-route-available';
  executionEnabled: false;
}

type Dependencies = {
  findDirectPool?: (tokenMint: string) => Promise<PoolState | null>;
  quoteJupiter?: typeof getJupiterRouteQuote;
};

export async function discoverStandaloneSpotRoutes(
  request: SpotRouteDiscoveryRequest,
  dependencies: Dependencies = {},
): Promise<SpotRouteDiscoveryResult> {
  // The existing direct code only implements token/SOL pair discovery.
  // Do not invoke it for a reversed trade or arbitrary quote asset.
  let inputMint: string, outputMint: string;
  try {
    inputMint = new PublicKey(request.inputMint).toBase58();
    outputMint = new PublicKey(request.outputMint).toBase58();
    if (inputMint !== request.inputMint || outputMint !== request.outputMint ||
        inputMint === outputMint) throw Error('BAD_MINT');
  } catch {
    throw Error('SPOT_ROUTE_INVALID_MINT_PAIR');
  }
  if (typeof request.amountBaseUnits !== 'string' ||
      !/^[1-9][0-9]*$/.test(request.amountBaseUnits) ||
      BigInt(request.amountBaseUnits) > (1n << 64n) - 1n) {
    throw Error('SPOT_ROUTE_INVALID_INPUT_AMOUNT');
  }

  const supportsDirectSolBuy = inputMint === JUPITER_SOL_MINT;
  const [direct, jupiter] = await Promise.allSettled([
    supportsDirectSolBuy ?
      (dependencies.findDirectPool ?? getPoolInfoForToken)(outputMint) :
      Promise.resolve(null),
    (dependencies.quoteJupiter ?? getJupiterRouteQuote)({
      inputMint, outputMint, amountBaseUnits: request.amountBaseUnits,
    }),
  ]);
  const errors: SpotRouteDiscoveryResult['errors'] = [];
  let directCandidate: SpotDirectCandidate | null = null;
  let jupiterCandidate: SpotJupiterCandidate | null = null;
  if (direct.status === 'fulfilled' && direct.value) {
    const pool=direct.value;
    if (pool.poolId && ['AMM','CLMM','CPMM','PumpSwap'].includes(pool.poolType)) {
      directCandidate = {
        provider: 'direct',
        venue: pool.poolType === 'PumpSwap' ? 'Pump.fun/PumpSwap' : 'Raydium',
        poolType: pool.poolType, poolId: pool.poolId,
        pumpStage: pool.pumpStage ?? null,
        status: 'pool-discovered-quote-required',
      };
    }
  } else if (direct.status === 'rejected' && supportsDirectSolBuy) {
    errors.push('DIRECT_DISCOVERY_UNAVAILABLE');
  }
  if (jupiter.status === 'fulfilled') {
    const quote=jupiter.value;
    if (quote.inputMint !== inputMint || quote.outputMint !== outputMint ||
        quote.inputAmount !== request.amountBaseUnits ||
        !/^[1-9][0-9]*$/.test(quote.outputAmount) ||
        quote.canExecute !== false || quote.transaction !== null) {
      errors.push('JUPITER_QUOTE_UNAVAILABLE');
    } else {
      jupiterCandidate = {
        provider:'jupiter',status:'priced-quote-execution-not-enabled',quote,
      };
    }
  } else {
    errors.push('JUPITER_QUOTE_UNAVAILABLE');
  }
  const selection: SpotRouteDiscoveryResult['selection'] =
    directCandidate && jupiterCandidate ? 'compare-after-direct-quote' :
    directCandidate ? 'direct-only-candidate' :
    jupiterCandidate ? 'jupiter-only-quote' : 'no-route-available';

  return {inputMint,outputMint,amountBaseUnits:request.amountBaseUnits,
    directCandidate,jupiterCandidate,errors,selection,executionEnabled:false};
}
