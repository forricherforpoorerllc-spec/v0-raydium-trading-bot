import { Connection, PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { swapConfig } from './swapConfig';
import { createLogger } from './logger';

const log = createLogger('liq-guard');

interface LiquidityCheckResult {
  ok: boolean;
  reserveSol: number;
  minRequired: number;
}

/**
 * Check if a pool has sufficient SOL liquidity before swapping.
 * Returns { ok: true } when MIN_POOL_LIQUIDITY_SOL is 0 (disabled) or
 * when the pool's SOL reserve meets the threshold.
 *
 * Works by reading the WSOL token account balance of the pool's vault.
 * For PumpSwap (pumpportal), we skip the check since the API handles routing.
 */
export async function checkPoolLiquidity(
  poolId: string,
  poolType: string,
  connection: Connection,
  wsolVault?: string
): Promise<LiquidityCheckResult> {
  const minRequired = swapConfig.MIN_POOL_LIQUIDITY_SOL;
  if (minRequired <= 0) {
    return { ok: true, reserveSol: -1, minRequired: 0 };
  }

  // PumpSwap routes through pumpportal — no direct pool vault to check
  if (poolType === 'PumpSwap') {
    log.debug('PumpSwap pool — skipping liquidity guard (pumpportal handles routing)');
    return { ok: true, reserveSol: -1, minRequired };
  }

  if (!wsolVault) {
    // Try reading the pool account to find the WSOL vault
    // For AMM v4, CLMM, CPMM — the pool account stores vault addresses
    // If we can't determine it, default to passing the check with a warning
    log.warn('No WSOL vault address available — skipping liquidity check');
    return { ok: true, reserveSol: -1, minRequired };
  }

  try {
    const vaultPubkey = new PublicKey(wsolVault);
    const balance = await connection.getBalance(vaultPubkey);
    const reserveSol = balance / LAMPORTS_PER_SOL;

    if (reserveSol < minRequired) {
      log.warn(`Pool ${poolId.slice(0, 16)}... has ${reserveSol.toFixed(4)} SOL — below minimum ${minRequired} SOL`, {
        poolId,
        reserveSol,
        minRequired,
      });
      return { ok: false, reserveSol, minRequired };
    }

    log.debug(`Pool liquidity OK: ${reserveSol.toFixed(4)} SOL (min: ${minRequired})`);
    return { ok: true, reserveSol, minRequired };
  } catch (err: any) {
    log.warn(`Liquidity check failed: ${err.message} — allowing trade`);
    return { ok: true, reserveSol: -1, minRequired };
  }
}
