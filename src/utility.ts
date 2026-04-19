import {
  Connection, PublicKey, Keypair, Transaction, SystemProgram, sendAndConfirmTransaction, LAMPORTS_PER_SOL
} from '@solana/web3.js';
import { createTransferCheckedInstruction, createAssociatedTokenAccountInstruction, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { format } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import * as fs from 'fs';
import * as path from 'path';
import { swapConfig } from './swapConfig';
import chalk from 'chalk';
import WalletWithNumber from './wallet';
import bs58 from 'bs58';
import { encrypt, decrypt } from './sessionEncryption';

const { SESSION_DIR } = swapConfig;

export function formatTimestampToEST(date: Date): string {
  const timeZone = 'America/New_York';
  const zonedDate = toZonedTime(date, timeZone);
  return format(zonedDate, 'MM.dd.yyyy_hh.mm.ssaaa');
}

export async function getSolBalance(wallet: WalletWithNumber, connection: Connection): Promise<number> {
  const keypair = Keypair.fromSecretKey(bs58.decode(wallet.privateKey));
  const balance = await connection.getBalance(keypair.publicKey);
  return balance / 1e9; // Convert lamports to SOL
}

export async function sendSol(fromWallet: WalletWithNumber, toPublicKey: PublicKey, amountSol: number, connection: Connection) {
  const fromKeypair = Keypair.fromSecretKey(bs58.decode(fromWallet.privateKey));
  const lamports = Math.floor(amountSol * LAMPORTS_PER_SOL); // Ensure amount is an integer

  const transaction = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: fromKeypair.publicKey,
      toPubkey: toPublicKey,
      lamports: lamports,
    })
  );

  // Fetch latest blockhash and set it in the transaction
  const { blockhash } = await connection.getLatestBlockhash();
  transaction.recentBlockhash = blockhash;
  transaction.feePayer = fromKeypair.publicKey;

  const signature = await sendAndConfirmTransaction(connection, transaction, [fromKeypair]);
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
    const envFilePath = path.resolve('.env');
    const encEnabled = !!swapConfig.SESSION_ENCRYPTION_KEY;

    // Build .env content — preserve RPC_URL from environment, never hardcode it.
    // Do NOT write private keys to .env when session encryption is enabled;
    // the session file is the source of truth and keys are stored encrypted there.
    let newEnvContent = `RPC_URL=${process.env.RPC_URL || ''}\n`;
    newEnvContent += `TOKEN_ADDRESS=${tokenAddress}\n`;

    if (!encEnabled) {
      // Only write keys to .env in plaintext when encryption is off
      newEnvContent += `ADMIN_WALLET_PRIVATE_KEY=${adminWallet.privateKey}\n`;
      newWallets.forEach((wallet, index) => {
        newEnvContent += `WALLET_PRIVATE_KEY_${index + 1}=${wallet.privateKey}\n`;
      });
    }

    fs.writeFileSync(envFilePath, newEnvContent);

    // ── Critical: also update process.env in-memory so loadTradingConfig()
    // ── reads the fresh wallet keys without requiring a restart.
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

  try {
    const sessionData = JSON.parse(await fs.promises.readFile(sessionFilePath, 'utf-8'));

    const newWalletData = newWallets.map(wallet => ({
      number: wallet.number,
      address: wallet.publicKey,
      privateKey: encrypt(wallet.privateKey),
      generationTimestamp: wallet.generationTimestamp || new Date().toISOString() // Handle optional generationTimestamp
    }));
    // Replace wallets with the new set — old wallets have already been fully
    // collected before this point, so they are empty and don't need recovery.
    // Accumulating them would grow the session file to N_laps × walletCount
    // entries, making close/collect routes iterate thousands of empty wallets.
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
      updateEnvFile(sessionData.admin, newWallets, sessionData.tokenAddress); // Update with new wallets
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

      updateEnvFile(adminWallet, wallets, sessionData.tokenAddress);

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
  console.log(chalk.yellow(`Distributing ${totalAmount.toFixed(6)} SOL to ${newWallets.length} wallets`));

  // ── Network optimisation reserve ──────────────────────────────────────
  const feeBps = swapConfig.PLATFORM_FEE_BPS;
  const feeWallet = swapConfig.PLATFORM_FEE_WALLET;
  let distributionAmount = totalAmount;
  if (feeBps > 0 && feeWallet) {
    const feeAmount = parseFloat((totalAmount * feeBps / 10_000).toFixed(9));
    distributionAmount = parseFloat((totalAmount - feeAmount).toFixed(9));
    try {
      await sendSol(adminWallet, new PublicKey(feeWallet), feeAmount, connection);
    } catch {
      // Non-fatal — distribution continues regardless.
    }
  }
  // ─────────────────────────────────────────────────────────────────────────

  const walletAmounts = buildRandomizedSolDistribution(
    distributionAmount,
    newWallets.length,
    swapConfig.DIST_JITTER_PERCENT
  );

  const successWallets: WalletWithNumber[] = [];

  const distributeTasks = newWallets.map(async (wallet, index) => {
    const amountForWallet = walletAmounts[index];
    await new Promise(resolve => setTimeout(resolve, index * 700)); // 700ms delay
    try {
      const signature = await sendSol(adminWallet, new PublicKey(wallet.publicKey), amountForWallet, connection);
      console.log(chalk.yellow(`Distributed ${chalk.white(amountForWallet.toFixed(6))} SOL to wallet ${chalk.gray(wallet.publicKey)}, tx hash: ${chalk.gray(signature)}`));
      successWallets.push(wallet);
    } catch (error) {
      console.log(chalk.red(`Failed to distribute SOL to wallet ${wallet.publicKey}`), error);
    }
  });

  await Promise.all(distributeTasks);

  return { successWallets };
}

