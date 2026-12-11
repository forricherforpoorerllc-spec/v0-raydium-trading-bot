/**
 * freezeAuthority.ts — Freeze & thaw token accounts.
 *
 * When a dev launches with REVOKE_FREEZE_AUTHORITY=false the freeze authority
 * stays on the mint.  This module provides the actual commands to exercise it:
 *
 *   • getTokenHolders   — enumerate every ATA that holds the token
 *   • freezeAccount     — freeze a single holder's token account
 *   • thawAccount       — thaw (unfreeze) a single holder's token account
 *   • freezeAllHolders  — batch-freeze every holder (excluding specified addresses)
 *   • thawAllHolders    — batch-thaw every frozen holder
 *
 * All functions respect DRY_RUN and use the same patterns as postLaunch.ts.
 */

import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
} from '@solana/web3.js';
import {
  createFreezeAccountInstruction,
  createThawAccountInstruction,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  AccountLayout,
} from '@solana/spl-token';
import bs58 from 'bs58';
import chalk from 'chalk';
import { swapConfig } from '../swapConfig';
import WalletWithNumber from '../wallet';
import {submitCustodyTransfer} from '../custodySettlement';
import {readFreezeMintState,requireFreezeAuthority,inspectFreezeTokenAccount} from './freezeProgramSafety';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface TokenHolder {
  /** The token account (ATA) address */
  tokenAccount: string;
  /** The owner (wallet) of the token account */
  owner: string;
  /** Raw token balance (smallest unit) */
  balance: bigint;
  /** Whether the account is currently frozen */
  isFrozen: boolean;
}

// ── Get token holders ─────────────────────────────────────────────────────────

/**
 * Enumerate all token accounts for a given mint.
 * Uses getProgramAccounts with dataSize + mint offset filters for efficiency.
 */
export async function getTokenHolders(
  mintAddress: string,
  connection: Connection,
): Promise<TokenHolder[]> {
  const mint = new PublicKey(mintAddress);

  if (swapConfig.DRY_RUN) {
    console.log(chalk.gray(`[DRY-RUN] Would fetch token holders for ${mintAddress}`));
    // Return a realistic-looking stub list
    return [
      { tokenAccount: 'DRY_ATA_admin_111111111111111', owner: 'DRY_OWNER_admin_111111111111', balance: BigInt(1_000_000_000), isFrozen: false },
      { tokenAccount: 'DRY_ATA_holder1_22222222222222', owner: 'DRY_OWNER_holder1_2222222222', balance: BigInt(500_000_000), isFrozen: false },
      { tokenAccount: 'DRY_ATA_holder2_33333333333333', owner: 'DRY_OWNER_holder2_3333333333', balance: BigInt(250_000_000), isFrozen: false },
    ];
  }

  // Query both Token Program and Token-2022 — many new mints use Token-2022
  const filters = [
    { dataSize: AccountLayout.span },                       // token accounts only
    { memcmp: { offset: 0, bytes: mint.toBase58() } },      // matching mint
  ];

  let accounts: Awaited<ReturnType<Connection['getProgramAccounts']>>;
  try {
    const [legacy, token2022] = await Promise.all([
      connection.getProgramAccounts(TOKEN_PROGRAM_ID, { filters }),
      connection.getProgramAccounts(TOKEN_2022_PROGRAM_ID, { filters }).catch(() => []),
    ]);
    accounts = [...legacy, ...token2022];
  } catch {
    // Fallback: some RPCs don't support Token-2022 getProgramAccounts
    accounts = await connection.getProgramAccounts(TOKEN_PROGRAM_ID, { filters });
  }

  const holders: TokenHolder[] = [];
  for (const { pubkey, account } of accounts) {
    const decoded = AccountLayout.decode(account.data);
    holders.push({
      tokenAccount: pubkey.toBase58(),
      owner: new PublicKey(decoded.owner).toBase58(),
      balance: decoded.amount,
      isFrozen: decoded.state === 2, // AccountState.Frozen === 2
    });
  }

  // Sort by balance descending
  holders.sort((a, b) => (b.balance > a.balance ? 1 : b.balance < a.balance ? -1 : 0));
  return holders;
}

// ── Freeze a single account ───────────────────────────────────────────────────

