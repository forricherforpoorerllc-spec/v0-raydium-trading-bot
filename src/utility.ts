import {
  Connection, PublicKey, Keypair, Transaction, SystemProgram, sendAndConfirmTransaction, LAMPORTS_PER_SOL
} from '@solana/web3.js';
import {
  createTransferCheckedInstruction, createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync, getAccount,
} from '@solana/spl-token';
import { format } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import * as fs from 'fs';
import * as path from 'path';
import { swapConfig } from './swapConfig';
import chalk from 'chalk';
import WalletWithNumber from './wallet';
import bs58 from 'bs58';
import { submitCustodyTransfer } from './custodySettlement';
import { resolveTokenProgram, readTokenCustodySnapshot } from './walletTokenCustody';
import Decimal from 'decimal.js';
import { encrypt, decrypt, isEncryptionEnabled } from './sessionEncryption';
import { getSimSolBalance, setSimSolBalance, getSimTokenBalance, setSimTokenBalance } from './RaydiumSwap';

const { SESSION_DIR } = swapConfig;

export function formatTimestampToEST(date: Date): string {
  const timeZone = 'America/New_York';
  const zonedDate = toZonedTime(date, timeZone);
  return format(zonedDate, 'MM.dd.yyyy_hh.mm.ssaaa');
}

export async function getSolBalance(wallet: WalletWithNumber, connection: Connection): Promise<number> {
  const keypair = Keypair.fromSecretKey(bs58.decode(wallet.privateKey));
  if (swapConfig.DRY_RUN) {
    return getSimSolBalance(keypair.publicKey.toBase58());
  }
  const balance = await connection.getBalance(keypair.publicKey);
  return balance / 1e9; // Convert lamports to SOL
}

export async function sendSol(fromWallet: WalletWithNumber, toPublicKey: PublicKey, amountSol: number, connection: Connection) {
  if (!Number.isFinite(amountSol) || amountSol <= 0) {
    throw new Error('SOL transfer amount must be positive and finite');
  }
  const lamports = Math.floor(amountSol * LAMPORTS_PER_SOL);
  if (!Number.isSafeInteger(lamports) || lamports <= 0) {
    throw new Error('SOL transfer amount is below one lamport or exceeds the safe integer limit');
  }
  if (swapConfig.DRY_RUN) {
    const fromPubkey = Keypair.fromSecretKey(bs58.decode(fromWallet.privateKey)).publicKey.toBase58();
    const toPubkey = toPublicKey.toBase58();
    const sendAmount = lamports / LAMPORTS_PER_SOL;
    const available = getSimSolBalance(fromPubkey);
    if (!Number.isFinite(available) || available + 1e-12 < sendAmount) {
      throw new Error('Insufficient simulated SOL balance; no funds transferred');
    }
    setSimSolBalance(fromPubkey, available - sendAmount);
    setSimSolBalance(toPubkey, getSimSolBalance(toPubkey) + sendAmount);
    const fakeSig = `DRY_SOL_${Date.now().toString(36).toUpperCase()}`;
    console.log(chalk.yellow(`[DRY-RUN] SOL transfer ${amountSol.toFixed(6)} SOL  ${fromPubkey.slice(0,8)}…→${toPubkey.slice(0,8)}…  sig=${fakeSig}`));
    return fakeSig;
  }
  const fromKeypair = Keypair.fromSecretKey(bs58.decode(fromWallet.privateKey));
  const transaction = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: fromKeypair.publicKey,
      toPubkey: toPublicKey,
      lamports,
    }),
  );
  // Use signature-based confirmation; an uncertain result is NOT a retryable failure.
  const signature = await submitCustodyTransfer(connection, transaction, fromKeypair);
  console.log(chalk.yellow(`Sent ${chalk.white(amountSol)} SOL from ${chalk.gray(fromKeypair.publicKey.toBase58())} to ${chalk.gray(toPublicKey.toBase58())}, tx hash: ${chalk.gray(signature)}`));
  return signature;
}

