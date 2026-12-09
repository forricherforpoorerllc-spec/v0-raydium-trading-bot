import RaydiumSwap from './RaydiumSwap';
import 'dotenv/config';
import { swapConfig } from './swapConfig';
import chalk from 'chalk';
import fetch from 'node-fetch';
import readline from 'readline';
import keypress from 'keypress';
import { Keypair, VersionedTransaction, Connection } from '@solana/web3.js';
import bs58 from 'bs58';
import { getPoolInfoForToken, PoolState } from './pool-keys';
import WalletWithNumber from './wallet';
import { sendJitoBundle, chunkArray } from './jito';

// ── Swap retry / backoff ───────────────────────────────────────────────────
const SWAP_BACKOFF_BASE_MS = 1_000;   // initial delay before first retry
const SWAP_BACKOFF_MAX_MS  = 16_000;  // capped at 16 s  (1→2→4→8→16)
const MAX_SWAP_ATTEMPTS    = 4;

// ── Event callback — set by sessionRunner for headless mode ─────────────────
type SwapEventCallback = (type: 'buy' | 'sell', data: {
  wallet: number; amount: string; tx: string; token: string;
}) => void;
let _swapEventCallback: SwapEventCallback | null = null;
export function setTradingEventCallback(fn: SwapEventCallback): void {
  _swapEventCallback = fn;
}
export function setTradingPaused(paused: boolean): void {
  tradingPaused = paused;
}

// Current trade strategy — set by dynamicTrade before each startTrading() call.
// Allows swapLoop and sellPhase to pick the correct sell duration per strategy
// without needing a full parameter thread-through.
let currentTradeStrategy = 'INCREASE_VOLUME_ONLY';
export function setTradeStrategy(strategy: string): void {
  currentTradeStrategy = strategy;
}

const sleepMs = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
// ─────────────────────────────────────────────────────────────────────

// Function to get all wallet keys from the .env file
const getAllWalletKeys = (): string[] => {
  const walletKeys: string[] = [];
  let walletKeyIndex = 1;
  let walletKey = process.env[`WALLET_PRIVATE_KEY_${walletKeyIndex}`];

  while (walletKey) {
    walletKeys.push(walletKey);
    walletKeyIndex++;
    walletKey = process.env[`WALLET_PRIVATE_KEY_${walletKeyIndex}`];
  }

  return walletKeys;
};

let walletKeys: string[] = [];
let adminWalletKey = '';
let tokenAddress = process.env.TOKEN_ADDRESS || '';

export const loadTradingConfig = () => {
  walletKeys = getAllWalletKeys();
  adminWalletKey = process.env.ADMIN_WALLET_PRIVATE_KEY || '';
  tokenAddress = process.env.TOKEN_ADDRESS || tokenAddress;

  if (!adminWalletKey) {
    throw new Error('ADMIN_WALLET_PRIVATE_KEY is not defined in the environment variables.');
  }

  if (!tokenAddress) {
    throw new Error('TOKEN_ADDRESS is not defined in the environment variables.');
  }

  if (walletKeys.length === 0) {
    throw new Error('No WALLET_PRIVATE_KEY_N values were found in the environment variables.');
  }
};

let poolInfoCache: PoolState | null = null;
let poolInfoReady = false;
let tokenName: string = '';
let tokenSymbol: string = '';
let tradingPaused = false;

// Track every asynchronous wallet task. The collector MUST wait for these
// promises to settle before touching a trading wallet's tokens or SOL.
let activeTradingTasks: Promise<void>[] = [];
let failedTradingTasks: unknown[] = [];
function trackTradingTasks(tasks: Promise<void>[], tradingFlag: { value: boolean }): void {
  failedTradingTasks = [];
  // A rejection handler must be attached in the SAME event-loop turn the
  // wallet task starts. Waiting until collection makes an earlier rejected
  // task an unhandled rejection that could crash with funds in its wallet.
  activeTradingTasks = tasks.map(task => task.catch(error => {
    failedTradingTasks.push(error);
    tradingFlag.value = false; // stop all other wallets as soon as one fails
  }));
}
export async function waitForTradingSettlement(): Promise<void> {
  const tasks = activeTradingTasks;
  if (tasks.length === 0) return;
  await Promise.all(tasks); // all tasks settle after immediate rejection handlers
  activeTradingTasks = [];
  const failures = failedTradingTasks;
  failedTradingTasks = [];
  if (failures.length > 0) {
    const first = failures[0];
    const detail = first instanceof Error ? first.message : String(first);
    throw new Error(`Trading handoff failed: ${failures.length} tasks rejected; original error: ${detail}`);
  }
}

