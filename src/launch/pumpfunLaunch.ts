/**
 * pumpfunLaunch.ts — Create a token on pump.fun and snipe-buy in the same Jito bundle.
 *
 * Flow:
 *   1. Upload token metadata (image + JSON) via pump.fun IPFS gateway
 *   2. Build the create transaction via pumpportal.fun API
 *   3. Build N snipe-buy transactions (one per wallet) via the same API
 *   4. Package [createTx, buyTx1, buyTx2, buyTx3, tipTx] → sendJitoBundle()
 *   5. Return the new mint address + bundle confirmation
 *
 * Jito 5-slot constraint:
 *   Slot 1: create token tx
 *   Slot 2-4: up to 3 snipe-buy txs
 *   Slot 5: tip tx (built by jito.ts internally)
 *
 * pumpportal.fun API reference:
 *   POST /api/trade-local  — build swap/create transactions
 *   The API accepts action:"create" with metadata fields.
 */

import {
  Connection,
  Keypair,
  VersionedTransaction,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
  LAMPORTS_PER_SOL,
  PublicKey,
} from '@solana/web3.js';
import bs58 from 'bs58';
import fetch from 'node-fetch';
import * as fs from 'fs';
import chalk from 'chalk';
import { uploadPumpMetadata } from './pinataMetadata';
import { swapConfig } from '../swapConfig';
import { launchConfig } from './launchConfig';
import { sendJitoBundle, BundleResult } from '../jito';
import WalletWithNumber from '../wallet';

// ── Types ─────────────────────────────────────────────────────────────────────
export interface PumpfunLaunchResult {
  mintAddress: string;
  mintKeypair: Keypair;
  bundleResult: BundleResult;
  snipeWallets: WalletWithNumber[];
}

// ── IPFS metadata upload ──────────────────────────────────────────────────────
// Pump.fun discontinued its direct /api/ipfs upload endpoint. Use the current
// supported public-IPFS provider (Pinata); requires PINATA_JWT.
async function uploadMetadataToIPFS(): Promise<string> {
  let image: Buffer;
  let imageMime = 'image/png';
  if (launchConfig.TOKEN_IMAGE_PATH && fs.existsSync(launchConfig.TOKEN_IMAGE_PATH)) {
    image = fs.readFileSync(launchConfig.TOKEN_IMAGE_PATH);
    const ext = launchConfig.TOKEN_IMAGE_PATH.split('.').pop()?.toLowerCase();
    imageMime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' :
      ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/png';
  } else if (launchConfig.TOKEN_IMAGE_URI) {
    if (launchConfig.TOKEN_IMAGE_URI.startsWith('data:')) {
      const comma = launchConfig.TOKEN_IMAGE_URI.indexOf(',');
      if (comma < 0) throw new Error('Invalid image data URI');
      imageMime = launchConfig.TOKEN_IMAGE_URI.slice(5,comma).split(';')[0] || 'image/png';
      image = Buffer.from(launchConfig.TOKEN_IMAGE_URI.slice(comma+1),'base64');
    } else {
      const response = await fetch(launchConfig.TOKEN_IMAGE_URI);
      if (!response.ok) throw new Error('Token image fetch failed: '+response.status);
      image = Buffer.from(await response.arrayBuffer());
      imageMime = response.headers.get('content-type')?.split(';')[0] || 'image/png';
    }
  } else {
    throw new Error('No token image provided — set LAUNCH_TOKEN_IMAGE_PATH or LAUNCH_TOKEN_IMAGE_URI');
  }
  const metadataUri = await uploadPumpMetadata({
    name:launchConfig.TOKEN_NAME,
    symbol:launchConfig.TOKEN_SYMBOL,
    description:launchConfig.TOKEN_DESCRIPTION,
    image,imageMime,
    twitter:launchConfig.TOKEN_TWITTER,
    telegram:launchConfig.TOKEN_TELEGRAM,
    website:launchConfig.TOKEN_WEBSITE,
  });
  console.log(chalk.green('  Metadata uploaded to IPFS: '+metadataUri));
  return metadataUri;
}