async function retrySaveSession(fileName: string, sessionData: object, retries: number, delay: number): Promise<boolean> {
  for (let i = 0; i < retries; i++) {
    try {
      const tmpFile = `${fileName}.tmp`;
      await fs.promises.writeFile(tmpFile, JSON.stringify(sessionData, null, 2));
      await fs.promises.rename(tmpFile, fileName);
      try { await fs.promises.chmod(fileName, 0o600); } catch { /* best-effort */ }
      const savedData = JSON.parse(await fs.promises.readFile(fileName, 'utf-8'));
      if (JSON.stringify(savedData) === JSON.stringify(sessionData)) {
        return true;
      }
      throw new Error('Session verification failed');
    } catch (error) {
      console.log(chalk.red(`Failed to save session (attempt ${i + 1}): ${error.message}`));
      if (i < retries - 1) {
        await new Promise(resolve => setTimeout(resolve, delay));
      } else {
        return false;
      }
    }
  }
  return false;
}

function updateEnvFile(adminWallet: WalletWithNumber, newWallets: WalletWithNumber[], tokenAddress: string) {
  try {
    // NEVER rewrite .env here. A previous implementation replaced it with just
    // RPC_URL and TOKEN_ADDRESS, permanently discarding the encryption key,
    // RPC fallbacks, and other settings required to recover saved wallet keys.
    // Set only the in-memory values needed by the current process.
    // ── Update process.env in-memory so loadTradingConfig() sees fresh keys
    // ── without requiring a process restart.
    process.env.ADMIN_WALLET_PRIVATE_KEY = adminWallet.privateKey;
    process.env.TOKEN_ADDRESS = tokenAddress;

    // Clear any old WALLET_PRIVATE_KEY_N entries first
    let i = 1;
    while (process.env[`WALLET_PRIVATE_KEY_${i}`]) {
      delete process.env[`WALLET_PRIVATE_KEY_${i}`];
      i++;
    }
    newWallets.forEach((wallet, index) => {
      process.env[`WALLET_PRIVATE_KEY_${index + 1}`] = wallet.privateKey;
    });

  } catch (error) {
    console.error(`Failed to update environment file: ${error.message}`);
  }
}

export async function saveSession(
  adminWallet: WalletWithNumber,
  allWallets: WalletWithNumber[],
  sessionDir: string,
  tokenName: string,
  timestamp: string,
  tokenAddress: string,
  poolKeys: any,
  currentSessionFileName: string
): Promise<boolean> {
  console.log(chalk.blue(`Saving session to ${sessionDir}`));
  if (!swapConfig.DRY_RUN && !isEncryptionEnabled()) {
    throw new Error('SESSION_ENCRYPTION_KEY is required before saving funded wallet keys');
  }

  const sessionData = {
    admin: {
      number: adminWallet.number,
      address: adminWallet.publicKey,
      privateKey: encrypt(adminWallet.privateKey),
    },
    wallets: allWallets.map(wallet => ({
      number: wallet.number,
      address: wallet.publicKey,
      privateKey: encrypt(wallet.privateKey)
    })),
    tokenAddress,
    poolKeys,
    tokenName,
    timestamp: formatTimestampToEST(new Date(timestamp))
  };

  const fileName = path.join(sessionDir, currentSessionFileName);
  const retries = 20;
  const delay = 500; // 1 second

  const success = await retrySaveSession(fileName, sessionData, retries, delay);
  if (success) {
    console.log(chalk.green('Session saved successfully.'));
    updateEnvFile(adminWallet, allWallets, tokenAddress);
  } else {
    console.log(chalk.red('Failed to save session after multiple attempts.'));
  }
  return success;
}