/**
 * Invalidate the cached pool state.
 * Called by dynamicTrade when graduation is detected (bonding curve → PumpSwap AMM)
 * so the next lap forces fresh pool discovery.
 */
export function clearPoolCache(): void {
  poolInfoCache = null;
  poolInfoReady = false;
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const prompt = (query: string) => {
  return new Promise<string>((resolve) => rl.question(query, resolve));
};

const validateTokenAddress = async (tokenAddress: string): Promise<boolean> => {
  try {
    const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`);
    const data = await response.json();

    if (data.pairs && data.pairs.length > 0) {
      const { baseToken } = data.pairs[0];
      tokenName = baseToken.name;
      tokenSymbol = baseToken.symbol;
      return true;
    }
  } catch (err: any) {
    // DexScreener down / rate-limited — not fatal for fresh pump.fun tokens
    console.log(chalk.yellow(`DexScreener lookup failed: ${err.message} — continuing with existing token info`));
  }

  // Token not on DexScreener (fresh pump.fun launch) or DexScreener is down.
  // Not fatal — tokenName/symbol were already set during session start in index.ts.
  return tokenName.length > 0;
};

const performSwap = async (raydiumSwap: RaydiumSwap, direction: 'buy' | 'sell', amount: number, walletNumber: number): Promise<string | null> => {
  // ── Pool discovery (cached after first successful lookup) ───────────────────
  if (!poolInfoCache) {
    // DRY_RUN: skip real pool discovery — swap() intercepts before touching pool info
    if (swapConfig.DRY_RUN) {
      poolInfoCache = {
        poolType: 'AMM' as any,
        poolId: `DRY_RUN_POOL_${tokenAddress.slice(0, 8)}`,
        poolInfo: {} as any,
        pumpStage: null,
      } as any;
      poolInfoReady = true;
      console.log(chalk.gray(`[DRY-RUN] Synthetic pool assigned for ${tokenAddress.slice(0, 12)}…`));
    } else {
      try {
        console.log(chalk.yellow(`Wallet ${walletNumber} — searching for pool (DEX auto-detect)...`));
        let retries = 0;
        while (retries < swapConfig.poolSearchMaxRetries) {
          poolInfoCache = await getPoolInfoForToken(tokenAddress);
          if (poolInfoCache) {
            console.log(chalk.green(`Pool found: ${poolInfoCache.poolType} pool (${poolInfoCache.poolId})${poolInfoCache.pumpStage ? ` — ${poolInfoCache.pumpStage}` : ''}`));
            poolInfoReady = true;
            await sleepMs(3000);
            break;
          }
          retries++;
          console.log(chalk.yellow(`Pool not found, retrying... (${retries}/${swapConfig.poolSearchMaxRetries})`));
          await sleepMs(swapConfig.poolSearchRetryInterval);
        }
        if (!poolInfoCache) throw new Error('Pool not found after maximum retries');
      } catch (err: any) {
        console.error(chalk.red(`Wallet ${walletNumber} — pool discovery failed: ${err.message}`));
        return null;
      }
    }
  }

  // ── Swap with exponential backoff ─────────────────────────────────────────
  for (let attempt = 1; attempt <= MAX_SWAP_ATTEMPTS; attempt++) {
    try {
      const txid = await raydiumSwap.swap(
        direction,
        amount,
        tokenAddress,
        poolInfoCache!.poolInfo,
        poolInfoCache!.poolType,
        swapConfig.SLIPPAGE_PERCENT / 100
      );
      return txid;
    } catch (err: any) {
      const reason = err instanceof Error ? err.message : String(err);
      // Do not auto-retry after a possibly broadcast transaction. A timeout,
      // lost status lookup, or on-chain failure needs reconciliation before
      // the bot is allowed to perform a distinct second swap.
      if (/SWAP_OUTCOME_UNKNOWN|CUSTODY_OUTCOME_UNKNOWN|SWAP_ONCHAIN_FAILED|PUMPPORTAL_TX_UNSAFE|PUMP_MARKET_MINT_MISMATCH|PUMP_MARKET_UNVERIFIED|PUMP_UNSUPPORTED_QUOTE_MINT|PUMP_CURVE_COMPLETE|PUMPPORTAL_API\s*400|submitted but|Outcome UNKNOWN|PumpSwap tx failed on-chain/i.test(reason)) {
        throw new Error('Swap stopped pending manual receipt/balance reconciliation: ' + reason);
      }
      const isLast = attempt === MAX_SWAP_ATTEMPTS;
      const backoffMs = Math.min(SWAP_BACKOFF_BASE_MS * Math.pow(2, attempt - 1), SWAP_BACKOFF_MAX_MS);
      if (isLast) {
        console.error(chalk.red(`Wallet ${walletNumber} ${direction} failed after ${MAX_SWAP_ATTEMPTS} attempts: ${err.message}`));
        return null;
      }
      console.warn(chalk.yellow(`Wallet ${walletNumber} ${direction} attempt ${attempt} failed — retrying in ${backoffMs / 1000}s: ${err.message}`));
      await sleepMs(backoffMs);
    }
  }
  return null;
};

export const getTokenBalance = async (raydiumSwap: RaydiumSwap, mintAddress: string): Promise<number> => {
  // An RPC outage is not a zero balance. Returning zero here previously made
  // sell-all and trading logic silently skip still-funded wallets.
  return raydiumSwap.getTokenBalance(mintAddress);
};

const getRandomAmount = (minPercentage: number, maxPercentage: number, baseAmount: number) => {
  const minAmount = baseAmount * (minPercentage / 100);
  const maxAmount = baseAmount * (maxPercentage / 100);
  return minAmount + Math.random() * (maxAmount - minAmount);
};

const getRandomSellAmount = (minSellPercentage: number, maxSellPercentage: number, baseAmount: number) => {
  const minAmount = baseAmount * (minSellPercentage / 100);
  const maxAmount = baseAmount * (maxSellPercentage / 100);
  return minAmount + Math.random() * (maxAmount - minAmount);
};

export const getJitteredDurationMs = (baseMs: number, jitterPercent: number): number => {
  const jitterFrac = Math.max(0, jitterPercent) / 100;
  return baseMs * (1 + (Math.random() * 2 - 1) * jitterFrac);
};

export const getWalletStartOffsetMs = (walletNumber: number, randomWindowMs: number, stepMs: number): number => {
  return Math.random() * Math.max(0, randomWindowMs) + Math.max(0, walletNumber - 1) * stepMs;
};

export const swapLoop = async (walletNumber: number, globalTradingFlag: { value: boolean }) => {
  try {
    const raydiumSwap = new RaydiumSwap(swapConfig.RPC_URL, walletKeys[walletNumber - 1]!);

    console.log(chalk.cyan(`Wallet ${walletNumber} - Trading is about to begin...`));

    // Stagger wallet starts: each wallet waits a random offset so all wallets
    // don't fire buy transactions in the same block. Wallet 1 starts soonest,
    // higher-numbered wallets wait progressively longer (plus random jitter).
    const startJitterMs = getWalletStartOffsetMs(walletNumber, 1500, 800);
    await sleepMs(startJitterMs);

    while (globalTradingFlag.value) {
      const startTime = Date.now();

      // Jitter phase durations ±LAP_DURATION_JITTER_PERCENT% each lap so
      // on-chain buy/sell clusters never repeat an identical fixed-length pattern.
      // INCREASE_HOLDERS uses a short sell window (~8 s) so wallets only do 1-2 sells
      // per lap — guaranteeing they always hold a meaningful token balance for dust retention.
      const lapBuyMs  = getJitteredDurationMs(swapConfig.buyDuration, swapConfig.LAP_DURATION_JITTER_PERCENT);
      const sellBase  = currentTradeStrategy === 'INCREASE_HOLDERS'
        ? swapConfig.HOLDER_SELL_DURATION_MS
        : swapConfig.sellDuration;
      const lapSellMs = getJitteredDurationMs(sellBase, swapConfig.LAP_DURATION_JITTER_PERCENT);

      // Buy Phase
      while (globalTradingFlag.value && Date.now() - startTime < lapBuyMs) {
        if (tradingPaused) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          continue;
        }

        const solBalance = await raydiumSwap.getBalance();
        if (solBalance <= swapConfig.RENT_EXEMPT_SWAP_FEE) {
          const remaining = lapBuyMs - (Date.now() - startTime);
          if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
          console.log(chalk.yellow(`Wallet ${walletNumber} — SOL at floor (${solBalance.toFixed(6)}), skipping buys this phase`));
          break;
        }
        const buyAmount = getRandomAmount(swapConfig.minPercentage, swapConfig.maxPercentage, solBalance - swapConfig.RENT_EXEMPT_SWAP_FEE);
        const buyTxHash = await performSwap(raydiumSwap, 'buy', buyAmount, walletNumber);

        if (buyTxHash) {
          const tokenBalance = await getTokenBalance(raydiumSwap, tokenAddress);
          _swapEventCallback?.('buy', { wallet: walletNumber, amount: buyAmount.toFixed(6), tx: buyTxHash, token: tokenAddress });
          console.log(chalk.green(`Wallet ${chalk.cyan(walletNumber)} Buy ${chalk.yellow(buyAmount.toFixed(6))} SOL - Balance ${chalk.yellow(tokenBalance.toFixed(6))} ${chalk.yellow(tokenSymbol)}`));
          console.log(chalk.green(`Successful Buy https://solscan.io/tx/${buyTxHash}`));
        }

        await new Promise(resolve => setTimeout(resolve, swapConfig.loopInterval / 2));

        const solBalanceSecond = await raydiumSwap.getBalance();
        if (solBalanceSecond <= swapConfig.RENT_EXEMPT_SWAP_FEE) {
          console.log(chalk.yellow(`Wallet ${walletNumber} — SOL at floor (${solBalanceSecond.toFixed(6)}), skipping second buy`));
          break;
        }
        const buyAmountSecond = getRandomAmount(swapConfig.minPercentage, swapConfig.maxPercentage, solBalanceSecond - swapConfig.RENT_EXEMPT_SWAP_FEE);
        const buyTxHashSecond = await performSwap(raydiumSwap, 'buy', buyAmountSecond, walletNumber);

        if (buyTxHashSecond) {
          const tokenBalanceSecond = await getTokenBalance(raydiumSwap, tokenAddress);
          _swapEventCallback?.('buy', { wallet: walletNumber, amount: buyAmountSecond.toFixed(6), tx: buyTxHashSecond, token: tokenAddress });
          console.log(chalk.green(`Wallet ${chalk.cyan(walletNumber)} Buy ${chalk.yellow(buyAmountSecond.toFixed(6))} SOL - Balance ${chalk.yellow(tokenBalanceSecond.toFixed(6))} ${chalk.yellow(tokenSymbol)}`));
          console.log(chalk.green(`Successful Buy https://solscan.io/tx/${buyTxHashSecond}`));
        }
      }

      // Sell Phase
      const sellStartTime = Date.now();
      while (globalTradingFlag.value && Date.now() - sellStartTime < lapSellMs) {
        if (tradingPaused) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          continue;
        }

        const tokenBalance = await getTokenBalance(raydiumSwap, tokenAddress);
        if (tokenBalance > 0.001) {
          const sellAmount = getRandomSellAmount(swapConfig.minSellPercentage, swapConfig.maxSellPercentage, tokenBalance);
          const sellTxHash = await performSwap(raydiumSwap, 'sell', sellAmount, walletNumber);
          if (sellTxHash) {
            const solBalance = await raydiumSwap.getBalance();
            _swapEventCallback?.('sell', { wallet: walletNumber, amount: sellAmount.toFixed(6), tx: sellTxHash, token: tokenAddress });
            console.log(chalk.red(`Wallet ${chalk.cyan(walletNumber)} Sell ${chalk.yellow(sellAmount.toFixed(6))} ${chalk.yellow(tokenSymbol)} - Balance ${chalk.yellow(solBalance.toFixed(6))} SOL`));
            console.log(chalk.red(`Successful Sell https://solscan.io/tx/${sellTxHash}`));
          }

          await new Promise(resolve => setTimeout(resolve, swapConfig.loopInterval / 2));

          const tokenBalanceSecond = await getTokenBalance(raydiumSwap, tokenAddress);
          if (tokenBalanceSecond > 0.001) {
            const sellAmountSecond = getRandomSellAmount(swapConfig.minSellPercentage, swapConfig.maxSellPercentage, tokenBalanceSecond);
            const sellTxHashSecond = await performSwap(raydiumSwap, 'sell', sellAmountSecond, walletNumber);
            if (sellTxHashSecond) {
              const solBalanceSecond = await raydiumSwap.getBalance();
              _swapEventCallback?.('sell', { wallet: walletNumber, amount: sellAmountSecond.toFixed(6), tx: sellTxHashSecond, token: tokenAddress });
              console.log(chalk.red(`Wallet ${chalk.cyan(walletNumber)} Sell ${chalk.yellow(sellAmountSecond.toFixed(6))} ${chalk.yellow(tokenSymbol)} - Balance ${chalk.yellow(solBalanceSecond.toFixed(6))} SOL`));
              console.log(chalk.red(`Successful Sell https://solscan.io/tx/${sellTxHashSecond}`));
            }
          }
        } else {
          await new Promise(resolve => setTimeout(resolve, swapConfig.loopInterval));
        }
      }
    }
  } catch (error: any) {
    console.error(chalk.redBright(`Error in swap loop for wallet ${walletNumber}: ${error.message}`));
    // A wallet task that fails due to an unknown transaction outcome must not
    // resolve successfully; the custody handoff must fail closed.
    throw error;
  }
};

