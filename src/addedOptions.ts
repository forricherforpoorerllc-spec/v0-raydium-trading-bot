/**
 * Legacy CLI wallet closure, routed through the same signed custody journal
 * as the dashboard. Tokens must be RECOVERED, never burned.
 *
 * Every mint (SPL Token and Token-2022) is inspected. A wallet is not drained
 * of SOL until every token account is empty and closed. Failed/UNKNOWN sends
 * are never retried: an operator must reconcile the original signatures.
 */
import { Connection, Keypair, PublicKey, Transaction } from '@solana/web3.js';
import { createCloseAccountInstruction, createTransferCheckedInstruction } from '@solana/spl-token';
import bs58 from 'bs58';
import chalk from 'chalk';
import WalletWithNumber from './wallet';
import { swapConfig } from './swapConfig';
import { readCustodyTokenInventory } from './custodyInventory';
import { readTokenCustodySnapshot } from './walletTokenCustody';
import { getOrCreateAssociatedTokenAccount, sendSol } from './utility';
import { submitCustodyTransfer } from './custodySettlement';

// Covers an ordinary one-signer SOL transfer's base fee, with some margin.
// Residual SOL below this amount is explicitly reported, not called recovered.
export const LEGACY_CLOSE_SOL_FEE_RESERVE_LAMPORTS = 50_000;