async function retryAppendWalletsToSession(sessionFilePath: string, sessionData: object, retries: number, delay: number): Promise<boolean> {
  for (let i = 0; i < retries; i++) {
    try {
      const tmpFile = `${sessionFilePath}.tmp`;
      await fs.promises.writeFile(tmpFile, JSON.stringify(sessionData, null, 2));
      await fs.promises.rename(tmpFile, sessionFilePath);
      try { await fs.promises.chmod(sessionFilePath, 0o600); } catch { /* best-effort */ }
      const savedData = JSON.parse(await fs.promises.readFile(sessionFilePath, 'utf-8'));
      if (JSON.stringify(savedData) === JSON.stringify(sessionData)) {
        return true;
      }
      throw new Error('Session verification failed');
    } catch (error) {
      console.log(chalk.red(`Failed to append wallets to session (attempt ${i + 1}): ${error.message}`));
      if (i < retries - 1) {
        await new Promise(resolve => setTimeout(resolve, delay));
      } else {
        return false;
      }
    }
  }
  return false;
}

export async function appendWalletsToSession(
  newWallets: WalletWithNumber[],
  sessionFilePath: string,
  persistentHolderWallets: WalletWithNumber[] = []
): Promise<boolean> {
  console.log(chalk.blue(`Appending wallets to session file: ${sessionFilePath}`));

  if (!swapConfig.DRY_RUN && !isEncryptionEnabled()) {
    throw new Error('SESSION_ENCRYPTION_KEY is required before rotating funded wallet keys');
  }
  try {
    const sessionData = JSON.parse(await fs.promises.readFile(sessionFilePath, 'utf-8'));

    const newWalletData = newWallets.map(wallet => ({
      number: wallet.number,
      address: wallet.publicKey,
      privateKey: encrypt(wallet.privateKey),
      generationTimestamp: wallet.generationTimestamp || new Date().toISOString() // Handle optional generationTimestamp
    }));
    // Preserve old keys even if collection timed out or was only partial.
    // Never assume that a missing success receipt means the wallet is empty.
    // Archived wallets are not active trade wallets, but remain recoverable.
    const previousWallets: any[] = Array.isArray(sessionData.wallets) ? sessionData.wallets : [];
    const archivedWallets: any[] = Array.isArray(sessionData.archivedWallets) ? sessionData.archivedWallets : [];
    const archivedIds = new Set(archivedWallets.map(w => w.address));
    const newIds = new Set(newWalletData.map(w => w.address));
    for (const old of previousWallets) {
      if (old.address && !newIds.has(old.address) && !archivedIds.has(old.address)) {
        archivedWallets.push({ ...old, archivedAt: new Date().toISOString() });
        archivedIds.add(old.address);
      }
    }
    sessionData.archivedWallets = archivedWallets;
    sessionData.wallets = newWalletData;

    // ── INCREASE_HOLDERS: accumulate retired wallets that still hold token dust ──
    // These wallets are never traded again but must be persisted so their keys
    // remain recoverable. We append rather than replace so the list grows each lap —
    // each entry is a permanent on-chain holder created by this strategy.
    if (persistentHolderWallets.length > 0) {
      const existingHolders: any[] = Array.isArray(sessionData.holderWallets) ? sessionData.holderWallets : [];
      const retiredAt = new Date().toISOString();
      const newHolderData = persistentHolderWallets.map(wallet => ({
        number: wallet.number,
        address: wallet.publicKey,
        privateKey: encrypt(wallet.privateKey),
        retiredAt,
      }));
      sessionData.holderWallets = [...existingHolders, ...newHolderData];
      console.log(chalk.gray(`  [Holders] Persisted ${newHolderData.length} retired holder wallets (total: ${sessionData.holderWallets.length})`));
    }

    const retries = 20;
    const delay = 500; // 1 second
    const success = await retryAppendWalletsToSession(sessionFilePath, sessionData, retries, delay);
    if (success) {
      // Decrypt admin key before passing to updateEnvFile — sessionData.admin.privateKey
      // is the AES-encrypted string from the JSON file, not plaintext.
      const adminWalletForEnv = WalletWithNumber.fromPrivateKey(
        decrypt(sessionData.admin.privateKey),
        sessionData.admin.number ?? 0
      );
      updateEnvFile(adminWalletForEnv, newWallets, sessionData.tokenAddress);
    } else {
      console.log(chalk.red('Failed to append wallets to session after multiple attempts.'));
    }
    return success;
  } catch (error) {
    console.log(chalk.red(`Failed to append wallets to session: ${error.message}`));
    return false;
  }
}