// ── Jito support functions ───────────────────────────────────────────────────────────────
// These only activate when JITO_ENABLED=true in .env.
// Non-Jito path (swapLoop) is completely unaffected.

// Extracted sell phase — identical to swapLoop sell logic, used by jitoTradingLoop
// so Jito and non-Jito paths share the same sell behavior.
const sellPhase = async (
  raydiumSwap: RaydiumSwap,
  walletNumber: number,
  globalTradingFlag: { value: boolean }
) => {
  const jitterFrac = swapConfig.LAP_DURATION_JITTER_PERCENT / 100;
  const sellBase  = currentTradeStrategy === 'INCREASE_HOLDERS'
    ? swapConfig.HOLDER_SELL_DURATION_MS
    : swapConfig.sellDuration;
  const lapSellMs = sellBase * (1 + (Math.random() * 2 - 1) * jitterFrac);
  const sellStartTime = Date.now();
  while (globalTradingFlag.value && Date.now() - sellStartTime < lapSellMs) {
    if (tradingPaused) {
      await sleepMs(1000);
      continue;
    }
    const tokenBalance = await getTokenBalance(raydiumSwap, tokenAddress);
    if (tokenBalance > 0.001) {
      const sellAmount = getRandomSellAmount(swapConfig.minSellPercentage, swapConfig.maxSellPercentage, tokenBalance);
      const sellTxHash = await performSwap(raydiumSwap, 'sell', sellAmount, walletNumber);
      if (sellTxHash) {
        const solBalance = await raydiumSwap.getBalance();
        _swapEventCallback?.('sell', { wallet: walletNumber, amount: sellAmount.toFixed(6), tx: sellTxHash, token: tokenAddress });
        console.log(chalk.red(`Wallet ${chalk.cyan(walletNumber)} Sell ${chalk.yellow(sellAmount.toFixed(6))} ${chalk.yellow(tokenSymbol)} - Balance ${chalk.yellow(solBalance.toFixed(6))} SOL`));
        console.log(chalk.red(`Successful Sell https://solscan.io/tx/${sellTxHash}`));
      }
      await sleepMs(swapConfig.loopInterval / 2);
      const tokenBalanceSecond = await getTokenBalance(raydiumSwap, tokenAddress);
      if (tokenBalanceSecond > 0.001) {
        const sellAmountSecond = getRandomSellAmount(swapConfig.minSellPercentage, swapConfig.maxSellPercentage, tokenBalanceSecond);
        const sellTxHashSecond = await performSwap(raydiumSwap, 'sell', sellAmountSecond, walletNumber);
        if (sellTxHashSecond) {
          const solBalanceSecond = await raydiumSwap.getBalance();
          _swapEventCallback?.('sell', { wallet: walletNumber, amount: sellAmountSecond.toFixed(6), tx: sellTxHashSecond, token: tokenAddress });
          console.log(chalk.red(`Wallet ${chalk.cyan(walletNumber)} Sell ${chalk.yellow(sellAmountSecond.toFixed(6))} ${chalk.yellow(tokenSymbol)} - Balance ${chalk.yellow(solBalanceSecond.toFixed(6))} SOL`));
          console.log(chalk.red(`Successful Sell https://solscan.io/tx/${sellTxHashSecond}`));
        }
      }
    } else {
      await sleepMs(swapConfig.loopInterval);
    }
  }
};

