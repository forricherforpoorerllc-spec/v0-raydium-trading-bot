/**
 * Legacy CLI wallet closure, routed through the same signed custody journal
 * as the dashboard. Tokens must be RECOVERED, never burned.
 *
 * Every mint (SPL Token and Token-2022) is inspected. A wallet is not drained
 * of SOL until every token account is empty and closed. Failed/UNKNOWN sends
 * are never retried: an operator must reconcile the original signatures.
 */
import { Connection, Keypair, PublicKey, Transaction, SystemProgram } from '@solana/web3.js';
import { createTransferCheckedInstruction, getAccount } from '@solana/spl-token';
import {prepareCustodyTokenAccountCloseInstructions} from './token2022CloseWithFees';
import bs58 from 'bs58';
import chalk from 'chalk';
import WalletWithNumber from './wallet';
import { swapConfig } from './swapConfig';
import { readCustodyTokenInventory } from './custodyInventory';
import { readTokenCustodySnapshot } from './walletTokenCustody';
import { getOrCreateAssociatedTokenAccount, sendSol } from './utility';
import { submitCustodyTransfer } from './custodySettlement';

// The old 50,000-lamport reserve was UNSAFE: after the 5,000-lamport
// transfer fee it left 45,000 lamports, a forbidden rent-paying balance.
// A final SOL close must leave EXACTLY zero (balance minus full network fee)
// or keep at least the current rent-exempt minimum. Never leave dust.
export const MAX_CLOSE_SOL_NETWORK_FEE_LAMPORTS = 200_000;

/** Pure lamport accounting for an empty system wallet's final close. */
export function calculateExactClosingSolLamports(balance: number, fee: number): number {
  if (!Number.isSafeInteger(balance) || balance < 0) {
    throw new Error('CUSTODY_CLOSE_INVALID_SOL_BALANCE');
  }
  if (!Number.isSafeInteger(fee) || fee <= 0 || fee > MAX_CLOSE_SOL_NETWORK_FEE_LAMPORTS) {
    throw new Error('CUSTODY_CLOSE_INVALID_NETWORK_FEE');
  }
  return balance > fee ? balance - fee : 0;
}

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
        const liveAccount=await getAccount(connection,account.address,'confirmed',account.programId);
        if(!liveAccount.mint.equals(account.mint))
          throw Error('CUSTODY_CLOSE_MINT_CHANGED');
        const instructions=prepareCustodyTokenAccountCloseInstructions({
          account:liveAccount,programId:account.programId,
          owner,destination:admin.publicKey,
        });
        // One signed, journaled transaction: harvest any mint-withheld
        // Token-2022 fees before closing the account and recovering rent.
        const close=new Transaction().add(...instructions);
        await submitCustodyTransfer(connection,close,admin,[ownerKeypair]);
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
      if (balance > 0) {
        // Estimate the FULL fee from the exact one-signer System Program
        // transfer message. Wallet close must end at precisely zero lamports:
        // leaving 45,000 lamports below the rent floor fails preflight.
        const recent = await connection.getLatestBlockhash('confirmed');
        const feeProbe = new Transaction({
          feePayer: owner,
          recentBlockhash: recent.blockhash,
        }).add(SystemProgram.transfer({
          fromPubkey: owner,
          toPubkey: admin.publicKey,
          lamports: 1,
        }));
        const feeResponse = await connection.getFeeForMessage(
          feeProbe.compileMessage(), 'confirmed',
        );
        const feeLamports = feeResponse.value;
        if (feeLamports === null || feeLamports === undefined) {
          throw new Error('CUSTODY_CLOSE_FEE_UNAVAILABLE: no SOL sweep submitted');
        }
        const sendLamports = calculateExactClosingSolLamports(balance, feeLamports);
        if (sendLamports > 0) {
          // sendSol uses the signed, journaled submitCustodyTransfer path.
          // It carries one SystemProgram transfer and no extra priority fee.
          console.log('CUSTODY_CLOSE_EXACT_DRAIN '+JSON.stringify({
            wallet: wallet.publicKey, balanceLamports: balance,
            estimatedFeeLamports: feeLamports, sendLamports,
            expectedPostBalanceLamports: 0,
          }));
          await sendSol(
            wallet, admin.publicKey, sendLamports / 1e9, connection, sendLamports,
          );
          // Confirmed receipts can reach a lagging load-balanced RPC
          // slightly before its getBalance view catches up. Poll READS only.
          // Never resubmit the signed transfer while reconciling.
          let remaining = -1;
          for (let attempt = 0; attempt < 6; attempt++) {
            remaining = await connection.getBalance(owner, 'confirmed');
            if (remaining === 0) break;
            if (attempt < 5) await new Promise<void>(resolve=>setTimeout(resolve,400));
          }
          if (remaining !== 0) {
            throw new Error('CUSTODY_CLOSE_SOL_NOT_EXACTLY_ZERO: ' +
              wallet.publicKey + ' remainder=' + remaining);
          }
        } else {
          console.log('CUSTODY_CLOSE_UNSPENDABLE_NETWORK_FEE_DUST '+JSON.stringify({
            wallet: wallet.publicKey, balanceLamports: balance, feeLamports,
          }));
        }
      }
      recovered++;
      console.log(chalk.green('Recovered wallet ' + wallet.publicKey +
        ' (zero SOL unless balance was at or below transfer network fee).'));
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