export interface SessionData {
  admin: {
    number: number;
    address: string;
    privateKey: string;
  };
  wallets: Array<{
    number: number;
    address: string;
    privateKey: string;
    generationTimestamp?: string; // Add generationTimestamp to the interface
  }>;
  tokenAddress: string;
  poolKeys: any;
  tokenName: string;
  timestamp: string;
}
/**
 * Initializes a WalletWithNumber instance using an existing private key.
 * @param {string} privateKey - The private key in base58 format.
 * @param {number} number - The wallet number.
 * @returns {WalletWithNumber} - The initialized WalletWithNumber instance.
 */
export function createWalletWithNumber(privateKey: string, number: number): WalletWithNumber {
  return WalletWithNumber.fromPrivateKey(privateKey, number);
}

export async function loadSession(sessionFile: string): Promise<SessionData | null> {
  console.log(chalk.cyan(`Loading session from ${SESSION_DIR}`));
  try {
    const fileName = path.join(SESSION_DIR, sessionFile);
    const sessionData = JSON.parse(await fs.promises.readFile(fileName, 'utf-8'));

    const adminWallet = createWalletWithNumber(decrypt(sessionData.admin.privateKey), sessionData.admin.number);

    const wallets = sessionData.wallets.map((wallet: any) =>
      createWalletWithNumber(decrypt(wallet.privateKey), wallet.number)
    );

    console.log(chalk.cyan(`Admin Wallet Public Key: ${chalk.white(adminWallet.publicKey)}`));
    wallets.forEach(wallet => {
      console.log(chalk.cyan(`Wallet Public Key: ${chalk.white(wallet.publicKey)}`));
    });

    const timestamps = wallets.map(wallet => new Date(wallet.generationTimestamp).getTime());
    const latestGenerationTimestamp = timestamps.length > 0 ? Math.max(...timestamps) : null;

    const newWallets = latestGenerationTimestamp
      ? wallets.filter(wallet => new Date(wallet.generationTimestamp).getTime() === latestGenerationTimestamp)
      : wallets;

    console.log(chalk.green('Session loaded successfully'));
    updateEnvFile(adminWallet, newWallets, sessionData.tokenAddress);
    return {
      admin: {
        number: adminWallet.number,
        address: adminWallet.publicKey,
        privateKey: adminWallet.privateKey,
      },
      wallets: wallets.map(wallet => ({
        number: wallet.number,
        address: wallet.publicKey,
        privateKey: wallet.privateKey,
        generationTimestamp: wallet.generationTimestamp
      })),
      tokenAddress: sessionData.tokenAddress,
      poolKeys: sessionData.poolKeys,
      tokenName: sessionData.tokenName,
      timestamp: sessionData.timestamp
    };
  } catch (error) {
    console.log(chalk.red(`Failed to load session, starting a new session instead: ${error.message}`));
    return null;
  }
}

export function buildRandomizedSolDistribution(totalAmount: number, walletCount: number, jitterPercent: number): number[] {
  if (walletCount <= 0) return [];
  if (totalAmount <= 0) return Array.from({ length: walletCount }, () => 0);

  const evenShare = totalAmount / walletCount;
  const jitterFrac = Math.max(0, jitterPercent) / 100;

  if (jitterFrac === 0) {
    return Array.from({ length: walletCount }, () => evenShare);
  }

  const rawAmounts = Array.from(
    { length: walletCount },
    () => evenShare * (1 + (Math.random() * 2 - 1) * jitterFrac)
  );
  const rawSum = rawAmounts.reduce((sum, amount) => sum + amount, 0);

  return rawAmounts.map(amount => (amount / rawSum) * totalAmount);
}