// Fallback: broadcast individual txs directly when a bundle fails or times out.
// Uses maxRetries:3 so a dropped tx retries at the RPC level before giving up.
const fallbackBroadcast = async (
  items: Array<{ tx: VersionedTransaction; number: number }>,
  connection: Connection
) => {
  for (const { tx, number } of items) {
    try {
      const sig = await connection.sendTransaction(tx, { maxRetries: 3 });
      console.log(chalk.green(`[FALLBACK] Wallet ${number} buy broadcast: ${sig}`));
    } catch (err: any) {
      console.error(chalk.red(`[FALLBACK] Wallet ${number} buy failed: ${err.message}`));
    }
  }
};

// Bundled buy phase — runs for buyDuration ms, coordinating all wallet txs
// into Jito bundles of 4 per interval instead of broadcasting independently.
// NOTE: PumpSwap bypasses Jito entirely — pumpportal bakes a blockhash per tx at
// request time, so parallel builds produce different blockhashes. Jito requires
// all txs in a bundle to share one blockhash → bundles would be rejected 100% of
// the time. Direct broadcast is both correct and simpler for PumpSwap.
const bundledBuyPhase = async (
  walletInstances: Array<{ swap: RaydiumSwap; number: number }>,
  adminKeypair: Keypair,
  globalTradingFlag: { value: boolean }
) => {
  if (!poolInfoCache) {
    // Pool discovery should have run during the admin seed buy in startTrading().
    // If cache is somehow missing, log and return — jitoTradingLoop will retry next iteration.
    console.error(chalk.red('[JITO] Pool info not ready — skipping bundled buy phase'));
    return;
  }

  // Jitter buy duration ±LAP_DURATION_JITTER_PERCENT% so each lap's cluster of
  // buys has a different on-chain duration, breaking the mechanical fixed pattern.
  const lapBuyMs = getJitteredDurationMs(swapConfig.buyDuration, swapConfig.LAP_DURATION_JITTER_PERCENT);
  const phaseStartTime = Date.now();
  const walletStartOffsets = new Map<number, number>(
    walletInstances.map(({ number }) => [
      number,
      getWalletStartOffsetMs(number, Math.min(lapBuyMs * 0.6, 15_000), 250),
    ])
  );

  // ── PumpSwap bypass ───────────────────────────────────────────────────────
  // pumpportal builds each tx independently with its own blockhash. Bundling
  // multiple pumpportal txs into Jito would require all txs to share one
  // blockhash — impossible without a custom co-signing flow. Fall back to direct
  // broadcast per wallet, same as the non-Jito path.
  if (poolInfoCache.poolType === 'PumpSwap') {
    const deadline = phaseStartTime + lapBuyMs;
    while (globalTradingFlag.value && Date.now() < deadline) {
      if (tradingPaused) { await sleepMs(1000); continue; }
      await Promise.all(
        walletInstances.map(async ({ swap, number }) => {
          const startOffset = walletStartOffsets.get(number) ?? 0;
          if (Date.now() - phaseStartTime < startOffset) return;
          const solBalance = await swap.getBalance();
          if (solBalance <= swapConfig.RENT_EXEMPT_SWAP_FEE) {
            console.log(chalk.yellow(`[PumpSwap] Wallet ${number} — SOL at floor (${solBalance.toFixed(6)}), skipping`));
            return;
          }
          const amount = getRandomAmount(
            swapConfig.minPercentage, swapConfig.maxPercentage,
            solBalance - swapConfig.RENT_EXEMPT_SWAP_FEE
          );
          const txid = await performSwap(swap, 'buy', amount, number);
          if (txid) {
            _swapEventCallback?.('buy', { wallet: number, amount: amount.toFixed(6), tx: txid, token: tokenAddress });
            console.log(chalk.green(`[PumpSwap] Wallet ${number} Buy ${amount.toFixed(6)} SOL → https://solscan.io/tx/${txid}`));
          }
        })
      );
      await sleepMs(swapConfig.loopInterval / 2);
    }
    return;
  }

  const connection = walletInstances[0]?.swap.connection;
  if (!connection) return;

  const deadline = phaseStartTime + lapBuyMs;

  while (globalTradingFlag.value && Date.now() < deadline) {
    if (tradingPaused) {
      await sleepMs(1000);
      continue;
    }

    // Build signed buy txs for ALL wallets concurrently (parallel balance checks + SDK calls)
    const buildResults = await Promise.allSettled(
      walletInstances.map(async ({ swap, number }) => {
        const startOffset = walletStartOffsets.get(number) ?? 0;
        if (Date.now() - phaseStartTime < startOffset) return null;
        const solBalance = await swap.getBalance();
        if (solBalance <= swapConfig.RENT_EXEMPT_SWAP_FEE) {
          console.log(chalk.yellow(`[JITO] Wallet ${number} — SOL at floor (${solBalance.toFixed(6)}), skipping`));
          return null;
        }
        const amount = getRandomAmount(
          swapConfig.minPercentage, swapConfig.maxPercentage,
          solBalance - swapConfig.RENT_EXEMPT_SWAP_FEE
        );
        const tx = await swap.buildTx(
          'buy', amount, tokenAddress,
          poolInfoCache!.poolInfo, poolInfoCache!.poolType,
          swapConfig.SLIPPAGE_PERCENT / 100
        );
        return { tx, amount, number };
      })
    );

    // Filter: keep only successful builds with a non-null result
    type BuildItem = { tx: VersionedTransaction; amount: number; number: number };
    const validBuilds = buildResults
      .filter((r): r is PromiseFulfilledResult<BuildItem> =>
        r.status === 'fulfilled' && r.value !== null
      )
      .map(r => r.value);

    if (validBuilds.length === 0) {
      await sleepMs(swapConfig.loopInterval / 2);
      continue;
    }

    // Group into bundles of 4 (5th slot = tip tx, appended inside sendJitoBundle)
    const bundleGroups = chunkArray(validBuilds, 4);
    for (const group of bundleGroups) {
      const labels = group.map(b => `W${b.number}`).join('+');
      try {
        const { bundleId, status } = await sendJitoBundle(
          group.map(g => g.tx),
          connection,
          adminKeypair
        );
        if (status === 'landed') {
          console.log(chalk.green(`[JITO] Bundle ${bundleId.slice(0, 8)}… landed | ${labels} | tip: ${swapConfig.JITO_TIP_LAMPORTS} lamports`));
          for (const b of group) {
            _swapEventCallback?.('buy', { wallet: b.number, amount: b.amount.toFixed(6), tx: bundleId, token: tokenAddress });
            console.log(chalk.green(`  Wallet ${chalk.cyan(b.number)} Buy ${chalk.yellow(b.amount.toFixed(6))} SOL`));
          }
        } else {
          // 'failed', 'invalid', or 'timeout' — fall back to direct broadcast
          console.log(chalk.yellow(`[JITO] Bundle ${bundleId.slice(0, 8)}… ${status} | ${labels} — falling back to direct broadcast`));
          await fallbackBroadcast(group.map(g => ({ tx: g.tx, number: g.number })), connection);
        }
      } catch (err: any) {
        // Network/API error — fall back immediately, don’t let one bundle failure stop others
        console.error(chalk.red(`[JITO] Bundle send error (${labels}): ${err.message} — falling back`));
        await fallbackBroadcast(group.map(g => ({ tx: g.tx, number: g.number })), connection);
      }
    }

    await sleepMs(swapConfig.loopInterval / 2);
  }
};

