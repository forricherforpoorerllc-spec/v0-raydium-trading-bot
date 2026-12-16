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
import { planExactSolDistribution } from './rotationFunding';
import {runBoundedFailClosed,retryReadOnlyRpc,assertCompleteBatch,sleep,MAX_CUSTODY_CONCURRENCY} from './boundedCustodyBatch';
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

export async function sendSol(fromWallet: WalletWithNumber, toPublicKey: PublicKey, amountSol: number, connection: Connection, exactLamports?: number, purpose?: string) {
  if (!Number.isFinite(amountSol) || amountSol <= 0) {
    throw new Error('SOL transfer amount must be positive and finite');
  }
  // Preserve exact lamports: converting integer allocations through floats
  // can lose a lamport and undermine balance conservation checks.
  const lamports = exactLamports === undefined ? Math.floor(amountSol * LAMPORTS_PER_SOL) : exactLamports;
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
  const signature = await submitCustodyTransfer(connection, transaction, fromKeypair, [], purpose ? {purpose} : {});
  console.log(chalk.yellow(`Sent ${chalk.white(amountSol)} SOL from ${chalk.gray(fromKeypair.publicKey.toBase58())} to ${chalk.gray(toPublicKey.toBase58())}, tx hash: ${chalk.gray(signature)}`));
  return signature;
}