export async function distributeSol(adminWallet: WalletWithNumber, newWallets: WalletWithNumber[], totalAmount: number, connection: Connection) {
  if (!Number.isFinite(totalAmount) || totalAmount <= 0 || newWallets.length === 0) {
    throw new Error('Distribution requires a positive finite SOL amount and at least one destination wallet');
  }
  const totalLamports = Math.floor(totalAmount * LAMPORTS_PER_SOL);
  if (!Number.isSafeInteger(totalLamports) || totalLamports <= 0) {
    throw new Error('Distribution amount must be a safe positive lamport value');
  }
  console.log(chalk.yellow(`Distributing ${totalAmount.toFixed(6)} SOL to ${newWallets.length} wallets`));

  const feeBps = swapConfig.PLATFORM_FEE_BPS;
  const feeWallet = swapConfig.PLATFORM_FEE_WALLET;
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps >= 10000) {
    throw new Error('Invalid platform fee basis points');
  }
  const feeLamports = feeBps > 0 && feeWallet ? Math.floor(totalLamports * feeBps / 10_000) : 0;
  const feeAmount = feeLamports / LAMPORTS_PER_SOL;
  const distributionAmount = (totalLamports - feeLamports) / LAMPORTS_PER_SOL;
  // Reject unfundable distributions before sending any fee or wallet transfer.
  // Reserve an additional fee margin; real RPC prices can change.
  const availableLamports = swapConfig.DRY_RUN
    ? Math.floor(getSimSolBalance(adminWallet.publicKey) * LAMPORTS_PER_SOL)
    : await connection.getBalance(new PublicKey(adminWallet.publicKey));
  const safetyReserveLamports = swapConfig.DRY_RUN ? 0 : (newWallets.length + (feeLamports > 0 ? 1 : 0)) * 50_000;
  if (availableLamports < totalLamports + safetyReserveLamports) {
    throw new Error('Insufficient admin SOL to fund distribution amount plus fee reserve');
  }
  // ─────────────────────────────────────────────────────────────────────────

  const walletAmounts = buildRandomizedSolDistribution(
    distributionAmount,
    newWallets.length,
    swapConfig.DIST_JITTER_PERCENT
  );

  // ── Per-wallet minimum floor ───────────────────────────────────────────────
  // Any wallet that would receive less than RENT_EXEMPT_SWAP_FEE can't trade.
  // Consolidate their allocation back into the remaining wallets to keep the
  // total intact rather than leaving dust with unfundable wallets.
  const minPerWallet = swapConfig.RENT_EXEMPT_SWAP_FEE; // 0.002 SOL
  const fundableIndexes = walletAmounts
    .map((amt, i) => ({ amt, i }))
    .filter(({ amt }) => amt >= minPerWallet)
    .map(({ i }) => i);

  if (fundableIndexes.length === 0) {
    console.log(chalk.red(`  [distributeSol] Total ${distributionAmount.toFixed(6)} SOL is too small to fund any wallet above ${minPerWallet} SOL floor — skipping distribution`));
    return { successWallets: [] };
  }

  // If some wallets fell below the floor, redistribute their share evenly
  // among the fundable wallets so no SOL is wasted.
  if (fundableIndexes.length < newWallets.length) {
    const droppedTotal = walletAmounts
      .filter((_, i) => !fundableIndexes.includes(i))
      .reduce((s, a) => s + a, 0);
    const bonusEach = droppedTotal / fundableIndexes.length;
    fundableIndexes.forEach(i => { walletAmounts[i] += bonusEach; });
    console.log(chalk.yellow(`  [distributeSol] ${newWallets.length - fundableIndexes.length} wallet(s) dropped (below ${minPerWallet} SOL floor) — their share redistributed to ${fundableIndexes.length} fundable wallets`));
  }

  const fundableWallets = fundableIndexes.map(i => newWallets[i]);
  const fundableAmounts = fundableIndexes.map(i => walletAmounts[i]);

  const successWallets: WalletWithNumber[] = [];
  let totalSuccessfullySent = 0;

  const distributeTasks = fundableWallets.map(async (wallet, index) => {
    const amountForWallet = fundableAmounts[index];
    await new Promise(resolve => setTimeout(resolve, index * 700)); // 700ms stagger
    try {
      const signature = await sendSol(adminWallet, new PublicKey(wallet.publicKey), amountForWallet, connection);
      console.log(chalk.yellow(`Distributed ${chalk.white(amountForWallet.toFixed(6))} SOL to wallet ${chalk.gray(wallet.publicKey)}, tx hash: ${chalk.gray(signature)}`));
      successWallets.push(wallet);
      totalSuccessfullySent += amountForWallet;
    } catch (error) {
      console.log(chalk.red(`Failed to distribute SOL to wallet ${wallet.publicKey}`), error);
    }
  });

  await Promise.all(distributeTasks);

  // Charge no fee when every wallet payment fails. On partial success,
  // charge proportionally to the SOL actually distributed.
  if (feeLamports > 0 && feeWallet && successWallets.length > 0) {
    const grossFunded = totalSuccessfullySent / (1 - feeBps / 10000);
    const actualFeeLamports = Math.min(feeLamports, Math.floor(grossFunded * LAMPORTS_PER_SOL * feeBps / 10000));
    if (actualFeeLamports > 0) {
      try {
        await sendSol(adminWallet, new PublicKey(feeWallet), actualFeeLamports / LAMPORTS_PER_SOL, connection);
      } catch (error) {
        throw new Error(`Platform fee settlement failed after ${successWallets.length} wallet(s) were funded; reconcile before retry: ${(error as Error).message}`);
      }
    }
  }
  return { successWallets };
}