export async function freezeAccount(
  adminWallet: WalletWithNumber,
  mintAddress: string,
  tokenAccountAddress: string,
  connection: Connection,
): Promise<string> {
  if (swapConfig.DRY_RUN) {
    console.log(chalk.gray(`[DRY-RUN] Would freeze token account ${tokenAccountAddress}`));
    return `DRY_FREEZE_${Date.now().toString(36)}`;
  }

  const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));
  const mint = new PublicKey(mintAddress);
  const tokenAccount = new PublicKey(tokenAccountAddress);
  const state=await readFreezeMintState(connection,mint);
  requireFreezeAuthority(state,adminKeypair.publicKey);
  const current=await inspectFreezeTokenAccount(connection,tokenAccount,mint,state);
  if(current.isFrozen)throw Error('Account is already frozen');
  const tx = new Transaction().add(
    createFreezeAccountInstruction(
      tokenAccount,mint,adminKeypair.publicKey,[],state.programId,
    ),
  );
  const sig = await submitCustodyTransfer(connection,tx,adminKeypair,[],{
    sessionId:'freeze_'+mintAddress,
  });
  console.log(chalk.cyan(`  Froze account ${tokenAccountAddress} — tx: ${sig}`));
  return sig;
}

// ── Thaw a single account ─────────────────────────────────────────────────────

export async function thawAccount(
  adminWallet: WalletWithNumber,
  mintAddress: string,
  tokenAccountAddress: string,
  connection: Connection,
): Promise<string> {
  if (swapConfig.DRY_RUN) {
    console.log(chalk.gray(`[DRY-RUN] Would thaw token account ${tokenAccountAddress}`));
    return `DRY_THAW_${Date.now().toString(36)}`;
  }

  const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));
  const mint = new PublicKey(mintAddress);
  const tokenAccount = new PublicKey(tokenAccountAddress);
  const state=await readFreezeMintState(connection,mint);
  requireFreezeAuthority(state,adminKeypair.publicKey);
  const current=await inspectFreezeTokenAccount(connection,tokenAccount,mint,state);
  if(!current.isFrozen)throw Error('Account is not frozen');
  const tx = new Transaction().add(
    createThawAccountInstruction(
      tokenAccount,mint,adminKeypair.publicKey,[],state.programId,
    ),
  );
  const sig = await submitCustodyTransfer(connection,tx,adminKeypair,[],{
    sessionId:'freeze_'+mintAddress,
  });
  console.log(chalk.cyan(`  Thawed account ${tokenAccountAddress} — tx: ${sig}`));
  return sig;
}

// ── Batch freeze all holders ──────────────────────────────────────────────────

/**
 * Freeze every token account for the given mint, except those whose owner
 * is in the `excludeOwners` set (typically the admin/dev wallet).
 *
 * Returns a summary of successes/failures.
 */
export async function freezeAllHolders(
  adminWallet: WalletWithNumber,
  mintAddress: string,
  connection: Connection,
  excludeOwners: string[] = [],
): Promise<{ frozen: string[]; skipped: string[]; failed: string[] }> {
  const holders = await getTokenHolders(mintAddress, connection);
  const excludeSet = new Set(excludeOwners);

  // Always exclude the admin wallet
  excludeSet.add(adminWallet.publicKey);

  const frozen: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];

  for (const holder of holders) {
    // Skip zero-balance accounts
    if (holder.balance === BigInt(0)) {
      skipped.push(holder.tokenAccount);
      continue;
    }
    // Skip excluded owners
    if (excludeSet.has(holder.owner)) {
      skipped.push(holder.tokenAccount);
      console.log(chalk.gray(`  Skipping excluded owner ${holder.owner.slice(0, 8)}...`));
      continue;
    }
    // Skip already-frozen
    if (holder.isFrozen) {
      skipped.push(holder.tokenAccount);
      console.log(chalk.gray(`  Already frozen: ${holder.tokenAccount.slice(0, 8)}...`));
      continue;
    }

    try {
      await freezeAccount(adminWallet, mintAddress, holder.tokenAccount, connection);
      frozen.push(holder.tokenAccount);
    } catch (err: any) {
      console.log(chalk.red(`  Failed to freeze ${holder.tokenAccount.slice(0, 8)}...: ${err.message}`));
      failed.push(holder.tokenAccount);
    }
  }

  console.log(chalk.cyan(`\n  Freeze summary: ${frozen.length} frozen, ${skipped.length} skipped, ${failed.length} failed`));
  return { frozen, skipped, failed };
}

// ── Freeze by balance threshold ───────────────────────────────────────────────

export interface FreezeThresholdConfig {
  /** Minimum raw token balance to qualify as a whale */
  minBalance?: bigint;
  /** Minimum percentage of circulating supply (0-100) to qualify */
  minSupplyPercent?: number;
  /** Owner addresses to never freeze (admin is always excluded) */
  excludeOwners?: string[];
}