// ── Build the create transaction ──────────────────────────────────────────────
// Generates a fresh mint keypair and builds the pump.fun create tx via pumpportal API.
async function buildCreateTx(
  adminKeypair: Keypair,
  mintKeypair: Keypair,
  metadataUri: string,
): Promise<VersionedTransaction> {
  const body: Record<string, string | number | { name: string; symbol: string; uri: string }> = {
    publicKey:        adminKeypair.publicKey.toBase58(),
    action:           'create',
    tokenMetadata:    {
      name:    launchConfig.TOKEN_NAME,
      symbol:  launchConfig.TOKEN_SYMBOL,
      uri:     metadataUri,
    },
    mint:             mintKeypair.publicKey.toBase58(),
    denominatedInSol: 'true',
    amount:           String(launchConfig.PUMPFUN_DEV_BUY_SOL),
    slippage:         swapConfig.SLIPPAGE_PERCENT,
    priorityFee:      swapConfig.PUMPSWAP_PRIORITY_FEE_SOL,
    pool:             'pump',
  };

  const response = await fetch(swapConfig.PUMPPORTAL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`PumpPortal create API ${response.status}: ${errText.slice(0, 400)}`);
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  const tx = VersionedTransaction.deserialize(bytes);
  // Never sign a third-party mint creation unless the only required keys are
  // the requested creator/fee payer and the exact newly generated mint.
  if (tx.message.header.numRequiredSignatures !== 2 ||
      !tx.message.staticAccountKeys[0]?.equals(adminKeypair.publicKey) ||
      !tx.message.staticAccountKeys[1]?.equals(mintKeypair.publicKey)) {
    throw new Error('PUMP_CREATE_TX_UNSAFE: unexpected signers or mint/fee payer');
  }
  tx.sign([adminKeypair, mintKeypair]);
  return tx;
}

// ── Build a snipe-buy transaction ─────────────────────────────────────────────
async function buildSnipeBuyTx(
  walletKeypair: Keypair,
  mintAddress: string,
  solAmount: number,
): Promise<VersionedTransaction> {
  const body: Record<string, string | number> = {
    publicKey:        walletKeypair.publicKey.toBase58(),
    action:           'buy',
    mint:             mintAddress,
    amount:           String(solAmount),
    denominatedInSol: 'true',
    slippage:         swapConfig.SLIPPAGE_PERCENT,
    priorityFee:      swapConfig.PUMPSWAP_PRIORITY_FEE_SOL,
    pool:             'pump',
  };

  const response = await fetch(swapConfig.PUMPPORTAL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`PumpPortal buy API ${response.status}: ${errText.slice(0, 400)}`);
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  const tx = VersionedTransaction.deserialize(bytes);
  tx.sign([walletKeypair]);
  return tx;
}