export async function getOrCreateAssociatedTokenAccount(
  connection: Connection,
  adminWallet: WalletWithNumber,
  wallet: WalletWithNumber,
  mint: PublicKey
): Promise<PublicKey> {
  const owner = new PublicKey(wallet.publicKey);
  const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));
  const programId = await resolveTokenProgram(connection, mint);
  const associatedTokenAddress = getAssociatedTokenAddressSync(mint, owner, false, programId);
  let info = await connection.getAccountInfo(associatedTokenAddress, 'confirmed');
  if (!info) {
    const transaction = new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(
        adminKeypair.publicKey, associatedTokenAddress, owner, mint, programId,
      ),
    );
    const signature = await submitCustodyTransfer(connection, transaction, adminKeypair);
    console.log(chalk.green(`Created token account for ${wallet.publicKey}, mint ${mint.toBase58()}: ${signature}`));
    info = await connection.getAccountInfo(associatedTokenAddress, 'confirmed');
    if (!info) throw new Error('Token account creation was confirmed but account is missing');
  }
  if (!info.owner.equals(programId)) throw new Error('ATA owned by unexpected token program');
  const verified = await getAccount(connection, associatedTokenAddress, 'confirmed', programId);
  if (!verified.owner.equals(owner) || !verified.mint.equals(mint)) {
    throw new Error('ATA owner/mint mismatch; refusing token custody transfer');
  }
  if (verified.isFrozen) throw new Error('ATA frozen; cannot transfer tokens');
  return associatedTokenAddress;
}