/**
 * Freeze accounts that exceed a balance threshold.
 * Previews the targets first and returns them so the caller can confirm.
 */
export function filterWhales(
  holders: TokenHolder[],
  adminPubkey: string,
  config: FreezeThresholdConfig,
): TokenHolder[] {
  const excludeSet = new Set(config.excludeOwners ?? []);
  excludeSet.add(adminPubkey);

  let totalSupply = BigInt(0);
  if (config.minSupplyPercent !== undefined) {
    for (const h of holders) totalSupply += h.balance;
  }

  return holders.filter((h) => {
    if (excludeSet.has(h.owner)) return false;
    if (h.balance === BigInt(0)) return false;
    if (h.isFrozen) return false;

    // Check absolute balance threshold
    if (config.minBalance !== undefined && h.balance >= config.minBalance) return true;

    // Check percentage of supply
    if (config.minSupplyPercent !== undefined && totalSupply > BigInt(0)) {
      const pct = Number(h.balance * BigInt(10000) / totalSupply) / 100;
      if (pct >= config.minSupplyPercent) return true;
    }

    return false;
  });
}

/**
 * Freeze all holders that exceed the given threshold(s).
 */
export async function freezeByThreshold(
  adminWallet: WalletWithNumber,
  mintAddress: string,
  connection: Connection,
  config: FreezeThresholdConfig,
): Promise<{ frozen: string[]; skipped: string[]; failed: string[] }> {
  const holders = await getTokenHolders(mintAddress, connection);
  const targets = filterWhales(holders, adminWallet.publicKey, config);

  if (targets.length === 0) {
    console.log(chalk.yellow('  No holders match the threshold criteria.'));
    return { frozen: [], skipped: [], failed: [] };
  }

  console.log(chalk.cyan(`\n  ${targets.length} account(s) match the threshold:`));
  printHolderTable(holders, targets.map((t) => t.owner));

  const frozen: string[] = [];
  const failed: string[] = [];

  for (const target of targets) {
    try {
      await freezeAccount(adminWallet, mintAddress, target.tokenAccount, connection);
      frozen.push(target.tokenAccount);
    } catch (err: any) {
      console.log(chalk.red(`  Failed to freeze ${target.tokenAccount.slice(0, 8)}...: ${err.message}`));
      failed.push(target.tokenAccount);
    }
  }

  const skipped = holders
    .filter((h) => !targets.some((t) => t.tokenAccount === h.tokenAccount))
    .map((h) => h.tokenAccount);

  console.log(chalk.cyan(`\n  Whale-freeze summary: ${frozen.length} frozen, ${skipped.length} below threshold, ${failed.length} failed`));
  return { frozen, skipped, failed };
}

// ── Display helpers ───────────────────────────────────────────────────────────

/**
 * Print a rich holder table with % of supply and whale markers.
 * `highlightOwners` are shown with a 🐋 tag.
 */
export function printHolderTable(
  holders: TokenHolder[],
  highlightOwners: string[] = [],
): void {
  let totalSupply = BigInt(0);
  for (const h of holders) totalSupply += h.balance;

  const highlightSet = new Set(highlightOwners);

  console.log(chalk.gray('  #  │ Owner (first 16)       │ Balance          │ % Supply │ Frozen │ Flag'));
  console.log(chalk.gray('  ───┼────────────────────────┼──────────────────┼──────────┼────────┼─────'));

  holders.forEach((h, i) => {
    const pct = totalSupply > BigInt(0)
      ? (Number(h.balance * BigInt(10000) / totalSupply) / 100).toFixed(2)
      : '0.00';
    const frozenTag = h.isFrozen ? chalk.red('YES') : chalk.green('NO ');
    const whaleTag = highlightSet.has(h.owner) ? chalk.yellow('🐋') : '  ';
    console.log(
      `  ${String(i + 1).padStart(2)} │ ${h.owner.slice(0, 16).padEnd(20)} │ ${h.balance.toString().padStart(16)} │ ${pct.padStart(7)}% │ ${frozenTag}    │ ${whaleTag}`,
    );
  });
  console.log('');
}

// ── Real-time monitoring ──────────────────────────────────────────────────────

export interface MonitorConfig {
  /** Minimum raw token balance to auto-freeze */
  minBalance?: bigint;
  /** Minimum % of supply to auto-freeze */
  minSupplyPercent?: number;
  /** Poll interval in milliseconds (default 10000) */
  pollIntervalMs?: number;
  /** Owners to never freeze */
  excludeOwners?: string[];
  /** Called when an account is auto-frozen */
  onFreeze?: (holder: TokenHolder, sig: string) => void;
}

