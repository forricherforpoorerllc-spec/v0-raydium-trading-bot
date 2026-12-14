/**
 * launchConfig.ts — Configuration for token launch operations.
 *
 * All values sourced from .env with sensible defaults.
 * Used by pumpfunLaunch.ts, raydiumLaunch.ts, and postLaunch.ts.
 */
import 'dotenv/config';

export const launchConfig = {
  // ── Launch mode ─────────────────────────────────────────────────────────
  // 'pumpfun' — Create on pump.fun, bundled snipe, wait for graduation, then volume trade
  // 'raydium' — Mint SPL token, confirm Raydium CPMM pool, then optional separate Jito buy bundle.
  LAUNCH_MODE: (process.env.LAUNCH_MODE || 'pumpfun') as 'pumpfun' | 'raydium',

  // ── Token metadata ──────────────────────────────────────────────────────
  TOKEN_NAME:        process.env.LAUNCH_TOKEN_NAME        || '',
  TOKEN_SYMBOL:      process.env.LAUNCH_TOKEN_SYMBOL      || '',
  TOKEN_DESCRIPTION: process.env.LAUNCH_TOKEN_DESCRIPTION || '',
  TOKEN_DECIMALS:    parseInt(process.env.LAUNCH_TOKEN_DECIMALS || '6', 10),
  TOKEN_TOTAL_SUPPLY: parseFloat(process.env.LAUNCH_TOKEN_TOTAL_SUPPLY || '1000000000'),

  // Token image — for pump.fun this is uploaded via their IPFS gateway.
  // For Raydium, this should be a pre-uploaded URI (arweave, IPFS, etc).
  TOKEN_IMAGE_PATH: process.env.LAUNCH_TOKEN_IMAGE_PATH || '',
  TOKEN_IMAGE_URI:  process.env.LAUNCH_TOKEN_IMAGE_URI  || '',

  // Social links embedded in on-chain metadata
  TOKEN_TWITTER:  process.env.LAUNCH_TOKEN_TWITTER  || '',
  TOKEN_TELEGRAM: process.env.LAUNCH_TOKEN_TELEGRAM || '',
  TOKEN_WEBSITE:  process.env.LAUNCH_TOKEN_WEBSITE  || '',

  // ── Liquidity (Raydium path only) ───────────────────────────────────────
  // Initial SOL deposited into the Raydium CPMM pool as the quote side.
  INITIAL_LIQUIDITY_SOL: parseFloat(process.env.LAUNCH_INITIAL_LIQUIDITY_SOL || '3.0'),

  // % of total token supply allocated to the pool's base side.
  // Remaining supply stays in admin wallet (for future sales, team, etc).
  INITIAL_LIQUIDITY_TOKEN_PERCENT: parseFloat(process.env.LAUNCH_INITIAL_LIQUIDITY_TOKEN_PERCENT || '80'),

  // ── Pump.fun specific ───────────────────────────────────────────────────
  // SOL to buy during the create tx itself (dev buy). 0 = no dev buy.
  PUMPFUN_DEV_BUY_SOL: parseFloat(process.env.LAUNCH_PUMPFUN_DEV_BUY_SOL || '0'),

  // ── Snipe configuration ─────────────────────────────────────────────────
  // Pump.fun: up to 3 buys in the create+buy+tip Jito bundle.
  // Raydium: up to 3 buys in a follow-up Jito bundle AFTER the pool is
  // confirmed in a separate transaction (dashboard Jito, CLI direct RPC).
  SNIPE_WALLET_COUNT: parseInt(process.env.LAUNCH_SNIPE_WALLET_COUNT || (process.env.LAUNCH_MODE === 'raydium' ? '0' : '3'), 10),

  // SOL each snipe wallet spends on the bundled buy.
  SNIPE_SOL_PER_WALLET: parseFloat(process.env.LAUNCH_SNIPE_SOL_PER_WALLET || '0.5'),

  // ── Post-launch ─────────────────────────────────────────────────────────
  // Revoke mint authority after launch so no new tokens can ever be minted.
  REVOKE_MINT_AUTHORITY:   process.env.LAUNCH_REVOKE_MINT_AUTHORITY   !== 'false',
  // Revoke freeze authority so tokens can never be frozen.
  REVOKE_FREEZE_AUTHORITY: process.env.LAUNCH_REVOKE_FREEZE_AUTHORITY !== 'false',
  // Burn LP tokens to prove liquidity is permanent (Raydium path only).
  BURN_LP: process.env.LAUNCH_BURN_LP === 'true',

  // ── Jito tip for the launch bundle ──────────────────────────────────────
  // Separate from the trading JITO_TIP_LAMPORTS — launch bundles may need
  // a higher tip to guarantee inclusion in a competitive block.
  LAUNCH_TIP_LAMPORTS: parseInt(process.env.LAUNCH_TIP_LAMPORTS || '100000', 10),
};

// ── Validation ────────────────────────────────────────────────────────────────
export function validateLaunchConfig(): string[] {
  const errors: string[] = [];
  const c = launchConfig;

  if (!c.TOKEN_NAME)   errors.push('LAUNCH_TOKEN_NAME is required');
  if (!c.TOKEN_SYMBOL) errors.push('LAUNCH_TOKEN_SYMBOL is required');

  if (c.LAUNCH_MODE === 'pumpfun') {
    // pump.fun requires an image
    if (!c.TOKEN_IMAGE_PATH && !c.TOKEN_IMAGE_URI) {
      errors.push('LAUNCH_TOKEN_IMAGE_PATH or LAUNCH_TOKEN_IMAGE_URI is required for pump.fun launches');
    }
    if (c.SNIPE_WALLET_COUNT > 3) {
      errors.push('LAUNCH_SNIPE_WALLET_COUNT max is 3 for pump.fun (5-slot Jito limit: 1 create + 3 buys + 1 tip)');
    }
  }

  if (c.LAUNCH_MODE === 'raydium') {
    if (c.INITIAL_LIQUIDITY_SOL <= 0) {
      errors.push('LAUNCH_INITIAL_LIQUIDITY_SOL must be > 0');
    }
    if (c.INITIAL_LIQUIDITY_TOKEN_PERCENT <= 0 || c.INITIAL_LIQUIDITY_TOKEN_PERCENT > 100) {
      errors.push('LAUNCH_INITIAL_LIQUIDITY_TOKEN_PERCENT must be between 1 and 100');
    }
    if (c.SNIPE_WALLET_COUNT > 0) {
      errors.push('RAYDIUM_ATOMIC_POOL_SNIPE_UNAVAILABLE_NO_SUBMISSION: CLI must create pool and initial buys within one verified ordered Jito bundle; sequential RPC+Jito is forbidden');
    }
    if (!c.TOKEN_IMAGE_URI) {
      errors.push('LAUNCH_TOKEN_IMAGE_URI is required for Raydium launches (pre-upload to arweave/IPFS)');
    }
  }

  if (c.SNIPE_WALLET_COUNT < 0) {
    errors.push('LAUNCH_SNIPE_WALLET_COUNT must be >= 0');
  }
  if (c.SNIPE_SOL_PER_WALLET < 0) {
    errors.push('LAUNCH_SNIPE_SOL_PER_WALLET must be >= 0');
  }
  if (c.TOKEN_TOTAL_SUPPLY <= 0) {
    errors.push('LAUNCH_TOKEN_TOTAL_SUPPLY must be > 0');
  }

  return errors;
}