export async function distributeTokens(
  adminWallet: WalletWithNumber,
  fromTokenAccountPubkey: PublicKey,
  wallets: WalletWithNumber[],
  mintPubkey: PublicKey,
  totalAmount: number,
  decimals: number,
  connection: Connection
) {
  if (!Number.isFinite(totalAmount) || totalAmount <= 0 || wallets.length === 0) {
    throw new Error('Token distribution requires a positive finite amount and recipient wallets');
  }
  console.log(chalk.yellow(`Distributing ${totalAmount} tokens to ${wallets.length} wallets`));

  // ── DRY_RUN: update sim state in-memory, no real SPL transfers ───────────
  if (swapConfig.DRY_RUN) {
    const adminPubkey = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey)).publicKey.toBase58();
    const mint = mintPubkey.toBase58();
    const available = getSimTokenBalance(adminPubkey, mint);
    if (!Number.isFinite(available) || available + 1e-12 < totalAmount) {
      throw new Error('Insufficient simulated token balance; no tokens distributed');
    }
    const tokensEach = totalAmount / wallets.length;
    for (const wallet of wallets) {
      const wPubkey = Keypair.fromSecretKey(bs58.decode(wallet.privateKey)).publicKey.toBase58();
      setSimTokenBalance(wPubkey, mint, getSimTokenBalance(wPubkey, mint) + tokensEach);
      setSimTokenBalance(adminPubkey, mint, getSimTokenBalance(adminPubkey, mint) - tokensEach);
      console.log(chalk.cyan(`[DRY-RUN] Token dist ${tokensEach.toFixed(0)} tokens → ${wPubkey.slice(0,8)}…`));
    }
    return;
  }
  // ─────────────────────────────────────────────────────────────────────────

  const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));
  const snapshot = await readTokenCustodySnapshot(connection, adminKeypair.publicKey, mintPubkey);
  if (decimals !== snapshot.decimals) {
    throw new Error(`Token decimals mismatch: requested ${decimals}, mint reports ${snapshot.decimals}`);
  }
  const baseAmount = new Decimal(totalAmount.toString())
    .mul(new Decimal(10).pow(snapshot.decimals)).floor();
  if (!baseAmount.isFinite() || !baseAmount.isPositive()) {
    throw new Error('Token distribution amount is smaller than one base unit');
  }
  const totalUnits = BigInt(baseAmount.toFixed(0));
  if (snapshot.totalAmount < totalUnits) {
    throw new Error('Admin wallet insufficient aggregate token balance for distribution');
  }
  const unitsPerWallet = totalUnits / BigInt(wallets.length);
  if (unitsPerWallet <= 0n) {
    throw new Error('Token distribution too small to fund each recipient by one base unit');
  }
  const totalToSend = unitsPerWallet * BigInt(wallets.length);
  const sources = snapshot.accounts.filter(a => a.amount > 0n && !a.isFrozen)
    .map(a => ({ address: a.address, remaining: a.amount }));
  if (sources.reduce((sum, a) => sum + a.remaining, 0n) < totalToSend) {
    throw new Error('Insufficient transferable tokens; one or more token accounts may be frozen');
  }

  let sentUnits = 0n;
  // Process sequentially, so multiple recipients never race to spend the same
  // token account. Every receipt must confirm before the next transfer.
  for (const wallet of wallets) {
    const dest = await getOrCreateAssociatedTokenAccount(connection, adminWallet, wallet, mintPubkey);
    let remainingForRecipient = unitsPerWallet;
    for (const source of sources) {
      if (remainingForRecipient === 0n) break;
      if (source.remaining === 0n) continue;
      const units = source.remaining < remainingForRecipient ? source.remaining : remainingForRecipient;
      const transaction = new Transaction().add(
        createTransferCheckedInstruction(
          source.address, mintPubkey, dest, adminKeypair.publicKey,
          units, snapshot.decimals, [], snapshot.programId,
        ),
      );
      const signature = await submitCustodyTransfer(connection, transaction, adminKeypair);
      source.remaining -= units;
      remainingForRecipient -= units;
      sentUnits += units;
      console.log(chalk.cyan(`Distributed ${units.toString()} base token units to ${wallet.publicKey}: ${signature}`));
    }
    if (remainingForRecipient !== 0n) {
      throw new Error('Token distribution incomplete: insufficient verified source accounts');
    }
  }

  const after = await readTokenCustodySnapshot(connection, adminKeypair.publicKey, mintPubkey);
  if (after.totalAmount !== snapshot.totalAmount - sentUnits) {
    throw new Error('Token distribution reconciliation mismatch; stop before further funding');
  }
  console.log(chalk.green(`Successfully distributed ${sentUnits.toString()} base token units to ${wallets.length} wallets`));
}