/**
 * Continuously poll token holders and auto-freeze any new account that exceeds
 * the configured thresholds.  Returns a `stop()` function.
 *
 * Usage:
 *   const stop = monitorAndFreeze(admin, mint, conn, { minBalance: 1_000_000n, pollIntervalMs: 5000 });
 *   // ... later ...
 *   stop();
 */
export function monitorAndFreeze(
  adminWallet: WalletWithNumber,
  mintAddress: string,
  connection: Connection,
  config: MonitorConfig,
): { stop: () => void } {
  const basePollInterval = config.pollIntervalMs ?? 30_000;
  const alreadyFrozen = new Set<string>();
  let running = true;
  let consecutiveErrors = 0;

  const thresholdConfig: FreezeThresholdConfig = {
    minBalance: config.minBalance,
    minSupplyPercent: config.minSupplyPercent,
    excludeOwners: config.excludeOwners,
  };

  const poll = async () => {
    while (running) {
      // Exponential backoff on consecutive RPC errors (max 5 min)
      const backoff = consecutiveErrors > 0
        ? Math.min(basePollInterval * Math.pow(2, consecutiveErrors), 300_000)
        : basePollInterval;

      try {
        const holders = await getTokenHolders(mintAddress, connection);
        consecutiveErrors = 0; // Reset backoff on success

        const whales = filterWhales(holders, adminWallet.publicKey, thresholdConfig);

        for (const whale of whales) {
          if (alreadyFrozen.has(whale.tokenAccount)) continue;

          console.log(chalk.yellow(`\n  🐋 WHALE DETECTED: ${whale.owner.slice(0, 16)}... holding ${whale.balance.toString()} tokens`));
          try {
            const sig = await freezeAccount(adminWallet, mintAddress, whale.tokenAccount, connection);
            alreadyFrozen.add(whale.tokenAccount);
            console.log(chalk.green(`  ✅ Auto-frozen — tx: ${sig}`));
            config.onFreeze?.(whale, sig);
          } catch (err: any) {
            // Track already-frozen to avoid re-attempts
            if (err.message?.includes('already frozen') || err.message?.includes('AccountFrozen')) {
              alreadyFrozen.add(whale.tokenAccount);
              console.log(chalk.gray(`  ℹ Already frozen on-chain: ${whale.owner.slice(0, 8)}...`));
            } else {
              console.log(chalk.red(`  ❌ Auto-freeze failed for ${whale.owner.slice(0, 8)}...: ${err.message}`));
            }
          }
        }
      } catch (err: any) {
        consecutiveErrors++;
        const nextDelay = Math.min(basePollInterval * Math.pow(2, consecutiveErrors), 300_000);
        console.log(chalk.red(`  Monitor poll error (retry in ${(nextDelay / 1000).toFixed(0)}s): ${err.message}`));
      }

      // Wait for next poll (check `running` at shorter intervals to respond to stop quickly)
      for (let waited = 0; waited < backoff && running; waited += 500) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(500, backoff - waited)));
      }
    }
  };

  // Start polling in background
  poll().catch((err) => console.log(chalk.red(`Monitor crashed: ${err.message}`)));

  return {
    stop: () => {
      running = false;
      console.log(chalk.yellow('\n  Monitor stopped.'));
    },
  };
}

// ── Batch thaw all holders ────────────────────────────────────────────────────

/**
 * Thaw every frozen token account for the given mint.
 */
export async function thawAllHolders(
  adminWallet: WalletWithNumber,
  mintAddress: string,
  connection: Connection,
): Promise<{ thawed: string[]; skipped: string[]; failed: string[] }> {
  const holders = await getTokenHolders(mintAddress, connection);

  const thawed: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];

  for (const holder of holders) {
    if (!holder.isFrozen) {
      skipped.push(holder.tokenAccount);
      continue;
    }

    try {
      await thawAccount(adminWallet, mintAddress, holder.tokenAccount, connection);
      thawed.push(holder.tokenAccount);
    } catch (err: any) {
      console.log(chalk.red(`  Failed to thaw ${holder.tokenAccount.slice(0, 8)}...: ${err.message}`));
      failed.push(holder.tokenAccount);
    }
  }

  console.log(chalk.cyan(`\n  Thaw summary: ${thawed.length} thawed, ${skipped.length} skipped, ${failed.length} failed`));
  return { thawed, skipped, failed };
}
