import { getSolBalance, appendWalletsToSession, distributeSol, distributeTokens, getOrCreateAssociatedTokenAccount } from './utility';
import { swapConfig } from './swapConfig';
import chalk from 'chalk';
import { Connection, PublicKey, Transaction, Keypair, sendAndConfirmTransaction, SystemProgram, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { createTransferCheckedInstruction } from '@solana/spl-token';
import { readTokenCustodySnapshot, planTokenRecovery } from './walletTokenCustody';
import { submitCustodyTransfer } from './custodySettlement';
import { startTrading, getTokenBalance, listenForPauseCommand, clearPoolCache, setTradeStrategy, waitForTradingSettlement } from './startTrading';
import { getPoolInfoForToken } from './pool-keys';
import RaydiumSwap, { getSimSolBalance, setSimSolBalance, getSimTokenBalance, setSimTokenBalance } from './RaydiumSwap';
import * as path from 'path';
import WalletWithNumber from './wallet';
import bs58 from 'bs58';
import { isShutdownRequested } from './shutdown';
import { sweepToColdWallet, shouldSweepOnLap } from './coldSweep';
import { alertPnL, alertCrash } from './alerts';
import { createLogger } from './logger';

const { TRADE_DURATION_MAKER, TRADE_DURATION_VOLUME, TRADE_DURATION_HOLDER, SESSION_DIR, maxRetries, maxLamports, TOKEN_TRANSFER_THRESHOLD, RENT_EXEMPT_FEE } = swapConfig;

// ── Lap event callback — set by sessionRunner for headless mode ───────────────
type LapEventCallback = (data: {
  lap: number; lapPnlSol: number; sessionPnlSol: number;
  totalSolCollected: number; totalTokensCollected: number;
}) => void;
let _lapEventCallback: LapEventCallback | null = null;
export function setLapEventCallback(fn: LapEventCallback): void {
  _lapEventCallback = fn;
}

// ── Wallet backup callback — set by sessionRunner so lap wallets are backed up ─
type WalletBackupCallback = (wallets: WalletWithNumber[], lap: number) => void;
let _walletBackupCallback: WalletBackupCallback | null = null;
export function setWalletBackupCallback(fn: WalletBackupCallback): void {
  _walletBackupCallback = fn;
}

export function pickDustHolderWallets(tradingWallets: WalletWithNumber[], holderPercent: number): Set<string> {
  const dustHolderSet = new Set<string>();
  if (holderPercent <= 0 || tradingWallets.length <= 1) return dustHolderSet;

  const numDust = Math.max(1, Math.floor(tradingWallets.length * holderPercent / 100));
  [...tradingWallets]
    .sort(() => Math.random() - 0.5)
    .slice(0, numDust)
    .forEach(wallet => dustHolderSet.add(wallet.publicKey));

  return dustHolderSet;
}

export function pickNextLapWalletCount(baseCount: number): number {
  const maxVariance = Math.min(2, Math.max(1, Math.floor(baseCount * 0.2)));
  const variance = Math.floor(Math.random() * (maxVariance * 2 + 1)) - maxVariance;
  return Math.max(1, baseCount + variance);
}

export function getRedistributionGuard(adminBalanceSol: number, walletCount: number, perWalletFeeSol = 0.002) {
  const requiredSol = walletCount * perWalletFeeSol;
  return {
    ok: adminBalanceSol >= requiredSol,
    requiredSol,
  };
}

async function collectSolAndTokensFromTradingWallets(
  adminWallet: WalletWithNumber,
  tradingWallets: WalletWithNumber[],
  tokenAddress: string,
  connection: Connection,
  dustHolderSet: Set<string> = new Set(),
  retainPercent: number = swapConfig.DUST_RETAIN_PERCENT
) {
  // ── DRY_RUN: full in-memory collect — no real transactions ─────────────────
  if (swapConfig.DRY_RUN) {
    const adminPubkey = Keypair.fromSecretKey(require('bs58').decode(adminWallet.privateKey)).publicKey.toBase58();
    const keepSol = (swapConfig.maxLamports + swapConfig.RENT_EXEMPT_FEE) / 1e9; // ~0.00095 SOL
    for (const wallet of tradingWallets) {
      const wPubkey = wallet.publicKey;
      const retainFrac = dustHolderSet.has(wallet.publicKey)
        ? Math.max(0, Math.min(1, retainPercent / 100)) : 0;
      // Tokens
      const tokenBal = getSimTokenBalance(wPubkey, tokenAddress);
      const retainTokens = tokenBal * retainFrac;
      const sendTokens = tokenBal - retainTokens;
      setSimTokenBalance(wPubkey, tokenAddress, retainTokens);
      setSimTokenBalance(adminPubkey, tokenAddress, getSimTokenBalance(adminPubkey, tokenAddress) + sendTokens);
      console.log(chalk.cyanBright(`[DRY-RUN] Token collect ${sendTokens.toFixed(0)}  ${wPubkey.slice(0,8)}…→admin  (${retainTokens.toFixed(0)} dust retained)`));
      // SOL
      const solBal = getSimSolBalance(wPubkey);
      const sendable = solBal - keepSol;
      if (sendable > 0) {
        setSimSolBalance(wPubkey, keepSol);
        setSimSolBalance(adminPubkey, getSimSolBalance(adminPubkey) + sendable);
        console.log(chalk.blueBright(`[DRY-RUN] SOL collect   ${sendable.toFixed(6)} SOL  ${wPubkey.slice(0,8)}…→admin`));
      }
    }
    return { tokenTransfersCompleted: true, solTransfersCompleted: true };
  }
  // ───────────────────────────────────────────────────────────────────────

  const sendTokenTransaction = async (wallet: WalletWithNumber) => {
    const walletKeypair = Keypair.fromSecretKey(bs58.decode(wallet.privateKey));
    const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));
    const mint = new PublicKey(tokenAddress);
    const snapshot = await readTokenCustodySnapshot(connection, walletKeypair.publicKey, mint);

    // TOKEN_TRANSFER_THRESHOLD is expressed in whole tokens; all collection
    // calculations below use integer base units to prevent rounding overspends.
    if (!Number.isSafeInteger(TOKEN_TRANSFER_THRESHOLD) || TOKEN_TRANSFER_THRESHOLD < 0) {
      throw new Error('Invalid token transfer threshold; refusing collection');
    }
    const retainFraction = dustHolderSet.has(wallet.publicKey)
      ? Math.max(0, Math.min(100, retainPercent))
      : 0;
    const retentionPpm = Math.round(retainFraction * 10000);
    const minimumKeepUnits = BigInt(TOKEN_TRANSFER_THRESHOLD) * 10n ** BigInt(snapshot.decimals);
    const planned = planTokenRecovery(snapshot.accounts, retentionPpm, minimumKeepUnits);
    const instructions = planned.filter(p => p.sendUnits > 0n);
    if (instructions.length === 0) return true;
    for (const plan of instructions) {
      const source = snapshot.accounts.find(a => a.address.equals(plan.address));
      if (!source || source.isFrozen) {
        throw new Error('Cannot recover tokens from frozen or missing source account: ' + plan.address.toBase58());
      }
    }

    // This is a destination ATA, not a source ATA: wallets may hold tokens
    // in any number of non-associated token accounts.
    const destination = await getOrCreateAssociatedTokenAccount(connection, adminWallet, adminWallet, mint);
    for (const plan of instructions) {
      const tx = new Transaction().add(
        createTransferCheckedInstruction(
          plan.address,
          mint,
          destination,
          walletKeypair.publicKey,
          plan.sendUnits,
          snapshot.decimals,
          [],
          snapshot.programId,
        ),
      );
      // Fee payer is the admin, source authority is the trading wallet.
      // Receipt is verified for this exact signature. UNKNOWN outcomes are
      // never automatically resent or treated as successful recovery.
      const signature = await submitCustodyTransfer(connection, tx, adminKeypair, [walletKeypair]);
      console.log(chalk.cyanBright(`Recovered ${plan.sendUnits.toString()} base token units from ${wallet.publicKey}: ${signature}`));
    }

    // Re-query all accounts after confirmations. Never mark a wallet cleared
    // based only on a send response or local accounting.
    const remaining = await readTokenCustodySnapshot(connection, walletKeypair.publicKey, mint);
    const expectedMax = planned.reduce((s, p) => s + p.keepUnits, 0n);
    if (remaining.totalAmount > expectedMax) {
      throw new Error('Token recovery incomplete after confirmed receipts: ' +
        remaining.totalAmount.toString() + ' units remain (expected max ' + expectedMax.toString() + ')');
    }
    return true;
  };

  const sendSolTransaction = async (wallet: WalletWithNumber) => {
    const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));
    const walletKeypair = Keypair.fromSecretKey(bs58.decode(wallet.privateKey));
    const balanceLamports = await connection.getBalance(walletKeypair.publicKey, 'confirmed');
    if (!Number.isSafeInteger(balanceLamports) || balanceLamports < 0) {
      throw new Error('Invalid SOL balance returned by RPC');
    }
    const keepLamports = maxLamports + RENT_EXEMPT_FEE;
    if (!Number.isSafeInteger(keepLamports) || keepLamports < 0) {
      throw new Error('Invalid SOL retention reserve');
    }
    const sendLamports = balanceLamports - keepLamports;
    if (sendLamports <= 0) return true;
    const transaction = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: walletKeypair.publicKey,
        toPubkey: adminKeypair.publicKey,
        lamports: sendLamports,
      }),
    );
    const signature = await submitCustodyTransfer(connection, transaction, adminKeypair, [walletKeypair]);
    const remainingLamports = await connection.getBalance(walletKeypair.publicKey, 'confirmed');
    if (remainingLamports > keepLamports) {
      throw new Error('SOL recovery incomplete after confirmed receipt: ' + remainingLamports + ' lamports remain');
    }
    console.log(chalk.blueBright(`Recovered ${sendLamports / LAMPORTS_PER_SOL} SOL from ${wallet.publicKey}: ${signature}`));
    return true;
  };

  // Process tokens first
  console.log(chalk.white('Starting token transfers...'));
  await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay
  const tokenResults = await Promise.allSettled(
    tradingWallets.map(async (wallet, index) => {
      await new Promise(resolve => setTimeout(resolve, Math.min(index * 700, 5000)));
      return sendTokenTransaction(wallet);
    })
  );
  await new Promise(resolve => setTimeout(resolve, 5000)); // 5-second delay after token transfers
  // Even if token RPC fails, still attempt SOL recovery for the other wallets.
  const tokenFailCount = tokenResults.filter(r => r.status !== 'fulfilled' || !r.value).length;
  if (tokenFailCount > 0) {
    console.log(chalk.red(`  [Collect] ${tokenFailCount}/${tradingWallets.length} token transfers FAILED — funds may be stuck in trading wallets.`));
  }
  console.log(chalk.greenBright('Token transfer phase completed.'));

  // Process SOL next
  console.log(chalk.white('Starting SOL transfers...'));
  await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay
  const solResults = await Promise.allSettled(
    tradingWallets.map(async (wallet, index) => {
      await new Promise(resolve => setTimeout(resolve, Math.min(index * 700, 5000)));
      return sendSolTransaction(wallet);
    })
  );
  await new Promise(resolve => setTimeout(resolve, 5000)); // 5-second delay after SOL transfers
  const solFailCount = solResults.filter(r => r.status !== 'fulfilled' || !r.value).length;
  if (solFailCount > 0) {
    console.log(chalk.red(`  [Collect] ${solFailCount}/${tradingWallets.length} SOL transfers FAILED — funds may be stuck in trading wallets.`));
  }
  console.log(chalk.greenBright('SOL transfer phase completed.'));

  return {
    tokenTransfersCompleted: tokenFailCount === 0,
    solTransfersCompleted: solFailCount === 0,
  };
}

