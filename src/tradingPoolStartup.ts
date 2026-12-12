/**
 * Read-only venue readiness for an existing trading session.
 *
 * This function never receives wallet keys, transaction signers or RPC send
 * capabilities. A missing/invalid pool blocks startup before any trading action.
 */
import type { PoolState } from './pool-keys';

export interface InitialTradingPoolOptions {
  tokenMint: string;
  dryRun: boolean;
  maxRetries: number;
  retryIntervalMs: number;
  lookup: (mint: string) => Promise<PoolState | null>;
  sleep?: (ms: number) => Promise<void>;
}

const SUPPORTED = new Set<PoolState['poolType']>(['AMM', 'CLMM', 'CPMM', 'PumpSwap']);

export async function resolveInitialTradingPool(
  options: InitialTradingPoolOptions,
): Promise<PoolState> {
  const {tokenMint, dryRun, maxRetries, retryIntervalMs, lookup} = options;
  if (typeof tokenMint !== 'string' || !tokenMint.trim()) {
    throw new Error('TRADING_TOKEN_MINT_REQUIRED_NO_SEND');
  }
  if (dryRun) {
    // A synthetic pool must never invoke discovery or contact mainnet.
    return {poolId: 'DRY_RUN_POOL_' + tokenMint.slice(0,8),
      poolType:'AMM', poolInfo:{}, pumpStage:null};
  }
  if (!Number.isSafeInteger(maxRetries) || maxRetries < 1 || maxRetries > 60 ||
      !Number.isSafeInteger(retryIntervalMs) || retryIntervalMs < 0 ||
      retryIntervalMs > 120_000) {
    throw new Error('TRADING_POOL_DISCOVERY_CONFIG_INVALID_NO_SEND');
  }
  const pause = options.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve,ms)));
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    // RPC/aggregator failures are not proof of an absent market. Retry reads,
    // but never issue a test buy or construct a signed transaction.
    try {
      const pool = await lookup(tokenMint);
      if (pool && typeof pool.poolId === 'string' && pool.poolId.length > 0 &&
          SUPPORTED.has(pool.poolType) && pool.poolInfo != null) return pool;
    } catch {
      // Failure is resolved by a later read, or an explicit terminal error.
    }
    if (attempt + 1 < maxRetries) await pause(retryIntervalMs);
  }
  throw new Error('TRADING_POOL_NOT_VERIFIED_NO_SEND: no supported SOL-quoted venue was confirmed');
}
