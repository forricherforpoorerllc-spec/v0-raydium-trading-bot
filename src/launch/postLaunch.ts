/**
 * postLaunch.ts — Post-launch safety operations.
 *
 * After a token is created and the pool/snipe bundle lands, these operations
 * send anti-rug signals to on-chain watchers and analytics tools:
 *
 *   1. Revoke mint authority  — proves no more tokens can ever be minted
 *   2. Revoke freeze authority — proves tokens can never be frozen
 *   3. Burn LP tokens          — proves liquidity is permanently locked (Raydium only)
 *
 * Each operation is a single confirmed transaction. All are idempotent
 * (calling revoke on an already-null authority is a no-op).
 */

import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
} from '@solana/web3.js';
import {
  AuthorityType,
  createSetAuthorityInstruction,
  createBurnInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import bs58 from 'bs58';
import chalk from 'chalk';
import { swapConfig } from '../swapConfig';
import { launchConfig } from './launchConfig';
import WalletWithNumber from '../wallet';
import {submitCustodyTransfer} from '../custodySettlement';

// ── Revoke mint authority ─────────────────────────────────────────────────────
// Sets the mint authority to null so no new tokens can ever be minted.
export async function revokeMintAuthority(
  adminWallet: WalletWithNumber,
  mintAddress: string,
  connection: Connection,
  sessionId = mintAddress,
): Promise<string | null> {
  if (swapConfig.DRY_RUN) {
    console.log(chalk.gray(`[DRY-RUN] Would revoke mint authority for ${mintAddress}`));
    return `DRY_REVOKE_MINT_${Date.now().toString(36)}`;
  }

  const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));
  const mint = new PublicKey(mintAddress);

  // Check current mint authority
  const mintInfo = await connection.getParsedAccountInfo(mint);
  const mintData = (mintInfo.value?.data as any)?.parsed?.info;
  if (!mintData?.mintAuthority) {
    console.log(chalk.yellow('  Mint authority already null — skipping'));
    return null;
  }

  const tx = new Transaction().add(
    createSetAuthorityInstruction(
      mint,
      adminKeypair.publicKey,
      AuthorityType.MintTokens,
      null, // set to null → permanently revoked
      [],
      TOKEN_PROGRAM_ID,
    ),
  );

  const { blockhash } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = adminKeypair.publicKey;

  const sig = await submitCustodyTransfer(connection,tx,adminKeypair,[],{sessionId});
  console.log(chalk.green(`  ✓ Mint authority revoked — tx: ${sig}`));
  return sig;
}

// ── Revoke freeze authority ───────────────────────────────────────────────────
// Sets the freeze authority to null so tokens can never be frozen.
export async function revokeFreezeAuthority(
  adminWallet: WalletWithNumber,
  mintAddress: string,
  connection: Connection,
  sessionId = mintAddress,
): Promise<string | null> {
  if (swapConfig.DRY_RUN) {
    console.log(chalk.gray(`[DRY-RUN] Would revoke freeze authority for ${mintAddress}`));
    return `DRY_REVOKE_FREEZE_${Date.now().toString(36)}`;
  }

  const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));
  const mint = new PublicKey(mintAddress);

  // Check current freeze authority
  const mintInfo = await connection.getParsedAccountInfo(mint);
  const mintData = (mintInfo.value?.data as any)?.parsed?.info;
  if (!mintData?.freezeAuthority) {
    console.log(chalk.yellow('  Freeze authority already null — skipping'));
    return null;
  }

  const tx = new Transaction().add(
    createSetAuthorityInstruction(
      mint,
      adminKeypair.publicKey,
      AuthorityType.FreezeAccount,
      null, // set to null → permanently revoked
      [],
      TOKEN_PROGRAM_ID,
    ),
  );

  const { blockhash } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = adminKeypair.publicKey;

  const sig = await submitCustodyTransfer(connection,tx,adminKeypair,[],{sessionId});
  console.log(chalk.green(`  ✓ Freeze authority revoked — tx: ${sig}`));
  return sig;
}

