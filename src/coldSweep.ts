import { Connection, PublicKey } from '@solana/web3.js';
import chalk from 'chalk';
import { swapConfig } from './swapConfig';
import { getSolBalance, sendSol } from './utility';
import { createLogger } from './logger';
import { alertSweep } from './alerts';
import WalletWithNumber from './wallet';

const log = createLogger('cold-sweep');

/**
 * Sweep excess SOL from admin wallet to the configured cold wallet.
 * Only sweeps if:
 *   - COLD_WALLET_ADDRESS is configured
 *   - Admin balance exceeds COLD_WALLET_MIN_KEEP_SOL
 *   - The sweep amount is at least 0.01 SOL (avoid dust txs)
 *
 * Returns the amount swept, or 0 if no sweep occurred.
 */
export async function sweepToColdWallet(
  adminWallet: WalletWithNumber,
  connection: Connection,
  reservedForNextLapSol = 0,
): Promise<number> {
  const coldAddress = swapConfig.COLD_WALLET_ADDRESS;
  if (!coldAddress) return 0;

  // Validate cold wallet address
  let coldPubkey: PublicKey;
  try {
    coldPubkey = new PublicKey(coldAddress);
  } catch {
    log.error('Invalid COLD_WALLET_ADDRESS — skipping sweep');
    return 0;
  }

  // Don't sweep to self
  if (coldPubkey.toBase58() === adminWallet.publicKey) {
    log.warn('COLD_WALLET_ADDRESS is the same as admin wallet — skipping sweep');
    return 0;
  }

  const adminBalance = await getSolBalance(adminWallet, connection);
  const configuredKeep = swapConfig.COLD_WALLET_MIN_KEEP_SOL;
  if (!Number.isFinite(reservedForNextLapSol) || reservedForNextLapSol < 0) {
    throw new Error('Invalid next-lap funding reserve; refusing cold sweep');
  }
  const keepAmount = Math.max(configuredKeep, reservedForNextLapSol);
  if (!Number.isFinite(keepAmount) || keepAmount < 0) {
    throw new Error('Invalid cold-wallet minimum keep amount');
  }
  // The admin pays the network fee. Do not sweep the entire excess and
  // accidentally dip below the configured minimum after confirmation.
  const transactionFeeReserveSol = swapConfig.DRY_RUN ? 0 : 0.00005;
  const sweepAmount = Math.max(0, Math.floor(
    (adminBalance - keepAmount - transactionFeeReserveSol) * 1e9,
  ) / 1e9);

  if (sweepAmount < 0.01) {
    log.debug(`Admin balance ${adminBalance.toFixed(6)} SOL — nothing to sweep (keep: ${keepAmount})`);
    return 0;
  }

  log.info(`Sweeping ${sweepAmount.toFixed(6)} SOL to cold wallet ${coldAddress.slice(0, 16)}...`);

  try {
    const sig = await sendSol(adminWallet, coldPubkey, sweepAmount, connection);
    log.info(`Sweep complete — tx: ${sig}`);
    console.log(chalk.green(`  [Cold Sweep] Sent ${sweepAmount.toFixed(6)} SOL to ${coldAddress.slice(0, 16)}... — tx: ${sig}`));

    // Fire-and-forget alert
    alertSweep(sweepAmount, coldAddress, sig).catch(() => {});

    return sweepAmount;
  } catch (err: any) {
    log.error(`Cold wallet sweep failed: ${err.message}`);
    throw new Error('Cold-wallet sweep outcome not confirmed: ' + err.message);
  }
}

/**
 * Check if a sweep should run on this lap.
 * Returns true if COLD_WALLET_SWEEP_EVERY_N_LAPS > 0 and lapNumber is a multiple.
 */
export function shouldSweepOnLap(lapNumber: number): boolean {
  const every = swapConfig.COLD_WALLET_SWEEP_EVERY_N_LAPS;
  if (!every || every <= 0) return false;
  if (!swapConfig.COLD_WALLET_ADDRESS) return false;
  return lapNumber > 0 && lapNumber % every === 0;
}