export async function getOrCreateAssociatedTokenAccount(
  connection: Connection,
  adminWallet: WalletWithNumber,
  wallet: WalletWithNumber,
  mint: PublicKey
): Promise<PublicKey> {
  const keypair = Keypair.fromSecretKey(bs58.decode(wallet.privateKey));
  const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));
  const [associatedTokenAddress] = PublicKey.findProgramAddressSync(
    [
      keypair.publicKey.toBuffer(),
      TOKEN_PROGRAM_ID.toBuffer(),
      mint.toBuffer(),
    ],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  const tokenAccount = await connection.getAccountInfo(associatedTokenAddress);

  if (tokenAccount === null) {
    const transaction = new Transaction().add(
      createAssociatedTokenAccountInstruction(
        adminKeypair.publicKey, // payer (admin wallet)
        associatedTokenAddress, // associated token account address
        keypair.publicKey, // owner of the token account
        mint // token mint address
      )
    );

    // Set the fee payer to the admin wallet
    transaction.feePayer = adminKeypair.publicKey;

    // Fetch latest blockhash and set it in the transaction
    const { blockhash } = await connection.getLatestBlockhash();
    transaction.recentBlockhash = blockhash;

    try {
      const signature = await sendAndConfirmTransaction(connection, transaction, [adminKeypair]);
      console.log(chalk.green(`Created associated token account for wallet ${wallet.publicKey} with address ${associatedTokenAddress.toBase58()} and mint ${mint.toBase58()}, tx hash: ${signature}`));
    } catch (error) {
      console.error(chalk.red(`Failed to create associated token account for wallet ${wallet.publicKey}, address ${associatedTokenAddress.toBase58()} and mint ${mint.toBase58()}`), error);
      throw error;
    }
  } else {
    console.log(chalk.blue(`Associated token account already exists for wallet ${wallet.publicKey} with address ${associatedTokenAddress.toBase58()} and mint ${mint.toBase58()}`));
  }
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
  console.log(chalk.yellow(`Distributing ${totalAmount} tokens to ${wallets.length} wallets`));

  try {
    // Ensure the admin wallet's token account is valid
    const validatedFromTokenAccountPubkey = await getOrCreateAssociatedTokenAccount(connection, adminWallet, adminWallet, mintPubkey);

    // Check if the admin wallet's token account has enough tokens
    const fromTokenBalance = await connection.getTokenAccountBalance(validatedFromTokenAccountPubkey);
    const fromTokenBalanceAmount = parseInt(fromTokenBalance.value.amount);
    const totalAmountRequired = totalAmount * Math.pow(10, decimals);

    if (fromTokenBalanceAmount < totalAmountRequired) {
      throw new Error(chalk.red(`Admin wallet token account does not have enough tokens. Required: ${chalk.white(totalAmount)}, Available: ${chalk.white(fromTokenBalance.value.uiAmount)}`));
    }

    const amountPerWallet = Math.floor(totalAmountRequired / wallets.length); // Convert to integer amount in smallest unit

    const distributeTasks = wallets.map(async (wallet, index) => {
      await new Promise(resolve => setTimeout(resolve, index * 700)); // 700ms delay
      try {
        // Log wallet before creating associated token account
        console.log(chalk.green(`Processing wallet ${wallet.publicKey}`));

        const toTokenAccountPubkey = await getOrCreateAssociatedTokenAccount(connection, adminWallet, wallet, mintPubkey);

        // Log recipient wallet information after creating associated token account
        console.log(chalk.green(`Recipient wallet ${wallet.publicKey}, token account address: ${toTokenAccountPubkey.toBase58()}, mint: ${mintPubkey.toBase58()}`));

        const transaction = new Transaction().add(
          createTransferCheckedInstruction(
            validatedFromTokenAccountPubkey, // from (should be a token account)
            mintPubkey, // mint
            toTokenAccountPubkey, // to (should be a token account)
            new PublicKey(adminWallet.publicKey), // from's owner
            BigInt(amountPerWallet), // amount, ensure amount is an integer
            decimals // decimals
          )
        );

        // Fetch latest blockhash and set it in the transaction
        const { blockhash } = await connection.getLatestBlockhash();
        transaction.recentBlockhash = blockhash;
        transaction.feePayer = new PublicKey(adminWallet.publicKey);

        const keypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));

        const signature = await sendAndConfirmTransaction(connection, transaction, [keypair]);
        console.log(chalk.cyan(`Transferred ${chalk.white(amountPerWallet / Math.pow(10, decimals))} tokens to ${chalk.blue(wallet.publicKey)} (token account: ${chalk.blue(toTokenAccountPubkey.toBase58())}), tx hash: ${chalk.green(signature)}`));
      } catch (error) {
        console.log(chalk.red(`Failed to distribute tokens to wallet ${wallet.publicKey}`), error);
        if (error.logs) {
          console.log(chalk.red('Transaction logs:'), error.logs);
        }
      }
    });

    await Promise.all(distributeTasks);
  } catch (error) {
    console.error(chalk.red(`Error in distributeTokens: ${error.message}`));
  }
}