async function logTradingLapResults(adminWallet: WalletWithNumber, tradingWallets: WalletWithNumber[], tokenAddress: string, connection: Connection, lapNumber: number, dustHolderSet: Set<string> = new Set(), retainPercent: number = swapConfig.DUST_RETAIN_PERCENT) {
  let totalTokenBalance = 0;
  let totalSolBalance = 0;

  for (const wallet of tradingWallets) {
    const solBalance = await getSolBalance(wallet, connection);
    await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay
    totalSolBalance += solBalance;

    const raydiumSwap = new RaydiumSwap(swapConfig.RPC_URL, wallet.privateKey);
    const tokenBalance = await raydiumSwap.getTokenBalance(tokenAddress);
    await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay
    totalTokenBalance += tokenBalance;
  }

  const adminSolBalanceBefore = await getSolBalance(adminWallet, connection);
  await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay
  const adminTokenBalanceBefore = await new RaydiumSwap(swapConfig.RPC_URL, adminWallet.privateKey).getTokenBalance(tokenAddress);
  await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay
  
  console.log(chalk.cyanBright(`Trading Lap ${lapNumber} Results:
    Total Combined SOL Balance of Trading Wallets: ${chalk.white(totalSolBalance.toFixed(6))} SOL
    Admin Wallet Balance Before Collecting SOL: ${chalk.white(adminSolBalanceBefore.toFixed(6))} SOL
    Admin Wallet Token Balance Before Collecting Tokens: ${chalk.white(adminTokenBalanceBefore.toFixed(6))}`));

  // Introduce a 5-second delay before collecting SOL and token balances
  await new Promise(resolve => setTimeout(resolve, 5000));

  const collectionResults = await collectSolAndTokensFromTradingWallets(adminWallet, tradingWallets, tokenAddress, connection, dustHolderSet, retainPercent);

  if (!collectionResults.tokenTransfersCompleted || !collectionResults.solTransfersCompleted) {
    throw new Error('Wallet recovery incomplete: one or more token/SOL transfers failed or were unconfirmed');
  }

  const adminSolBalanceAfter = await getSolBalance(adminWallet, connection);
  await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay
  const adminTokenBalanceAfter = await new RaydiumSwap(swapConfig.RPC_URL, adminWallet.privateKey).getTokenBalance(tokenAddress);
  await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay

  const totalSolCollected = adminSolBalanceAfter - adminSolBalanceBefore;
  const totalTokensCollected = adminTokenBalanceAfter - adminTokenBalanceBefore;

  console.log(chalk.cyanBright(`Admin Wallet Balance After Collecting SOL: ${adminSolBalanceAfter.toFixed(6)} SOL
    Admin Wallet Balance After Collecting Tokens: ${adminTokenBalanceAfter.toFixed(6)} Tokens
    Total SOL Collected: ${totalSolCollected.toFixed(6)}
    Total Tokens Collected: ${totalTokensCollected.toFixed(6)}`));

  return { totalSolCollected, totalTokensCollected };
}