// ── Burn LP tokens ────────────────────────────────────────────────────────────
// Burns all LP tokens held by admin, permanently locking pool liquidity.
// Only applicable for Raydium launches where LP tokens are minted to admin.
export async function burnLPTokens(
  adminWallet: WalletWithNumber,
  lpMintAddress: string,
  connection: Connection,
  sessionId = lpMintAddress,
): Promise<string | null> {
  if (swapConfig.DRY_RUN) {
    console.log(chalk.gray(`[DRY-RUN] Would burn LP tokens — mint: ${lpMintAddress}`));
    return `DRY_BURN_LP_${Date.now().toString(36)}`;
  }

  const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));
  const lpMint = new PublicKey(lpMintAddress);

  // Find admin's LP token account
  const adminLpAta = getAssociatedTokenAddressSync(
    lpMint,
    adminKeypair.publicKey,
    false,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );

  // Get LP balance
  const balanceInfo = await connection.getTokenAccountBalance(adminLpAta);
  const rawAmount = BigInt(balanceInfo.value.amount);

  if (rawAmount === 0n) {
    console.log(chalk.yellow('  Admin holds 0 LP tokens — nothing to burn'));
    return null;
  }

  console.log(chalk.cyan(`  Burning ${balanceInfo.value.uiAmountString} LP tokens...`));

  const tx = new Transaction().add(
    createBurnInstruction(
      adminLpAta,          // token account
      lpMint,              // mint
      adminKeypair.publicKey, // authority
      rawAmount,           // amount
      [],
      TOKEN_PROGRAM_ID,
    ),
  );

  const { blockhash } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = adminKeypair.publicKey;

  const sig = await submitCustodyTransfer(connection,tx,adminKeypair,[],{sessionId});
  console.log(chalk.green(`  ✓ LP tokens burned — liquidity permanently locked`));
  console.log(chalk.green(`    tx: ${sig}`));
  return sig;
}

// ── Run all post-launch steps based on config ─────────────────────────────────
export async function runPostLaunch(
  adminWallet: WalletWithNumber,
  mintAddress: string,
  lpMintAddress: string | null,
  connection: Connection,
  sessionId = process.env.BOT_SESSION_ID || mintAddress,
): Promise<void> {
  console.log(chalk.bold.white('\n  POST-LAUNCH OPERATIONS'));
  console.log(chalk.bold.white('  ' + '─'.repeat(50)));

  if (launchConfig.REVOKE_MINT_AUTHORITY) {
    console.log(chalk.cyan('\n  Revoking mint authority...'));
    await revokeMintAuthority(adminWallet, mintAddress, connection, sessionId);
  } else {
    console.log(chalk.yellow('  Skipping mint authority revocation (LAUNCH_REVOKE_MINT_AUTHORITY=false)'));
  }

  if (launchConfig.REVOKE_FREEZE_AUTHORITY) {
    console.log(chalk.cyan('\n  Revoking freeze authority...'));
    await revokeFreezeAuthority(adminWallet, mintAddress, connection, sessionId);
  } else {
    console.log(chalk.yellow('  Skipping freeze authority revocation (LAUNCH_REVOKE_FREEZE_AUTHORITY=false)'));
  }

  if (launchConfig.BURN_LP && lpMintAddress) {
    console.log(chalk.cyan('\n  Burning LP tokens...'));
    await burnLPTokens(adminWallet, lpMintAddress, connection, sessionId);
  } else if (launchConfig.BURN_LP && !lpMintAddress) {
    console.log(chalk.yellow('  LAUNCH_BURN_LP=true but no LP mint available (pump.fun has no LP tokens)'));
  } else {
    console.log(chalk.yellow('  Skipping LP burn (LAUNCH_BURN_LP=false)'));
  }

  console.log(chalk.bold.green('\n  ✓ Post-launch operations complete'));
}