export async function closeTokenAccountsAndSendBalance(
  adminWallet: WalletWithNumber,
  tradingWallets: WalletWithNumber[],
  tokenAddress: string,
  connection: Connection,
): Promise<void> {
  // This path does not implement a simulated custody ledger. Never allow a
  // "dry run" to send real transactions via its direct RPC helpers.
  if (swapConfig.DRY_RUN) {
    throw new Error('CUSTODY_CLOSE_REQUIRES_VERIFIED_RPC_MODE: no dry-run broadcast');
  }
  // tokenAddress is a legacy argument: every mint is discovered from the wallet inventory.
  const admin = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));
  if (admin.publicKey.toBase58() !== adminWallet.publicKey) {
    throw new Error('CUSTODY_CLOSE_ADMIN_KEY_MISMATCH');
  }
  const unique = new Set<string>();
  for (const wallet of tradingWallets) {
    if (wallet.publicKey === adminWallet.publicKey || unique.has(wallet.publicKey)) {
      throw new Error('CUSTODY_CLOSE_DUPLICATE_OR_ADMIN_RECIPIENT');
    }
    unique.add(wallet.publicKey);
  }

  const failures: string[] = [];
  let recovered = 0;
  console.log(chalk.cyan('Recovering token accounts and SOL without burns or automatic retries...'));

  // Sequential per-wallet processing avoids independent mutations racing on
  // the same admin fee payer, destination token account, or source balance.
  for (const wallet of tradingWallets) {
    try {
      const ownerKeypair = Keypair.fromSecretKey(bs58.decode(wallet.privateKey));
      const owner = ownerKeypair.publicKey;
      if (owner.toBase58() !== wallet.publicKey) throw new Error('CUSTODY_CLOSE_WALLET_KEY_MISMATCH');

      const inventory = await readCustodyTokenInventory(connection, owner);
      const mintKeys = new Map<string, PublicKey>();
      for (const account of inventory) {
        if (account.amount > 0n) mintKeys.set(account.mint.toBase58(), account.mint);
      }

      // Read/validate ALL mint snapshots before sending any tokens. Unsupported
      // Token-2022 extensions, frozen accounts, and bad RPC data fail closed.
      const snapshots = [];
      for (const mint of mintKeys.values()) {
        const snapshot = await readTokenCustodySnapshot(connection, owner, mint);
        if (snapshot.accounts.some(account => account.amount > 0n && account.isFrozen)) {
          throw new Error('CUSTODY_CLOSE_FROZEN_TOKENS: ' + mint.toBase58());
        }
        if (snapshot.totalAmount === 0n) {
          throw new Error('CUSTODY_CLOSE_SNAPSHOT_CONFLICT: ' + mint.toBase58());
        }
        snapshots.push({ mint, snapshot });
      }

      for (const { mint, snapshot } of snapshots) {
        const destination = await getOrCreateAssociatedTokenAccount(
          connection, adminWallet, adminWallet, mint,
        );
        for (const account of snapshot.accounts) {
          if (account.amount === 0n) continue;
          const transfer = new Transaction().add(createTransferCheckedInstruction(
            account.address,
            mint,
            destination,
            owner,
            account.amount,
            snapshot.decimals,
            [],
            snapshot.programId,
          ));
          await submitCustodyTransfer(connection, transfer, admin, [ownerKeypair]);
        }
        // Receipt confirmation is not enough: re-query the source's balance.
        const afterMint = await readTokenCustodySnapshot(connection, owner, mint);
        if (afterMint.totalAmount !== 0n) {
          throw new Error('CUSTODY_CLOSE_TOKEN_BALANCE_UNRESOLVED: ' + mint.toBase58());
        }
      }

      const emptied = await readCustodyTokenInventory(connection, owner);
      if (emptied.some(account => account.amount > 0n)) {
        throw new Error('CUSTODY_CLOSE_TOKENS_REMAIN: refusing to drain SOL');
      }

      for (const account of emptied) {
        const close = new Transaction().add(createCloseAccountInstruction(
          account.address, admin.publicKey, owner, [], account.programId,
        ));
        await submitCustodyTransfer(connection, close, admin, [ownerKeypair]);
        const stillOpen = await connection.getAccountInfo(account.address, 'confirmed');
        if (stillOpen) {
          throw new Error('CUSTODY_CLOSE_ACCOUNT_UNVERIFIED: ' + account.address.toBase58());
        }
      }

      // No account can remain, including an unexpected mint/Token-2022 account
      // that appeared during recovery. An RPC outage is never an empty result.
      const finalInventory = await readCustodyTokenInventory(connection, owner);
      if (finalInventory.length > 0) {
        throw new Error('CUSTODY_CLOSE_ACCOUNT_STILL_OPEN: refusing SOL sweep');
      }

      const balance = await connection.getBalance(owner, 'confirmed');
      if (!Number.isSafeInteger(balance) || balance < 0) {
        throw new Error('CUSTODY_CLOSE_INVALID_SOL_BALANCE');
      }
      const sendLamports = balance - LEGACY_CLOSE_SOL_FEE_RESERVE_LAMPORTS;
      if (sendLamports > 0) {
        await sendSol(
          wallet, admin.publicKey, sendLamports / 1e9, connection, sendLamports,
        );
        const remaining = await connection.getBalance(owner, 'confirmed');
        if (!Number.isSafeInteger(remaining) || remaining < 0 ||
            remaining > LEGACY_CLOSE_SOL_FEE_RESERVE_LAMPORTS) {
          throw new Error('CUSTODY_CLOSE_SOL_BALANCE_UNVERIFIED: ' + wallet.publicKey);
        }
      }
      recovered++;
      console.log(chalk.green('Recovered wallet ' + wallet.publicKey +
        ' (network-fee reserve/dust may remain).'));
    } catch (error: any) {
      const reason = error instanceof Error ? error.message : String(error);
      failures.push(wallet.publicKey + ': ' + reason);
      console.error(chalk.red('Unresolved wallet ' + wallet.publicKey + ': ' + reason));
      // Continue with unrelated wallets for best-effort recovery. Never retry
      // an uncertain transaction or falsely report all wallets recovered.
    }
  }

  if (failures.length > 0) {
    throw new Error('CUSTODY_CLOSE_INCOMPLETE: ' + recovered + '/' +
      tradingWallets.length + ' wallets completed; ' + failures.length +
      ' require manual signed-receipt and balance reconciliation. ' +
      failures.join(' | ').slice(0, 1200));
  }
  console.log(chalk.green('Custody closure verified for ' + recovered +
    ' wallets; no tokens were burned.'));
}