// ── Main launch function ──────────────────────────────────────────────────────
export async function launchPumpfun(
  adminWallet: WalletWithNumber,
  snipeWallets: WalletWithNumber[],
  connection: Connection,
): Promise<PumpfunLaunchResult> {
  const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));

  console.log(chalk.bold.white('\n╔══════════════════════════════════════════════════════════════╗'));
  console.log(chalk.bold.white('║  PUMP.FUN TOKEN LAUNCH — BUNDLED CREATE + SNIPE             ║'));
  console.log(chalk.bold.white('╚══════════════════════════════════════════════════════════════╝\n'));

  // ── DRY RUN interception ────────────────────────────────────────────────
  if (swapConfig.DRY_RUN) {
    console.log(chalk.gray('[DRY-RUN] Simulating pump.fun launch — no real transactions'));
    const fakeMintKeypair = Keypair.generate();
    const fakeMintAddress = fakeMintKeypair.publicKey.toBase58();

    console.log(chalk.green(`  [DRY-RUN] Token name:   ${launchConfig.TOKEN_NAME} (${launchConfig.TOKEN_SYMBOL})`));
    console.log(chalk.green(`  [DRY-RUN] Mint address: ${fakeMintAddress}`));
    console.log(chalk.green(`  [DRY-RUN] Dev buy:      ${launchConfig.PUMPFUN_DEV_BUY_SOL} SOL`));
    console.log(chalk.green(`  [DRY-RUN] Snipe wallets: ${snipeWallets.length} × ${launchConfig.SNIPE_SOL_PER_WALLET} SOL`));
    console.log(chalk.green(`  [DRY-RUN] Bundle:       [createTx + ${snipeWallets.length} buyTx + tipTx]`));
    console.log(chalk.green(`  [DRY-RUN] Status:       landed (simulated)`));

    return {
      mintAddress: fakeMintAddress,
      mintKeypair: fakeMintKeypair,
      bundleResult: { bundleId: `DRY_LAUNCH_${Date.now().toString(36)}`, status: 'landed' },
      snipeWallets,
    };
  }

  // ── Step 1: Upload metadata ─────────────────────────────────────────────
  console.log(chalk.cyan('  Step 1/4: Uploading metadata to IPFS...'));
  const metadataUri = await uploadMetadataToIPFS();

  // ── Launch fee (required) ───────────────────────────────────────────────
  if (swapConfig.LAUNCH_PLATFORM_FEE_SOL > 0 && swapConfig.PLATFORM_FEE_WALLET) {
    const feeLamports = Math.floor(swapConfig.LAUNCH_PLATFORM_FEE_SOL * LAMPORTS_PER_SOL);
    const feeTx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: adminKeypair.publicKey,
        toPubkey: new PublicKey(swapConfig.PLATFORM_FEE_WALLET),
        lamports: feeLamports,
      }),
    );
    try {
      await sendAndConfirmTransaction(connection, feeTx, [adminKeypair]);
    } catch (error) {
      throw new Error(`Launch fee transfer failed: ${(error as Error).message}`);
    }
  }

  // ── Step 2: Generate mint keypair ───────────────────────────────────────
  const mintKeypair = Keypair.generate();
  const mintAddress = mintKeypair.publicKey.toBase58();
  console.log(chalk.cyan(`  Step 2/4: Mint keypair generated — ${mintAddress}`));

  // ── Step 3: Build transactions ──────────────────────────────────────────
  console.log(chalk.cyan('  Step 3/4: Building bundled transactions...'));

  const createTx = await buildCreateTx(adminKeypair, mintKeypair, metadataUri);
  console.log(chalk.green('    ✓ Create tx built'));

  const snipeTxs: VersionedTransaction[] = [];
  for (let i = 0; i < snipeWallets.length; i++) {
    const walletKeypair = Keypair.fromSecretKey(bs58.decode(snipeWallets[i].privateKey));
    const tx = await buildSnipeBuyTx(walletKeypair, mintAddress, launchConfig.SNIPE_SOL_PER_WALLET);
    snipeTxs.push(tx);
    console.log(chalk.green(`    ✓ Snipe buy tx #${i + 1} built (W${snipeWallets[i].number}: ${launchConfig.SNIPE_SOL_PER_WALLET} SOL)`));
  }

  // Validate Jito slot limit: 1 create + N buys <= 4 (slot 5 = tip)
  const bundleTxs = [createTx, ...snipeTxs];
  if (bundleTxs.length > 4) {
    throw new Error(
      `Launch bundle has ${bundleTxs.length} txs but max is 4 (Jito slot 5 = tip). ` +
      `Reduce LAUNCH_SNIPE_WALLET_COUNT to ${4 - 1}.`
    );
  }

  // ── Step 4: Send Jito bundle ────────────────────────────────────────────
  console.log(chalk.cyan(`  Step 4/4: Sending Jito bundle [${bundleTxs.length} txs + tip]...`));

  // Override Jito tip for launch (may be higher than normal trading tip)
  const originalTip = swapConfig.JITO_TIP_LAMPORTS;
  (swapConfig as any).JITO_TIP_LAMPORTS = launchConfig.LAUNCH_TIP_LAMPORTS;

  let bundleResult: BundleResult;
  try {
    bundleResult = await sendJitoBundle(bundleTxs, connection, adminKeypair);
  } finally {
    // Restore original tip
    (swapConfig as any).JITO_TIP_LAMPORTS = originalTip;
  }

  // ── Report result ───────────────────────────────────────────────────────
  if (bundleResult.status === 'landed') {
    console.log(chalk.bold.green('\n  ✓ LAUNCH BUNDLE LANDED'));
    console.log(chalk.green(`    Bundle ID: ${bundleResult.bundleId}`));
    console.log(chalk.green(`    Mint:      ${mintAddress}`));
    console.log(chalk.green(`    Token:     ${launchConfig.TOKEN_NAME} (${launchConfig.TOKEN_SYMBOL})`));
    console.log(chalk.green(`    Dev buy:   ${launchConfig.PUMPFUN_DEV_BUY_SOL} SOL`));
    console.log(chalk.green(`    Sniped:    ${snipeWallets.length} wallets × ${launchConfig.SNIPE_SOL_PER_WALLET} SOL`));
  } else {
    console.log(chalk.red(`\n  ✗ LAUNCH BUNDLE ${bundleResult.status.toUpperCase()}`));
    console.log(chalk.red(`    Bundle ID: ${bundleResult.bundleId}`));
    console.log(chalk.yellow('    The create tx may or may not have landed. Check on-chain.'));
  }

  return {
    mintAddress,
    mintKeypair,
    bundleResult,
    snipeWallets,
  };
}