async function retrySaveSession(fileName: string, sessionData: object, retries: number, delay: number): Promise<boolean> {
  for (let i = 0; i < retries; i++) {
    try {
      // Initial/CLI wallet records are custody-critical too: fsync file
      // bytes AND the directory entry before reporting successful save.
      await fs.promises.mkdir(path.dirname(fileName),{recursive:true,mode:0o700});
      const tmpFile = fileName+'.'+process.pid+'.'+Date.now()+'.tmp';
      await fs.promises.writeFile(tmpFile,JSON.stringify(sessionData,null,2),{mode:0o600});
      const fd=await fs.promises.open(tmpFile,'r');
      try { await fd.sync(); } finally { await fd.close(); }
      await fs.promises.rename(tmpFile,fileName);
      const dirFd=await fs.promises.open(path.dirname(fileName),'r');
      try { await dirFd.sync(); } finally { await dirFd.close(); }
      await fs.promises.chmod(fileName,0o600);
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
      // Fsync encrypted wallet records and their containing directory before
      // permitting any funding transaction. A rename alone is not durable.
      const tmpFile = `${sessionFilePath}.${process.pid}.${Date.now()}.tmp`;
      await fs.promises.writeFile(tmpFile, JSON.stringify(sessionData, null, 2), {mode: 0o600});
      const handle = await fs.promises.open(tmpFile, 'r');
      try { await handle.sync(); } finally { await handle.close(); }
      await fs.promises.rename(tmpFile, sessionFilePath);
      const dir = await fs.promises.open(path.dirname(sessionFilePath), 'r');
      try { await dir.sync(); } finally { await dir.close(); }
      await fs.promises.chmod(sessionFilePath, 0o600);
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
    // Never overwrite an older prepared/partially funded generation: doing
    // so hides its incomplete custody handoff even when old keys are archived.
    if (sessionData.rotation?.stage && sessionData.rotation.stage !== 'complete') {
      throw new Error('ROTATION_PREVIOUS_GENERATION_UNRESOLVED');
    }

    const newWalletData = newWallets.map(wallet => ({
      number: wallet.number,
      address: wallet.publicKey,
      privateKey: encrypt(wallet.privateKey),
      keyOrigin: 'server_generated', // WalletWithNumber was freshly generated by this worker.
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
    // Durable recovery checkpoint. If the process crashes after the file is
    // replaced but before funding/token distribution, restart is blocked.
    sessionData.rotation = {
      stage: 'prepared',
      addresses: newWalletData.map(w => w.address),
      updatedAt: new Date().toISOString(),
    };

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
        keyOrigin: previousWallets.find(w=>w.address===wallet.publicKey)?.keyOrigin ||
          archivedWallets.find(w=>w.address===wallet.publicKey)?.keyOrigin || 'legacy_unknown',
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

/**
 * Update the wallet-rotation checkpoint only after every corresponding
 * signed transfer has confirmed. An unexpected stage/address is fail-closed.
 */
export async function advanceWalletRotationStage(
  sessionFilePath: string,
  expectedAddresses: string[],
  expectedStage: 'prepared' | 'sol-funded',
  nextStage: 'sol-funded' | 'complete',
): Promise<void> {
  if ((expectedStage === 'prepared' && nextStage !== 'sol-funded') ||
      (expectedStage === 'sol-funded' && nextStage !== 'complete')) {
    throw new Error('ROTATION_INVALID_STAGE_TRANSITION');
  }
  const state = JSON.parse(await fs.promises.readFile(sessionFilePath,'utf8'));
  const rotation = state?.rotation;
  if (!rotation || rotation.stage !== expectedStage ||
      !Array.isArray(rotation.addresses) ||
      rotation.addresses.length !== expectedAddresses.length ||
      rotation.addresses.some((address: string, i: number) => address !== expectedAddresses[i]) ||
      !Array.isArray(state.wallets) ||
      state.wallets.length !== expectedAddresses.length ||
      state.wallets.some((w: any, i: number) => w.address !== expectedAddresses[i])) {
    throw new Error('ROTATION_CHECKPOINT_MISMATCH: halt and inspect encrypted recovery file');
  }
  rotation.stage = nextStage;
  rotation.updatedAt = new Date().toISOString();
  if (!await retryAppendWalletsToSession(sessionFilePath,state,3,100)) {
    throw new Error('ROTATION_CHECKPOINT_WRITE_FAILED: stop before next transfer');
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


/** Load ALL known generations for manual recovery, even during an incomplete rotation.
 * No mutation or network access; caller must reconcile receipts and fence active PIDs.
 */
export async function loadSessionForRecovery(
  sessionFile: string,
  directory: string = SESSION_DIR,
): Promise<{admin: WalletWithNumber; wallets: WalletWithNumber[]; rotationStage: string | null}> {
  if (path.basename(sessionFile) !== sessionFile ||
      !/^[a-zA-Z0-9_.-]+_session\.json$/.test(sessionFile)) {
    throw new Error('CUSTODY_RECOVERY_INVALID_SESSION_FILENAME');
  }
  const record: any = JSON.parse(await fs.promises.readFile(path.join(directory,sessionFile),'utf8'));
  if (!record?.admin?.address || !record.admin.privateKey) {
    throw new Error('CUSTODY_RECOVERY_MISSING_ADMIN_KEY');
  }
  const admin = WalletWithNumber.fromPrivateKey(decrypt(record.admin.privateKey),record.admin.number??0);
  if (admin.publicKey !== record.admin.address) throw new Error('CUSTODY_RECOVERY_ADMIN_KEY_MISMATCH');
  const unique = new Map<string,WalletWithNumber>();
  for (const field of ['wallets','archivedWallets','holderWallets'] as const) {
    if (record[field] !== undefined && !Array.isArray(record[field])) {
      throw new Error('CUSTODY_RECOVERY_CORRUPT_INVENTORY: '+field);
    }
    for (const saved of record[field]??[]) {
      if (!saved?.address || !saved.privateKey) {
        throw new Error('CUSTODY_RECOVERY_MISSING_WALLET_KEY: '+field);
      }
      const wallet = WalletWithNumber.fromPrivateKey(decrypt(saved.privateKey),saved.number??0);
      if (wallet.publicKey !== saved.address) {
        throw new Error('CUSTODY_RECOVERY_WALLET_KEY_MISMATCH: '+field);
      }
      if (wallet.publicKey !== admin.publicKey) unique.set(wallet.publicKey,wallet);
    }
  }
  if (record.rotation?.addresses !== undefined) {
    if (!Array.isArray(record.rotation.addresses) ||
        record.rotation.addresses.some((address: unknown) =>
          typeof address !== 'string' || !unique.has(address))) {
      throw new Error('CUSTODY_RECOVERY_ROTATION_WALLET_MISSING_KEY');
    }
  }
  if (!unique.size) throw new Error('CUSTODY_RECOVERY_NO_TRADING_WALLETS');
  return {admin,wallets:[...unique.values()],rotationStage:record.rotation?.stage??null};
}

export async function loadSession(sessionFile: string): Promise<SessionData | null> {
  console.log(chalk.cyan(`Loading session from ${SESSION_DIR}`));
  try {
    const fileName = path.join(SESSION_DIR, sessionFile);
    const sessionData = JSON.parse(await fs.promises.readFile(fileName, 'utf-8'));
    if (sessionData.rotation?.stage && sessionData.rotation.stage !== 'complete') {
      throw new Error('ROTATION_INCOMPLETE: ' + sessionData.rotation.stage + '; reconcile transfers before loading this session');
    }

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
  } catch (error: any) {
    if (String(error?.message).startsWith('ROTATION_')) throw error;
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

export interface SolDistributionOptions {
  /** Rotation requires new, unfunded destinations. */
  requireUnfunded?: boolean;
  exactTotalLamports?: number;
  /** Maximum simultaneous read or signed transfer requests, hard cap 4. */
  maxConcurrency?: number;
  /** Minimum spacing between new signed transfer submissions. */
  minStartSpacingMs?: number;
  /** Retry parameters ONLY for read-only balance queries, never signed sends. */
  readMaxAttempts?: number;
  readBackoffMs?: number;
  verifyBalanceAttempts?: number;
  /** Optional journal identity for an in-lap funding reservation. */
  purpose?: string;
}

export async function distributeSol(
  adminWallet: WalletWithNumber,
  newWallets: WalletWithNumber[],
  totalAmount: number,
  connection: Connection,
  options: SolDistributionOptions = {},
) {
  if (!Number.isFinite(totalAmount) || totalAmount <= 0 || newWallets.length === 0) {
    throw new Error('Distribution requires positive finite SOL and at least one recipient');
  }
  const totalLamports = options.exactTotalLamports === undefined ?
    Math.floor(totalAmount * LAMPORTS_PER_SOL) : options.exactTotalLamports;
  if (!Number.isSafeInteger(totalLamports) || totalLamports <= 0) {
    throw new Error('Invalid distribution lamports');
  }

  const concurrency = options.maxConcurrency ?? MAX_CUSTODY_CONCURRENCY;
  const minStartSpacingMs = options.minStartSpacingMs ?? (swapConfig.DRY_RUN ? 0 : 120);
  const readOptions = {
    attempts: options.readMaxAttempts ?? 3,
    baseDelayMs: options.readBackoffMs ?? 300,
  };
  const verifyAttempts = options.verifyBalanceAttempts ?? 3;
  if (!Number.isInteger(verifyAttempts) || verifyAttempts < 1 || verifyAttempts > 8) {
    throw new Error('SOL_DISTRIBUTION_INVALID_VERIFY_ATTEMPTS');
  }
  const feeWallet = swapConfig.PLATFORM_FEE_WALLET;
  const plan = planExactSolDistribution({
    grossLamports: totalLamports, walletCount: newWallets.length,
    feeBps: swapConfig.PLATFORM_FEE_BPS, // preserve existing distribution charge, distinct from per-swap 50 bps
    jitterPercent: swapConfig.DIST_JITTER_PERCENT,
    minLamports: Math.floor(swapConfig.RENT_EXEMPT_SWAP_FEE * LAMPORTS_PER_SOL),
  });

  const keys = newWallets.map(wallet => {
    const derived = Keypair.fromSecretKey(bs58.decode(wallet.privateKey)).publicKey;
    if (derived.toBase58() !== wallet.publicKey) throw Error('SOL_DISTRIBUTION_WALLET_KEY_MISMATCH');
    return derived;
  });
  if (new Set(keys.map(key => key.toBase58())).size !== keys.length ||
      keys.some(key => key.toBase58() === adminWallet.publicKey) ||
      (feeWallet && keys.some(key => key.toBase58() === feeWallet))) {
    throw Error('SOL_DISTRIBUTION_DUPLICATE_OR_RESERVED_RECIPIENT');
  }
  const balanceOf = async (address: PublicKey): Promise<number> => {
    const balance = swapConfig.DRY_RUN ?
      Math.round(getSimSolBalance(address.toBase58()) * LAMPORTS_PER_SOL) :
      await retryReadOnlyRpc(() => connection.getBalance(address, 'confirmed'), readOptions);
    if (!Number.isSafeInteger(balance) || balance < 0) {
      throw Error('SOL_DISTRIBUTION_INVALID_BALANCE_RESPONSE');
    }
    return balance;
  };

  // Read-only RPC can safely retry a transient 429/timeout; signed transfers
  // cannot. Check the admin and every intended recipient BEFORE broadcasting.
  const availableLamports = await balanceOf(new PublicKey(adminWallet.publicKey));
  const safetyMargin = swapConfig.DRY_RUN ? 0 :
    (newWallets.length + (plan.feeLamports > 0 ? 1 : 0)) * 50_000;
  if (availableLamports < totalLamports + safetyMargin) {
    throw Error('SOL_DISTRIBUTION_INSUFFICIENT_ADMIN_BALANCE');
  }
  const initialReads = await runBoundedFailClosed(keys.length, index =>
    balanceOf(keys[index]), { concurrency, minStartSpacingMs: 0 });
  const initialBalances = assertCompleteBatch(initialReads,'SOL_DISTRIBUTION_PREFLIGHT_RPC_FAILED');
  if (options.requireUnfunded && initialBalances.some(balance => balance !== 0)) {
    throw Error('SOL_DISTRIBUTION_RECIPIENT_NOT_EMPTY: reconcile previous payments before any new send');
  }

  // Preserve exact integer amounts. A failed/unknown transfer halts new
  // submissions; only transfers already in flight are allowed to settle.
  const transfers = await runBoundedFailClosed(newWallets.length, async index => {
    const wallet = newWallets[index];
    const lamports = plan.amountLamports[index];
    const signature = await sendSol(
      adminWallet, keys[index], lamports / LAMPORTS_PER_SOL, connection, lamports,
      options.purpose,
    );
    console.log(chalk.green(`Wallet ${wallet.publicKey} funded with ${lamports} lamports: ${signature}`));
    return signature;
  }, { concurrency, minStartSpacingMs });
  const confirmed = transfers.filter(result => result.status === 'fulfilled').length;
  if (confirmed !== keys.length) {
    const rejected = transfers.filter(result => result.status === 'rejected');
    const skipped = transfers.filter(result => result.status === 'skipped').length;
    // Never swallow the first underlying RPC error: it differentiates a
    // rejected preflight from an accepted-but-unconfirmed transfer.
    // Error messages may contain API-key-bearing URLs; redact them.
    const first = rejected[0];
    const reason = first?.status === 'rejected'
      ? String((first.error as any)?.message ?? first.error)
        .replace(/https?:\/\/[^\s"'<>]+/gi, '[RPC URL hidden]').slice(0,320)
      : 'none';
    throw Error(`SOL_DISTRIBUTION_INCOMPLETE: ${confirmed}/${keys.length} funded; ${rejected.length} rejected, ${skipped} intentionally not submitted; first_reason=${reason}; reconcile signed custody receipts and balances`);
  }

  // Verify actual destination balances after all confirmed receipts. Check
  // both existing funds and credited amount so pre-funded legacy recipients
  // cannot disguise a missing transfer. Stale reads are polled, never sends.
  const verifiedReads = await runBoundedFailClosed(keys.length, async index => {
    const minimum = initialBalances[index] + plan.amountLamports[index];
    if (!Number.isSafeInteger(minimum)) throw Error('SOL_DISTRIBUTION_UNSAFE_EXPECTED_BALANCE');
    let observed = -1;
    for (let attempt = 0; attempt < verifyAttempts; attempt++) {
      observed = await balanceOf(keys[index]);
      if (observed >= minimum) return observed;
      if (attempt + 1 < verifyAttempts) await sleep(readOptions.baseDelayMs);
    }
    throw Error('SOL_DISTRIBUTION_BALANCE_NOT_VERIFIED: ' + keys[index].toBase58() +
      ' expected at least ' + minimum + ' lamports, observed ' + observed);
  }, { concurrency, minStartSpacingMs: 0 });
  assertCompleteBatch(verifiedReads, 'SOL_DISTRIBUTION_BALANCE_VERIFICATION_FAILED');

  // Charge no platform fee on partial funding or uncertain recipient receipts.
  // Any fee outcome unknown remains in the custody journal for reconciliation.
  if (plan.feeLamports > 0 && feeWallet) {
    try {
      await sendSol(adminWallet, new PublicKey(feeWallet),
        plan.feeLamports / LAMPORTS_PER_SOL, connection, plan.feeLamports,
        options.purpose ? options.purpose + '_fee' : undefined);
    } catch (error: any) {
      throw Error('SOL_DISTRIBUTION_FEE_UNRESOLVED: recipients funded but fee outcome unconfirmed; reconcile before continuing: ' +
        (error?.message ?? String(error)));
    }
  }
  return { successWallets: newWallets,
    recipientSignatures: transfers.map(result => result.status === 'fulfilled' ? result.value : null),
  };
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