// Jito trading loop — runs for the full session duration, cycling buy→sell
// until globalTradingFlag.value is set to false by dynamicTrade’s timer.
// Launched (not awaited) by startTrading(), same pattern as swapLoop.
const jitoTradingLoop = async (
  walletInstances: Array<{ swap: RaydiumSwap; number: number }>,
  adminKeypair: Keypair,
  globalTradingFlag: { value: boolean }
) => {
  try {
    while (globalTradingFlag.value) {
      // 1. Bundled buy phase — all wallets coordinated, MEV-protected
      await bundledBuyPhase(walletInstances, adminKeypair, globalTradingFlag);

      // 2. Sell phase — each wallet independently (no MEV risk on sells)
      if (globalTradingFlag.value) {
        await Promise.all(
          walletInstances.map(({ swap, number }) => sellPhase(swap, number, globalTradingFlag))
        );
      }
    }
  } catch (err: any) {
    console.error(chalk.redBright(`[JITO] Trading loop error: ${err.message}`));
    throw err;
  }
};
// ──────────────────────────────────────────────────────────────────────────────────

export const sellAllTokens = async () => {
  loadTradingConfig();
  clearPoolCache();
  const pool = await getPoolInfoForToken(tokenAddress);
  if (!pool) throw new Error('Sell All: no validated market for the token; funds remain in wallets');

  // The collection phase consolidates token accounts into the admin wallet.
  // Excluding admin would silently leave the recovered tokens unsold.
  const participants = [
    { key: adminWalletKey, number: 0 },
    ...walletKeys.map((key, index) => ({ key, number: index + 1 })),
  ];
  const seen = new Set<string>();
  for (const participant of participants) {
    const swap = new RaydiumSwap(swapConfig.RPC_URL, participant.key);
    const owner = swap.keypair.publicKey.toBase58();
    if (seen.has(owner)) continue;
    seen.add(owner);
    let balance = await swap.getTokenBalance(tokenAddress); // RPC errors must propagate
    for (let attempts = 0; balance > 0.001 && attempts < 8; attempts++) {
      // A single attempt per observed balance. Do not use performSwap's
      // automatic retries: an unknown receipt may represent a landed sale.
      const signature = await swap.swap(
        'sell', balance, tokenAddress, pool.poolInfo, pool.poolType,
        swapConfig.SLIPPAGE_PERCENT / 100,
      );
      if (!signature) throw new Error('Sell All: missing confirmed transaction signature');
      let next = balance;
      for (let check = 0; check < 5; check++) {
        await sleepMs(1000);
        next = await swap.getTokenBalance(tokenAddress);
        if (next < balance) break;
      }
      if (next >= balance) {
        throw new Error('Sell All: confirmed sale did not reduce the token balance for ' + owner);
      }
      balance = next;
    }
    if (balance > 0.001) {
      throw new Error('Sell All: unsold tokens remain in wallet ' + owner + ': ' + balance);
    }
  }
  console.log(chalk.green('Sell All: verified remaining balances in admin and active trading wallets'));
};