function formatElapsedTime(milliseconds: number): string {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${seconds}s`;
}

const getElapsedTime = (startTime: number, pauseStartTimes: number[], resumeTimes: number[]): number => {
  let pausedDuration = 0;

  for (let i = 0; i < pauseStartTimes.length; i++) {
    const pauseStart = pauseStartTimes[i];
    const resumeTime = resumeTimes[i] || Date.now();
    pausedDuration += resumeTime - pauseStart;
  }

  return Date.now() - startTime - pausedDuration;
};

const TIMEOUT_DURATION = 120000;

function timeoutPromise(promise: Promise<any>, ms: number) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), ms))
  ]);
}

export async function dynamicTrade(
  adminWallet: WalletWithNumber,
  tradingWallets: WalletWithNumber[],
  tokenAddress: string,
  tradeStrategy: string,
  connection: Connection,
  sessionTimestamp: string,
  tokenName: string,
  globalTradingFlag: { value: boolean },
  startLap: number = 1,
  sessionFileName?: string  // actual filename (e.g. "Token_01.01.2026_session.json") — bypasses reconstruction
) {
  let lapNumber = Math.max(1, Math.floor(startLap || 1));
  const duration = tradeStrategy === 'INCREASE_MAKERS_VOLUME'
    ? TRADE_DURATION_MAKER
    : tradeStrategy === 'INCREASE_HOLDERS'
    ? TRADE_DURATION_HOLDER
    : TRADE_DURATION_VOLUME;

  const pauseStartTimes: number[] = [];
  const resumeTimes: number[] = [];

  let continueTrading = true;

  // ── P&L tracking — session baseline ─────────────────────────────────────
  // Captured before lap-1 trading starts. After each collect phase all SOL is
  // back in the admin wallet, so sessionPnL = adminSolNow - sessionStartAdminSol.
  let sessionStartAdminSol = 0;
  try {
    sessionStartAdminSol = await getSolBalance(adminWallet, connection);
    console.log(chalk.gray(`  [P&L] Session baseline: ${sessionStartAdminSol.toFixed(6)} SOL`));
  } catch (err: any) {
    console.log(chalk.yellow(`  [P&L] Could not read admin SOL baseline: ${err.message}`));
  }

  // ── Graduation detection — initial pool snapshot ─────────────────────────
  let lastKnownPoolId:    string | null = null;
  let lastKnownPumpStage: string | null = null;
  try {
    const initialPool = await getPoolInfoForToken(tokenAddress);
    if (initialPool) {
      lastKnownPoolId    = initialPool.poolId;
      lastKnownPumpStage = initialPool.pumpStage ?? null;
    }
  } catch { /* non-fatal — graduation detection optional */ }

  // Register stdin pause listener once for the entire session.
  // Was previously called inside startTrading() — that caused a duplicate
  // listener to be added every lap, eventually flooding process.stdin.
  listenForPauseCommand();

  while (continueTrading) {
    let elapsedTime = 0;
    let lapStartTime = Date.now();

    // ── Graduation detection — check at every lap start (lap > 1) ──────────
    if (lapNumber > 1 && lastKnownPoolId !== null) {
      try {
        const freshPool = await getPoolInfoForToken(tokenAddress);
        if (freshPool && freshPool.poolId !== lastKnownPoolId) {
          console.log(chalk.bold.yellow('\n  ╔══ GRADUATION DETECTED ══════════════════════════════════════════╗'));
          console.log(chalk.yellow(`  ║  Token has migrated to a new pool!`));
          console.log(chalk.yellow(`  ║  Old pool: ${lastKnownPoolId.slice(0, 44)} (${lastKnownPumpStage ?? 'bonding-curve'})`));
          console.log(chalk.yellow(`  ║  New pool: ${freshPool.poolId.slice(0, 44)} (${freshPool.pumpStage ?? freshPool.poolType})`));
          if (freshPool.pumpStage === 'graduated') {
            console.log(chalk.bold.green('  ║  Your token has graduated to PumpSwap AMM! 🎉'));
            console.log(chalk.green('  ║  Trading continues automatically — pumpportal routes to the new pool.'));
          }
          console.log(chalk.bold.yellow('  ╚═════════════════════════════════════════════════════════════════╝\n'));
          lastKnownPoolId    = freshPool.poolId;
          lastKnownPumpStage = freshPool.pumpStage ?? null;
          // Force startTrading.ts to re-discover the pool on this lap
          clearPoolCache();
        }
      } catch { /* non-fatal */ }
    }

    // ── Capture admin SOL before this lap's trading for per-lap P&L ────────
    let lapStartAdminSol = sessionStartAdminSol;
    try {
      lapStartAdminSol = await getSolBalance(adminWallet, connection);
    } catch { /* use session start as fallback */ }

    console.log(chalk.white(`Starting Trading Lap ${lapNumber}...`));
    await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay
    if (isShutdownRequested()) {
      // A signal can arrive during the pre-lap delay. Do not accidentally
      // restart trading after shutdown; collect already funded wallets.
      continueTrading = false;
      globalTradingFlag.value = false;
    } else {
      globalTradingFlag.value = true;
      setTradeStrategy(tradeStrategy);
      try {
        await startTrading(globalTradingFlag, tradingWallets);
      } catch (error: any) {
        globalTradingFlag.value = false;
        throw new Error('Failed to initialize trading; wallet keys retained for recovery: ' +
          (error instanceof Error ? error.message : String(error)));
      }
    }

    while (elapsedTime < duration && !isShutdownRequested()) {
      // ── Graceful shutdown check ────────────────────────────────────────────
      if (isShutdownRequested()) {
        console.log(chalk.yellow('  [Shutdown] Graceful shutdown requested — finishing current lap...'));
        continueTrading = false;
        break;
      }

      if (!globalTradingFlag.value) {
        // A cleared flag means shutdown or a wallet-task failure. Pausing uses
        // the separate tradingPaused flag in startTrading.ts; awaiting a flag
        // that cannot recover made Stop & Collect hang indefinitely.
        console.log(chalk.yellow('  [Handoff] Trading flag cleared; draining wallet tasks before collection.'));
        continueTrading = false;
        break;
      }

      elapsedTime = getElapsedTime(lapStartTime, pauseStartTimes, resumeTimes);

      if (elapsedTime % 15000 < 1000) {
        const timeLeft = duration - elapsedTime;
        console.log(chalk.magenta(`Time left in session: ${chalk.white(formatElapsedTime(timeLeft))}`));
      }

      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    console.log(chalk.white('Trade duration met. Stopping trading.'));
    await new Promise(resolve => setTimeout(resolve, 5000)); // 5-second delay

    // ── Dust holder designation ────────────────────────────────────────────────
    // INCREASE_HOLDERS: ALL wallets retain a tiny dust % of tokens permanently.
    //   SOL is fully swept; the dust tokens remain on-chain making each wallet
    //   a live holder forever. Wallet keys are persisted in holderWallets[].
    //   retainPercent is deliberately tiny (default 2%) so ~98% of token value
    //   is recovered as SOL, keeping the strategy self-sustaining for many laps.
    //
    // Other strategies: DUST_HOLDER_PERCENT randomly selects a subset to retain
    //   DUST_RETAIN_PERCENT% of tokens for organic-looking holder behaviour.
    const dustHolderSet = new Set<string>();
    let holderRetainPercent = swapConfig.DUST_RETAIN_PERCENT;

    if (tradeStrategy === 'INCREASE_HOLDERS') {
      tradingWallets.forEach(w => dustHolderSet.add(w.publicKey));
      holderRetainPercent = swapConfig.HOLDER_DUST_RETAIN_PERCENT;
      console.log(chalk.gray(`  [Holders] All ${tradingWallets.length} wallets will retain ${holderRetainPercent}% token dust — permanent on-chain holders`));
    } else if (swapConfig.DUST_HOLDER_PERCENT > 0 && tradingWallets.length > 1) {
      const chosenDustHolders = pickDustHolderWallets(tradingWallets, swapConfig.DUST_HOLDER_PERCENT);
      chosenDustHolders.forEach(pubkey => dustHolderSet.add(pubkey));
      console.log(chalk.gray(`  [Dust] ${dustHolderSet.size} wallet${dustHolderSet.size > 1 ? 's' : ''} will retain ${swapConfig.DUST_RETAIN_PERCENT}% of tokens on-chain`));
    }

    globalTradingFlag.value = false;

    // Funds must not be collected until every in-flight swap has finished.
    try {
      await waitForTradingSettlement();
    } catch (error: any) {
      throw new Error('Unable to drain trading tasks before wallet collection: ' + error.message);
    }

    let totalSolCollected = 0;
    let totalTokensCollected = 0;
    try {
      const results = await logTradingLapResults(adminWallet, tradingWallets, tokenAddress, connection, lapNumber, dustHolderSet, holderRetainPercent);
      totalSolCollected = results.totalSolCollected;
      totalTokensCollected = results.totalTokensCollected;
    } catch (error) {
      throw new Error('Wallet collection failed; wallet keys retained for manual recovery: ' + error.message);
    }

    // ── P&L display — shown right after all SOL is back in admin wallet ─────
    try {
      const adminSolPostCollect = await getSolBalance(adminWallet, connection);
      const lapNetSol     = adminSolPostCollect - lapStartAdminSol;
      const sessionNetSol = adminSolPostCollect - sessionStartAdminSol;
      const lapColor  = lapNetSol     >= 0 ? chalk.green : chalk.red;
      const sessColor = sessionNetSol >= 0 ? chalk.green : chalk.red;
      const lapSign   = lapNetSol     >= 0 ? '+' : '';
      const sessSign  = sessionNetSol >= 0 ? '+' : '';

      console.log(chalk.bold.white('\n  ┌─ P&L ──────────────────────────────────────────────┐'));
      console.log(`  │  Lap ${lapNumber} net:             ${lapColor(`${lapSign}${lapNetSol.toFixed(6)} SOL`)}`);
      console.log(`  │  Session P&L (${lapNumber} lap${lapNumber === 1 ? ' ' : 's'}):   ${sessColor(`${sessSign}${sessionNetSol.toFixed(6)} SOL`)}`);
      console.log(`  │  SOL returned this lap:   ${chalk.white(totalSolCollected.toFixed(6))} SOL`);
      console.log(`  │  Tokens returned:         ${chalk.white(totalTokensCollected.toFixed(6))}`);
      console.log(chalk.bold.white('  └────────────────────────────────────────────────────┘\n'));

      // Emit lap event for dashboard SSE (headless mode)
      _lapEventCallback?.({ lap: lapNumber, lapPnlSol: lapNetSol, sessionPnlSol: sessionNetSol, totalSolCollected, totalTokensCollected });

      // P&L alert webhook (fire-and-forget)
      alertPnL(lapNumber, lapNetSol, sessionNetSol).catch(() => {});
    } catch (err: any) {
      console.log(chalk.yellow(`  [P&L] Could not compute P&L: ${err.message}`));
    }

    if (totalSolCollected === 0 && totalTokensCollected === 0) {
      console.log(chalk.red('No funds collected. Stopping trading.'));
      continueTrading = false;
      continue;
    }

    // ── Cold wallet auto-sweep ─────────────────────────────────────────────────
    if (shouldSweepOnLap(lapNumber)) {
      try {
        await sweepToColdWallet(adminWallet, connection);
      } catch (err: any) {
        console.log(chalk.yellow(`  [Cold Sweep] Failed: ${err.message}`));
      }
    }

    // ── Graceful shutdown after collect ─────────────────────────────────────────
    if (isShutdownRequested()) {
      console.log(chalk.yellow('  [Shutdown] Funds collected. Exiting cleanly.'));
      continueTrading = false;
      continue;
    }

    // A lap may have spent almost all its working SOL while recovering
    // mostly tokens. The next cycle is impossible to fund from that SOL.
    // Stop with collected assets in admin BEFORE assigning fresh wallets or
    // distributing tokens, instead of stranding tokens in unfunded wallets.
    if (!Number.isFinite(totalSolCollected) || totalSolCollected < swapConfig.RENT_EXEMPT_SWAP_FEE) {
      console.log(chalk.yellow('  [Guard] Collected SOL below minimum new-wallet funding; keep recovered funds and tokens in admin.'));
      continueTrading = false;
      continue;
    }

    // Capture retiring wallets BEFORE reassignment so INCREASE_HOLDERS can persist them
    const retiredTradingWallets = [...tradingWallets];

    // Vary wallet count ±1-2 per lap to break the identical-N wallet pattern.
    // Capped at 20% of current count so it never shrinks to nothing.
    const baseCount = tradingWallets.length;
    const numWallets = pickNextLapWalletCount(baseCount);
    const variance = numWallets - baseCount;
    const newWallets = Array.from({ length: numWallets }, () => new WalletWithNumber());
    tradingWallets = newWallets;

    // Persist keys before any subsequent funding. A failed recovery backup
    // must halt the session rather than allow new funded wallets to vanish.
    try {
      _walletBackupCallback?.(newWallets, lapNumber + 1);
    } catch (error: any) {
      throw new Error('Wallet recovery backup failed before distribution: ' + error.message);
    }

    console.log(chalk.green(`Generated ${numWallets} new wallets for next trading round (base: ${baseCount}, Δ${variance >= 0 ? '+' : ''}${variance}).`));
    await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay

    // For INCREASE_HOLDERS: save retired wallets (dust holders) to session so
    // their keys survive restarts and can be reported as persistent holders.
    // For other strategies: pass empty array — no holder persistence needed.
    const persistentHolders = tradeStrategy === 'INCREASE_HOLDERS' ? retiredTradingWallets : [];
    const currentSessionFilePath = sessionFileName
      ? path.join(SESSION_DIR, sessionFileName.endsWith('_session.json') ? sessionFileName : `${sessionFileName}_session.json`)
      : path.join(SESSION_DIR, `${tokenName.replace(/[^a-zA-Z0-9]/g, '')}_${sessionTimestamp}_session.json`);
    if (!await appendWalletsToSession(newWallets, currentSessionFilePath, persistentHolders)) {
      throw new Error('Failed to persist newly generated wallet keys; funding halted');
    }

    await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay

    // Show trading lap results after saving session file
    console.log(chalk.cyan(`Lap ${chalk.white(lapNumber)} complete. Results:`));
    console.log(chalk.blueBright(`Total SOL collected: ${chalk.white(totalSolCollected.toFixed(6))} SOL`));
    console.log(chalk.blueBright(`Total Tokens collected: ${chalk.white(totalTokensCollected.toFixed(6))} Tokens`));
    await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay

    // Notify before distributing tokens
    // INCREASE_HOLDERS: skip token distribution — new wallets buy tokens fresh
    // from the market at the start of the next lap. Redistributing tokens would
    // mean retired holder wallets effectively "transferred" their dust to new
    // wallets, undermining the holder-count compounding effect.
    let successWallets: WalletWithNumber[] = [];
    if (tradeStrategy !== 'INCREASE_HOLDERS') {
      console.log(chalk.white('Starting token distribution...'));
      try {
        if (totalTokensCollected > 0) {
          const realDecimals = await new RaydiumSwap(swapConfig.RPC_URL, adminWallet.privateKey).getTokenDecimals(tokenAddress);
          await distributeTokens(adminWallet, new PublicKey(adminWallet.publicKey), tradingWallets, new PublicKey(tokenAddress), totalTokensCollected, realDecimals, connection);
        }
        console.log(chalk.greenBright(`Successfully distributed Tokens to ${chalk.white(tradingWallets.length)} wallets for the next round.`));
      } catch (error) {
        throw new Error('Token distribution incomplete; inspect receipts and recover wallets: ' + error.message);
      }
      await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay
    } else {
      console.log(chalk.gray('  [Holders] Token distribution skipped — new wallets buy from market'));
    }

    // ── Low-balance guard ──────────────────────────────────────────────────────
    // Admin must have enough SOL above the collected amount to pay the N
    // distribution transaction fees. If not, stop rather than fail silently
    // and leave wallets unfunded.
    try {
      const adminBalancePreDist = await getSolBalance(adminWallet, connection);
      const guard = getRedistributionGuard(adminBalancePreDist, tradingWallets.length);
      if (!guard.ok) {
        console.log(chalk.red(
          `  [Guard] Admin wallet balance (${adminBalancePreDist.toFixed(6)} SOL) is too low to ` +
          `cover distribution fees for ${tradingWallets.length} wallets ` +
          `(~${guard.requiredSol.toFixed(3)} SOL needed). Stopping trading.`
        ));
        continueTrading = false;
        continue;
      }
    } catch (error: any) {
      throw new Error('Wallet redistribution preflight failed: ' + error.message);
    }

    // Notify before distributing SOL
    console.log(chalk.white('Starting SOL distribution...'));
    try {
      const distributeResult = await distributeSol(adminWallet, tradingWallets, totalSolCollected, connection);
      successWallets = distributeResult.successWallets;
      console.log(chalk.greenBright(`Successfully distributed SOL to ${chalk.white(successWallets.length)} wallets for the next round.`));
    } catch (error) {
      throw new Error('SOL distribution incomplete; inspect receipts and recover wallets: ' + error.message);
    }
    await new Promise(resolve => setTimeout(resolve, 2000)); // 2-second delay

    if (successWallets.length !== tradingWallets.length) {
      // Some fresh wallets may have received tokens before their SOL funding
      // failed. Their keys are persisted. Do not enter another trading cycle
      // with an inconsistent funding inventory.
      throw new Error(`Partial SOL distribution: ${successWallets.length}/${tradingWallets.length} wallets funded; stop and reconcile every new wallet`);
    }
    tradingWallets = successWallets;

    if (tradingWallets.length === 0) {
      throw new Error('SOL distribution funded zero wallets; manually reconcile any token distribution');
    }

    lapNumber++;

    await new Promise(resolve => setTimeout(resolve, 1000)); // 1-second delay
  }

  globalTradingFlag.value = false;
  console.log(chalk.white('Trade duration met. Stopping trading.'));
}