const handleUserOptions = async () => {
  const option = await prompt('Choose an option:\n1. Restart Trading\n2. Restart Bot\n3. Sell All Tokens\n');
  switch (option) {
    case '1':
      tradingPaused = false;
      break;
    case '2':
      process.exit(0);
      break;
    case '3':
      await sellAllTokens();
      break;
    default:
      console.log(chalk.red('Invalid option. Please try again.'));
      await handleUserOptions();
  }
};

export const listenForPauseCommand = () => {
  // Guard: subprocess stdin is not a TTY (spawned with stdio: ['ignore', ...])
  if (!process.stdin.isTTY) return;

  keypress(process.stdin);

  process.stdin.on('keypress', async (ch, key) => {
    if (key && key.ctrl && key.name === 's') {
      console.log(chalk.yellow('Pausing trading...'));
      tradingPaused = true;
      await handleUserOptions();
    }
    if (key && key.ctrl && key.name === 'c') {
      process.exit();
    }
  });

  process.stdin.setRawMode(true);
  process.stdin.resume();
};

export const startTrading = async (globalTradingFlag: { value: boolean }, wallets?: WalletWithNumber[]) => {
  if (activeTradingTasks.length > 0) {
    throw new Error('Previous trading wallet tasks have not been settled; refusing overlapping session');
  }
  // Jito's builder/bundle submission is a separate transport from the
  // per-wallet DRY_RUN swap adapter. Never treat it as a nonbroadcast test.
  if (swapConfig.DRY_RUN && swapConfig.JITO_ENABLED) {
    throw new Error('Jito bundle simulation is not offline-safe; disable JITO_ENABLED for DRY_RUN');
  }
  loadTradingConfig();

  // If wallets are passed directly (lap 2+), override the env-sourced keys.
  // Fixes the critical bug where lap 2+ swapLoops read stale lap-1 private keys
  // from process.env while the newly-funded wallets sit idle and never trade.
  if (wallets && wallets.length > 0) {
    walletKeys.length = 0;
    wallets.forEach(w => walletKeys.push(w.privateKey));
  }

  const isValidToken = await validateTokenAddress(tokenAddress);

  if (!isValidToken) {
    // Token not on DexScreener AND no name/symbol from session — warn but don't kill.
    // Pool discovery will still work via on-chain detection.
    console.log(chalk.yellow('Token not yet indexed by DexScreener — trading with existing session info'));
    if (!tokenName) tokenName = tokenAddress.slice(0, 8) + '…';
    if (!tokenSymbol) tokenSymbol = 'TOKEN';
  }

  console.log(chalk.cyan(`Token: ${tokenName} (${tokenSymbol})`));

  const adminRaydiumSwap = new RaydiumSwap(swapConfig.RPC_URL, adminWalletKey);
  await performSwap(adminRaydiumSwap, 'buy', swapConfig.initialAmount, 0); // Seed swap triggers pool discovery

  if (swapConfig.JITO_ENABLED) {
    // Jito mode: buy phase bundles all wallets into groups of 4, sells stay direct.
    // jitoTradingLoop is launched without await — same non-blocking pattern as swapLoop.
    const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWalletKey));
    const walletInstances = walletKeys.map((key, i) => ({
      swap: new RaydiumSwap(swapConfig.RPC_URL, key),
      number: i + 1,
    }));
    console.log(chalk.green(
      `[JITO] Mode active — ${walletInstances.length} wallets, bundles of 4, ` +
      `tip: ${swapConfig.JITO_TIP_LAMPORTS} lamports, engine: ${swapConfig.JITO_BLOCK_ENGINE_URL}`
    ));
    trackTradingTasks([jitoTradingLoop(walletInstances, adminKeypair, globalTradingFlag)], globalTradingFlag);
  } else {
    trackTradingTasks(Array.from(
      { length: walletKeys.length },
      (_, i) => swapLoop(i + 1, globalTradingFlag),
    ), globalTradingFlag);
  }
  // listenForPauseCommand() is intentionally NOT called here.
  // It is called once at the start of dynamicTrade() to avoid duplicate
  // stdin listeners accumulating with each lap.
};
