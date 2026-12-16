import RaydiumSwap, {toSwapBaseUnits} from './RaydiumSwap';
import {executeApprovedUnifiedSpotOrder,executeApprovedUnifiedJitoBuyBundle,
  executeApprovedUnifiedJitoSellBundle,AuthorizedUnifiedFeeReceipt} from './unifiedSpotRouter';
import 'dotenv/config';
import { swapConfig } from './swapConfig';
import {recordFinalizedSlippageRejection} from './smartSlippage';
import chalk from 'chalk';
import fetch from 'node-fetch';
import readline from 'readline';
import keypress from 'keypress';
import { Keypair, PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import { getPoolInfoForToken, PoolState, selectVerifiedDexTokenMetadata } from './pool-keys';
import { resolveInitialTradingPool } from './tradingPoolStartup';
import { isUnsafeToRetrySwapError } from './tradeRetrySafety';
import { withTradingErrorContext } from './transactionErrorPropagation';
import { isFinalizedAmmV4SlippageError } from './finalizedAmmV4Slippage';
import { isFinalizedCpmmSlippageError } from './finalizedCpmmSlippage';
import { isFinalizedPumpSwapSlippageError } from './finalizedPumpSwapSlippage';
import WalletWithNumber from './wallet';
import { chunkArray } from './jito';
import { requestShutdown } from './shutdown';
import * as path from 'path';
import { configureLiveSpotJournals, verifyWritableLiveSpotJournals } from './liveSpotJournalGuard';
import {getLapBuyBudgetSol,getLapWalletSpendableSol} from './lapFeeBalance';
import {maybeTopUpForBuy} from './autoTopUp';
import {getAutoTopUpSettings} from '../lib/auto-top-up-state';
import {
  isLaunchLabTradingSession,isLaunchLabMigrationPending,
  waitForLaunchLabMarket,
} from './launch/launchLabTransition';

const describeLapFee=(fee:AuthorizedUnifiedFeeReceipt):string=>
  fee.state==='accrued'
    ?'0.5% accrued ('+fee.feeLamports+' lamports; atomic payout at lap collection)'
    :'0.5% paid '+fee.signature;


// ── Swap retry / backoff ───────────────────────────────────────────────────
const SWAP_BACKOFF_BASE_MS = 1_000;   // initial delay before first retry
const SWAP_BACKOFF_MAX_MS  = 16_000;  // capped at 16 s  (1→2→4→8→16)
const MAX_SWAP_ATTEMPTS    = 4;

// ── Event callback — set by sessionRunner for headless mode ─────────────────
type SwapEventCallback = (type: 'buy' | 'sell', data: {
  wallet: number; amount: string; tx: string; token: string; solAmount?:string;
}) => void;
const settledSolVolume=new Map<string,number>();
function emitSwapEvent(type:'buy'|'sell',data:{
  wallet:number;amount:string;tx:string;token:string;solAmount?:string
}):void{
  const exact=settledSolVolume.get(data.tx);
  settledSolVolume.delete(data.tx);
  _swapEventCallback?.(type,{
    ...data,...(Number.isFinite(exact)?{solAmount:exact!.toFixed(9)}:{}),
  });
}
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
let lastLaunchLabPhaseLogged:'curve'|'cpmm'|'pending'|null=null;
/** The same read-only graduation gate applies to standard and Jito loops.
 * A protocol-controlled migration pauses new signing, not the trading worker.
 */
async function awaitSessionLaunchLabMarket(
  conn:RaydiumSwap['connection'],flag:{value:boolean},
):Promise<{state:'curve'|'cpmm'|'stopped';pausedMs:number}>{
  if(swapConfig.DRY_RUN||!isLaunchLabTradingSession(tokenAddress))
    return {state:'curve',pausedMs:0};
  return waitForLaunchLabMarket(conn,new PublicKey(tokenAddress),
    ()=>flag.value,{
    onChange:state=>{
      if(lastLaunchLabPhaseLogged===state)return;
      lastLaunchLabPhaseLogged=state;
      if(state==='pending')console.log(chalk.yellow(
        '[LaunchLab] Raydium graduation pending; new swaps paused, wallets retained'));
      if(state==='cpmm')console.log(chalk.green(
        '[LaunchLab] Migrated CPMM verified and liquid; resuming same session'));
    },
  });
}

// ─────────────────────────────────────────────────────────────────────

/** A failed pre-sign curve quote is a genuine migration pause, not a
 * failed Jito bundle. Re-quote the SAME intended group after verified CPMM
 * readiness. Any signed, possibly sent group always stays unresolved.
 */
async function withLaunchLabMigrationRecovery<T>(
  action:()=>Promise<T>,conn:RaydiumSwap['connection'],flag:{value:boolean},
):Promise<T|null>{
  while(flag.value){
    try{return await action();}
    catch(error){
      if(!isLaunchLabTradingSession(tokenAddress)||
         !isLaunchLabMigrationPending(error)||
         Array.isArray((error as {jitoGroupSwapSignatures?:unknown})
           ?.jitoGroupSwapSignatures))throw error;
      const gate=await awaitSessionLaunchLabMarket(conn,flag);
      if(gate.state==='stopped')return null;
    }
  }
  return null;
}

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
    // An unresolved fee after a finalized swap takes priority over ordinary
    // unrelated task errors. Keep its receipt intact for reconciliation.
    const first = failures.find((error: unknown) =>
      error !== null && typeof error === 'object' &&
      (error as { feeSettlementStatus?: unknown }).feeSettlementStatus === 'unresolved',
    ) ?? failures[0];
    throw withTradingErrorContext(
      `Trading handoff failed: ${failures.length} tasks rejected`, first,
    );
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

    const identity = selectVerifiedDexTokenMetadata(data?.pairs, tokenAddress);
    if (identity) {
      tokenName = identity.name;
      tokenSymbol = identity.symbol;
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

export const performSwap = async (raydiumSwap: RaydiumSwap, direction: 'buy' | 'sell', amount: number, walletNumber: number): Promise<string | null> => {
  // Every REAL ordinary buy and sell enters the same route/execute boundary.
  // No automatic re-quote or different signed transaction after uncertainty.
  // The legacy direct adapter below is used only for DRY_RUN simulation.
  if(!swapConfig.DRY_RUN){
    // Uniform durable journal locations for regular sells, Sell All, and
    // Jito delivery. Do not silently trade without fee/custody records.
    configureLiveSpotJournals(swapConfig.SESSION_DIR);
    const tokenDecimals=direction==='buy'?9:
      await raydiumSwap.getTokenDecimals(tokenAddress);
    const inputAmountBaseUnits=toSwapBaseUnits(amount,tokenDecimals).toString();
    const request={
      owner:raydiumSwap.keypair.publicKey.toBase58(),
      tokenMint:tokenAddress,direction,inputAmountBaseUnits,tokenDecimals,
    };
    const sessionId=process.env.BOT_SESSION_ID||'standalone';

    // Every real BUY and SELL now uses the SAME Jupiter/direct-DEX route,
    // Jito transport when requested, and durable 50-bps per-swap accrual.
    // This includes ordinary wallet loops, Jito buys/sells and Sell All.
    // Never report a swap as settled until its accrual is durably recorded.
    while(true){
    try{
      const settled=await executeApprovedUnifiedSpotOrder(
        request,raydiumSwap.keypair,raydiumSwap.connection,
        {approvedFeeBps:50,sessionId,settlementMode:'lap'},{},
        swapConfig.JITO_ENABLED?'jito':'standard',
      );
      console.log(chalk.cyan('Unified '+direction+': Wallet '+walletNumber+
        ' via '+settled.plan.selectedVenue+
        ' swap '+settled.receipt.signature+
        ' | '+describeLapFee(settled.platformFee)));
      settledSolVolume.set(settled.receipt.signature,
        direction==='buy'?amount:Math.max(0,Number(settled.receipt.netSolDeltaLamports)/1_000_000_000));
      return settled.receipt.signature;
    }catch(error){
      // A migration warning is PRE-SIGN route discovery, never an unknown
      // signature. Re-read original curve and verified CPMM until ready, but
      // only for the live LaunchLab trading session and while it is running.
      if(isLaunchLabMigrationPending(error)&&
         isLaunchLabTradingSession(tokenAddress)&&currentTradingFlag?.value){
        const gate=await awaitSessionLaunchLabMarket(
          raydiumSwap.connection,currentTradingFlag);
        if(gate.state==='stopped')return null;
        continue; // fresh executable quote; same original intended amount
      }
      // The AMM v4 program finalized this specific signature as rejected for
      // slippage. It cannot have exchanged tokens and must not accrue 50bps.
      // Do not abort the other funded wallets; do not replay the failed bytes.
      // Uncertain receipts and every other finalized failure still halt.
      if (isFinalizedAmmV4SlippageError(error) ||
           isFinalizedCpmmSlippageError(error) ||
           isFinalizedPumpSwapSlippageError(error)) {
        const venue=isFinalizedAmmV4SlippageError(error)?'raydium-amm':
          isFinalizedCpmmSlippageError(error)?'raydium-cpmm':'pumpswap-amm';
        recordFinalizedSlippageRejection(venue,tokenAddress);
        console.log(chalk.yellow('Wallet '+walletNumber+
          ' — DEX order unfilled (finalized slippage); fresh quote on next trade.'));
        return null;
      }
      const code=error instanceof Error?error.message:'';
      // These errors are strictly PRE-SIGN budget checks. That wallet simply
      // stops opening buys or sells; other wallets keep their normal laps.
      // Any unclear, post-send or unfinalized outcome still halts and
      // reconciles; never dismiss a signed failure as a threshold hit.
      if(code==='UNIFIED_SPOT_APPROVED_BUY_FEE_RESERVE_INSUFFICIENT'||
         code==='UNIFIED_SPOT_LAP_SELL_NETWORK_SOL_INSUFFICIENT'){
        console.log(chalk.yellow('Wallet '+walletNumber+
          ' — fee-protected SOL threshold reached; no trade submitted.'));
        return null;
      }
      throw error;
    }
    }
  }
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
      if (isUnsafeToRetrySwapError(err)) {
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

// All ordinary / maker / holder / Jito grouped BUY phases use this same
// fee-net buying budget. SELL phases remain enabled to release SOL, but are
// guarded at the unified router against consuming accrued fee liquidity.
const minimumBuySol=0.00001;
const displayedSolForWallet=async(swap:RaydiumSwap):Promise<number>=>{
  if(swapConfig.DRY_RUN)return swap.getBalance();
  return getLapWalletSpendableSol(
    swap.connection,swap.keypair.publicKey,
    process.env.BOT_SESSION_ID||'standalone',
  );
};

const buyBudgetForWallet=async(swap:RaydiumSwap,walletNumber:number):Promise<number>=>{
  const original=swapConfig.DRY_RUN
    ?Math.max(0,(await swap.getBalance())-swapConfig.RENT_EXEMPT_SWAP_FEE)
    :await getLapBuyBudgetSol(
      swap.connection,swap.keypair.publicKey,
      process.env.BOT_SESSION_ID||'standalone',
    );
  // Both ordinary and grouped-Jito buys use the same worker-owned refill
  // check. It never retries an uncertain funding transaction.
  return maybeTopUpForBuy({
    sessionId:process.env.BOT_SESSION_ID||'standalone',
    connection:swap.connection,
    adminPrivateKey:adminWalletKey,
    walletKeypair:swap.keypair,
    walletNumber,
    buyBudgetSol:original,
    canFund:()=>currentTradingFlag?.value===true&&!tradingPaused,
  });
};

// SELL signing still needs SOL for ordinary network/priority costs. Only
// engage this guard when the customer enabled Auto Top-Up; otherwise preserve
// the pre-existing sell path. It shares the same serialized funding worker.
const ensureSellFeeFunds = async (swap: RaydiumSwap, walletNumber: number): Promise<boolean> => {
  if (!getAutoTopUpSettings(process.env.BOT_SESSION_ID || 'standalone').enabled) return true;
  const required = swapConfig.RENT_EXEMPT_SWAP_FEE * 2;
  if (await displayedSolForWallet(swap) >= required) return true;
  await buyBudgetForWallet(swap, walletNumber);
  return await displayedSolForWallet(swap) >= required;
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
      let startTime = Date.now();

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
        if(!swapConfig.DRY_RUN&&isLaunchLabTradingSession(tokenAddress)){
          const gate=await awaitSessionLaunchLabMarket(raydiumSwap.connection,globalTradingFlag);
          if(gate.state==='stopped')return;
          startTime+=gate.pausedMs;
        }
        if (tradingPaused) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          continue;
        }

        const buyBudget = await buyBudgetForWallet(raydiumSwap,walletNumber);
        if (buyBudget < minimumBuySol) {
          const remaining = lapBuyMs - (Date.now() - startTime);
          if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
          console.log(chalk.yellow(`Wallet ${walletNumber} — SOL at floor (${buyBudget.toFixed(6)}), skipping buys this phase`));
          break;
        }
        const buyAmount = Math.min(buyBudget,getRandomAmount(swapConfig.minPercentage, swapConfig.maxPercentage, buyBudget));
        if(buyAmount<minimumBuySol)break;
        const buyTxHash = await performSwap(raydiumSwap, 'buy', buyAmount, walletNumber);

        if (buyTxHash) {
          const tokenBalance = await getTokenBalance(raydiumSwap, tokenAddress);
          emitSwapEvent('buy', { wallet: walletNumber, amount: buyAmount.toFixed(6), tx: buyTxHash, token: tokenAddress });
          console.log(chalk.green(`Wallet ${chalk.cyan(walletNumber)} Buy ${chalk.yellow(buyAmount.toFixed(6))} SOL - Balance ${chalk.yellow(tokenBalance.toFixed(6))} ${chalk.yellow(tokenSymbol)}`));
          console.log(chalk.green(`Successful Buy https://solscan.io/tx/${buyTxHash}`));
        }

        await new Promise(resolve => setTimeout(resolve, swapConfig.loopInterval / 2));

        const secondBudget = await buyBudgetForWallet(raydiumSwap,walletNumber);
        if (secondBudget < minimumBuySol) {
          console.log(chalk.yellow(`Wallet ${walletNumber} — SOL at floor (${secondBudget.toFixed(6)}), skipping second buy`));
          break;
        }
        const buyAmountSecond = Math.min(secondBudget,getRandomAmount(swapConfig.minPercentage, swapConfig.maxPercentage, secondBudget));
        if(buyAmountSecond<minimumBuySol)break;
        const buyTxHashSecond = await performSwap(raydiumSwap, 'buy', buyAmountSecond, walletNumber);

        if (buyTxHashSecond) {
          const tokenBalanceSecond = await getTokenBalance(raydiumSwap, tokenAddress);
          emitSwapEvent('buy', { wallet: walletNumber, amount: buyAmountSecond.toFixed(6), tx: buyTxHashSecond, token: tokenAddress });
          console.log(chalk.green(`Wallet ${chalk.cyan(walletNumber)} Buy ${chalk.yellow(buyAmountSecond.toFixed(6))} SOL - Balance ${chalk.yellow(tokenBalanceSecond.toFixed(6))} ${chalk.yellow(tokenSymbol)}`));
          console.log(chalk.green(`Successful Buy https://solscan.io/tx/${buyTxHashSecond}`));
        }
      }

      // Sell Phase
      let sellStartTime = Date.now();
      while (globalTradingFlag.value && Date.now() - sellStartTime < lapSellMs) {
        if(!swapConfig.DRY_RUN&&isLaunchLabTradingSession(tokenAddress)){
          const gate=await awaitSessionLaunchLabMarket(raydiumSwap.connection,globalTradingFlag);
          if(gate.state==='stopped')return;
          sellStartTime+=gate.pausedMs;
        }
        if (tradingPaused) {
          await new Promise(resolve => setTimeout(resolve, 1000));
          continue;
        }

        const tokenBalance = await getTokenBalance(raydiumSwap, tokenAddress);
        if (tokenBalance > 0.001) {
          if (!await ensureSellFeeFunds(raydiumSwap, walletNumber)) {
            console.log(chalk.yellow(`Wallet ${walletNumber} — SOL needed for sell fees; refill pending or unavailable`));
            await sleepMs(swapConfig.loopInterval);
            continue;
          }
          const sellAmount = getRandomSellAmount(swapConfig.minSellPercentage, swapConfig.maxSellPercentage, tokenBalance);
          const sellTxHash = await performSwap(raydiumSwap, 'sell', sellAmount, walletNumber);
          if (sellTxHash) {
            const solBalance = await displayedSolForWallet(raydiumSwap);
            emitSwapEvent('sell', { wallet: walletNumber, amount: sellAmount.toFixed(6), tx: sellTxHash, token: tokenAddress });
            console.log(chalk.red(`Wallet ${chalk.cyan(walletNumber)} Sell ${chalk.yellow(sellAmount.toFixed(6))} ${chalk.yellow(tokenSymbol)} - Balance ${chalk.yellow(solBalance.toFixed(6))} SOL`));
            console.log(chalk.red(`Successful Sell https://solscan.io/tx/${sellTxHash}`));
          }

          await new Promise(resolve => setTimeout(resolve, swapConfig.loopInterval / 2));

          const tokenBalanceSecond = await getTokenBalance(raydiumSwap, tokenAddress);
          if (tokenBalanceSecond > 0.001) {
            const sellAmountSecond = getRandomSellAmount(swapConfig.minSellPercentage, swapConfig.maxSellPercentage, tokenBalanceSecond);
            const sellTxHashSecond = await performSwap(raydiumSwap, 'sell', sellAmountSecond, walletNumber);
            if (sellTxHashSecond) {
              const solBalanceSecond = await displayedSolForWallet(raydiumSwap);
              emitSwapEvent('sell', { wallet: walletNumber, amount: sellAmountSecond.toFixed(6), tx: sellTxHashSecond, token: tokenAddress });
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

// Use the same signed Jupiter Build + Jito transport for sells as for buys.
// The original per-wallet jittered sell windows, one/two sell attempts per
// iteration, and token-percentage choices are retained. Multiple independent
// sell wallets now share ONE admin Jito tip, just like the grouped buy phase.
export const routedJitoSellPhase = async (
  walletInstances: Array<{ swap: RaydiumSwap; number: number }>,
  adminKeypair: Keypair,
  globalTradingFlag: { value: boolean }
) => {
  const base=currentTradeStrategy==='INCREASE_HOLDERS'
    ?swapConfig.HOLDER_SELL_DURATION_MS:swapConfig.sellDuration;
  const phaseStart=Date.now();
  const endByWallet=new Map<number,number>(walletInstances.map(({number})=>[
    number,phaseStart+getJitteredDurationMs(base,swapConfig.LAP_DURATION_JITTER_PERCENT),
  ]));
  const connection=walletInstances[0]?.swap.connection;
  if(!connection)return;
  const sessionId=process.env.BOT_SESSION_ID||'standalone';
  while(globalTradingFlag.value&&walletInstances.some(({number})=>
    Date.now()<(endByWallet.get(number)??0))){
    if(!swapConfig.DRY_RUN&&isLaunchLabTradingSession(tokenAddress)){
      const gate=await awaitSessionLaunchLabMarket(connection,globalTradingFlag);
      if(gate.state==='stopped')return;
      if(gate.pausedMs)for(const [n,deadline] of endByWallet)
        endByWallet.set(n,deadline+gate.pausedMs);
    }
    if(tradingPaused){await sleepMs(1000);continue;}
    // The normal sell phase attempts up to two sells for each active wallet.
    // Splitting those attempts into ordered batches preserves that behavior.
    for(let attempt=0;attempt<2;attempt++){
      if(!globalTradingFlag.value||tradingPaused)break;
      const eligible=walletInstances.filter(({number})=>
        Date.now()<(endByWallet.get(number)??0));
      for(const group of chunkArray(eligible,4)){
        if(!globalTradingFlag.value||tradingPaused)break;
        const attempts=await Promise.allSettled(group.map(async({swap,number})=>{
          const tokenBalance=await getTokenBalance(swap,tokenAddress);
          if(tokenBalance<=0.001)return null;
          if(!await ensureSellFeeFunds(swap,number))return null;
          const amount=getRandomSellAmount(
            swapConfig.minSellPercentage,swapConfig.maxSellPercentage,tokenBalance);
          const decimals=await swap.getTokenDecimals(tokenAddress);
          const units=toSwapBaseUnits(amount,decimals);
          if(units.isZero())return null;
          return {number,amount,request:{
            owner:swap.keypair.publicKey.toBase58(),
            tokenMint:tokenAddress,direction:'sell' as const,
            inputAmountBaseUnits:units.toString(),tokenDecimals:decimals,
          },signer:swap.keypair};
        }));
        const preflightError=attempts.find(
          (r):r is PromiseRejectedResult=>r.status==='rejected');
        if(preflightError)throw withTradingErrorContext(
          'JITO_SELL_GROUP_PREPARATION_FAILED',preflightError.reason);
        const ready=attempts
          .filter((r):r is PromiseFulfilledResult<{
            number:number;amount:number;
            request:{owner:string;tokenMint:string;direction:'sell';
              inputAmountBaseUnits:string;tokenDecimals:number};
            signer:Keypair;
          }|null>=>r.status==='fulfilled')
          .map(r=>r.value).filter((v):v is NonNullable<typeof v>=>v!==null);
        if(!ready.length)continue;
        const byOwner=new Map(ready.map(item=>[item.request.owner,item]));
        const reportVerified=(trades:Awaited<ReturnType<
          typeof executeApprovedUnifiedJitoSellBundle>>['trades'])=>{
          for(const trade of trades){
            const item=byOwner.get(trade.owner);
            if(!item)throw Error('JITO_SELL_GROUP_SETTLED_UNKNOWN_WALLET');
            settledSolVolume.set(trade.receipt.signature,
              Math.max(0,Number(trade.receipt.netSolDeltaLamports)/1_000_000_000));
            emitSwapEvent('sell',{
              wallet:item.number,amount:item.amount.toFixed(6),
              tx:trade.receipt.signature,token:tokenAddress,
            });
            console.log(chalk.red('[JITO] Wallet '+item.number+
              ' unified grouped sell '+item.amount.toFixed(6)+
              ' token: '+trade.receipt.signature+' | '+
              describeLapFee(trade.platformFee)));
          }
        };
        let settled:Awaited<ReturnType<typeof executeApprovedUnifiedJitoSellBundle>>;
        try{
          const result=await withLaunchLabMigrationRecovery(()=>
          executeApprovedUnifiedJitoSellBundle(
            ready.map(({request,signer})=>({request,signer})),
            connection,adminKeypair,
            {approvedFeeBps:50,sessionId,settlementMode:'lap'},
          ),connection,globalTradingFlag);
        if(!result)return;
        settled=result;
        }catch(error){
          const code=error instanceof Error?error.message:'';
          const signed=(error as {jitoGroupSwapSignatures?:unknown})
            ?.jitoGroupSwapSignatures;
          // Only skip definitively pre-sign SOL budget failures. Once signed,
          // an uncertain Jito receipt must stop the phase without a resend.
          if(!Array.isArray(signed)&&(
            code==='UNIFIED_SPOT_LAP_SELL_NETWORK_SOL_INSUFFICIENT'||
            code==='UNIFIED_SPOT_JITO_TIP_AND_TRADE_SOL_UNFUNDED')){
            console.log(chalk.yellow('[JITO] Sell network reserve reached; group skipped.'));
            continue;
          }
          const verified=(error as {jitoVerifiedTrades?:unknown})?.jitoVerifiedTrades;
          if(Array.isArray(verified)&&verified.length)reportVerified(verified);
          throw error;
        }
        reportVerified(settled.trades);
        console.log(chalk.green('[JITO] Unified sell bundle '+settled.bundleId+
          ' verified with '+settled.trades.length+' swaps and one admin tip'));
      }
      if(attempt===0&&globalTradingFlag.value)
        await sleepMs(swapConfig.loopInterval/2);
    }
    if(globalTradingFlag.value)await sleepMs(swapConfig.loopInterval/2);
  }
};

// Existing Jito buy strategy, now fully routed through the authorized
// unified Jupiter Build planner and approved per-swap 50-bps fee collector.
// Preserve wallet staggering, buy phase duration, jitter, and up-to-four
// independently signed swaps per ATOMIC Jito bundle. The admin wallet pays
// ONE tip per bundle (not a tip charged to each child wallet).
export const routedJitoBuyPhase = async (
  walletInstances: Array<{ swap: RaydiumSwap; number: number }>,
  adminKeypair: Keypair,
  globalTradingFlag: { value: boolean }
) => {
  const lapBuyMs = getJitteredDurationMs(swapConfig.buyDuration, swapConfig.LAP_DURATION_JITTER_PERCENT);
  const phaseStartTime = Date.now();
  const walletStartOffsets = new Map<number, number>(
    walletInstances.map(({ number }) => [
      number,
      getWalletStartOffsetMs(number, Math.min(lapBuyMs * 0.6, 15_000), 250),
    ])
  );
  const connection = walletInstances[0]?.swap.connection;
  if (!connection) return;
  let deadline = phaseStartTime + lapBuyMs;
  while (globalTradingFlag.value && Date.now() < deadline) {
    if(!swapConfig.DRY_RUN&&isLaunchLabTradingSession(tokenAddress)){
      const gate=await awaitSessionLaunchLabMarket(connection,globalTradingFlag);
      if(gate.state==='stopped')return;
      deadline+=gate.pausedMs;
    }
    if (tradingPaused) {
      await sleepMs(1000);
      continue;
    }
    const eligible = walletInstances.filter(({ number }) =>
      Date.now() - phaseStartTime >= (walletStartOffsets.get(number) ?? 0)
    );
    if (eligible.length === 0) {
      await sleepMs(swapConfig.loopInterval / 2);
      continue;
    }
    // Quote/preflight each group only when due. NEVER cache executable
    // Jupiter Build transactions across groups or into the next lap.
    for (const group of chunkArray(eligible, 4)) {
      if (!globalTradingFlag.value || Date.now() >= deadline) break;
      const attempts = await Promise.allSettled(group.map(async ({ swap, number }) => {
        const buyBudget=await buyBudgetForWallet(swap,number);
        if(buyBudget<minimumBuySol)return null;
        const amount=Math.min(buyBudget,getRandomAmount(
          swapConfig.minPercentage,swapConfig.maxPercentage,buyBudget));
        if(amount<minimumBuySol)return null;
        const request = {
          owner:swap.keypair.publicKey.toBase58(),
          tokenMint:tokenAddress,
          direction:'buy' as const,
          inputAmountBaseUnits:toSwapBaseUnits(amount,9).toString(),
          tokenDecimals:9,
        };
        return {number,amount,request,signer:swap.keypair};
      }));
      const preflightError=attempts.find(
        (r):r is PromiseRejectedResult=>r.status==='rejected');
      if(preflightError)throw withTradingErrorContext(
        'JITO_GROUP_PREPARATION_FAILED',preflightError.reason);
      const ready=attempts
        .filter((r):r is PromiseFulfilledResult<{
          number:number;amount:number;
          request:{owner:string;tokenMint:string;direction:'buy';
            inputAmountBaseUnits:string;tokenDecimals:number};
          signer:Keypair
        }|null>=>r.status==='fulfilled')
        .map(r=>r.value).filter((value):value is NonNullable<typeof value>=>value!==null);
      if(!ready.length)continue;

      // The router owns route selection, signed Jupiter Build policies,
      // grouped Jito delivery, finalized swap receipts AND 0.5% accruals.
      // A single unknown receipt halts subsequent groups, never retries.
      const byOwner=new Map(ready.map(item=>[item.request.owner,item]));
      const reportVerified=(trades:Awaited<ReturnType<
        typeof executeApprovedUnifiedJitoBuyBundle>>['trades'])=>{
      for(const trade of trades){
        const item=byOwner.get(trade.owner);
        if(!item)throw Error('JITO_GROUP_SETTLED_UNKNOWN_WALLET');
        emitSwapEvent('buy',{
          wallet:item.number,amount:item.amount.toFixed(6),
          tx:trade.receipt.signature,token:tokenAddress,
          solAmount:item.amount.toFixed(9),
        });
        console.log(chalk.green(
          '[JITO] Wallet '+item.number+' unified grouped buy '+item.amount.toFixed(6)+
          ' SOL: '+trade.receipt.signature+
          ' | '+describeLapFee(trade.platformFee),
        ));
      }
      };
      let settled:Awaited<ReturnType<typeof executeApprovedUnifiedJitoBuyBundle>>;
      try{
        const result=await withLaunchLabMigrationRecovery(()=>
          executeApprovedUnifiedJitoBuyBundle(
            ready.map(({request,signer})=>({request,signer})),
            connection,adminKeypair,
            {approvedFeeBps:50,sessionId:process.env.BOT_SESSION_ID||'standalone',settlementMode:'lap'},
          ),connection,globalTradingFlag);
        if(!result)return;
        settled=result;
      }catch(error){
        const code=error instanceof Error?error.message:'';
        const signed=(error as {jitoGroupSwapSignatures?:unknown})
          ?.jitoGroupSwapSignatures;
        // This Jito group was rejected BEFORE any signature could be sent:
        // skip the underfunded group, without interrupting all other wallets.
        // Never skip an ambiguous signed bundle or partial fee settlement.
        if(!Array.isArray(signed)&&(
          code==='UNIFIED_SPOT_APPROVED_BUY_FEE_RESERVE_INSUFFICIENT' ||
          code==='UNIFIED_SPOT_JITO_TIP_AND_TRADE_SOL_UNFUNDED')){
          console.log(chalk.yellow(
            '[JITO] Pre-sign fee-protected threshold reached; group skipped.'));
          continue;
        }
        // Preserve successful, fully fee-settled child receipts in the feed
        // even when another member of the same atomic bundle has an
        // unrecorded accrual. Never label the unrecorded member as complete.
        const verified=(error as {jitoVerifiedTrades?:unknown})?.jitoVerifiedTrades;
        if(Array.isArray(verified)&&verified.length){
          reportVerified(verified);
        }
        throw error;
      }
      reportVerified(settled.trades);
      console.log(chalk.green('[JITO] Unified bundle '+settled.bundleId+
        ' verified with '+settled.trades.length+' swaps and one admin tip'));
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
      // 1. Only the approved Jupiter router can build/submit/settle Jito buys.
      await routedJitoBuyPhase(walletInstances, adminKeypair, globalTradingFlag);

      // 2. Sell phase — the same approved Jupiter/Jito router settles sells.
      if (globalTradingFlag.value) {
        await routedJitoSellPhase(walletInstances,adminKeypair,globalTradingFlag);
      }
    }
  } catch (err: any) {
    console.error(chalk.redBright(`[JITO] Trading loop error: ${err.message}`));
    throw err;
  }
};
// ──────────────────────────────────────────────────────────────────────────────────

/**
 * Execute the explicitly requested Sell All command through the funded-tested
 * automatic Raydium CPMM/Jupiter Order/Jupiter Build selector when its durable
 * journal is available. No trade is inferred from a quote. If all forward
 * routes fail BEFORE signing, retain the existing validated direct DEX sell.
 * Never fall back after any forward execution attempt: its signature may land.
 */
export const sellAllTokens = async () => {
  loadTradingConfig();
  clearPoolCache();
  let directPool:PoolState|null = null;

  // The forward adapter writes an independent wallet-wide replay lock and
  // shares the session's signed-transaction journal for restart reconciliation.
  // If the configured session directory is not persistent, use the existing
  // signed direct adapter rather than create misleading /tmp replay locks.
  const sessionDir = swapConfig.SESSION_DIR;
  const persistentSession = !swapConfig.DRY_RUN && path.isAbsolute(sessionDir) &&
    !sessionDir.startsWith('/tmp') && !sessionDir.startsWith('/var/tmp') &&
    !sessionDir.includes('..');
  if(persistentSession){
    configureLiveSpotJournals(sessionDir);
  }

  // Finality-checked raw SPL balances, not rounded JavaScript display
  // amounts, decide whether a wallet is really fully liquidated.
  const finalizedTokenUnits=async(swap:RaydiumSwap,owner:string):Promise<bigint>=>{
    const accounts=await swap.connection.getParsedTokenAccountsByOwner(
      swap.keypair.publicKey,{mint:new PublicKey(tokenAddress)},'finalized');
    let total=0n;
    for(const row of accounts.value){
      const parsed=row.account.data;
      if(!('parsed' in parsed)||parsed.parsed?.info?.mint!==tokenAddress||
         parsed.parsed?.info?.owner!==owner)
        throw Error('SELL_ALL_TOKEN_ACCOUNT_IDENTITY_MISMATCH');
      const raw=parsed.parsed.info.tokenAmount?.amount;
      if(typeof raw!=='string'||!/^(0|[1-9][0-9]*)$/.test(raw))
        throw Error('SELL_ALL_TOKEN_ACCOUNT_AMOUNT_INVALID');
      total+=BigInt(raw);
    }
    return total;
  };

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
    let balance = await swap.getTokenBalance(tokenAddress);
    for (let attempts = 0; balance > 0.001 && attempts < 8; attempts++) {
      let signature:string|undefined;
      if(!swapConfig.DRY_RUN){
        if(!persistentSession)
          throw Error('UNIFIED_SPOT_PERSISTENT_SESSION_DIR_REQUIRED');
        // Raw SPL units are mandatory: display balances can lose precision.
        const exactUnits=await finalizedTokenUnits(swap,owner);
        if(exactUnits<=0n)break;
        const tokenDecimals=await swap.getTokenDecimals(tokenAddress);
        const result=await executeApprovedUnifiedSpotOrder({
          owner,tokenMint:tokenAddress,direction:'sell',
          inputAmountBaseUnits:exactUnits.toString(),tokenDecimals,
        },swap.keypair,swap.connection,{
          approvedFeeBps:50,
          sessionId:process.env.BOT_SESSION_ID||'standalone',
        },{},swapConfig.JITO_ENABLED?'jito':'standard');
        signature=result.receipt.signature;
        console.log(chalk.green('Sell All: unified finalized '+
          result.plan.selectedVenue+' signature '+signature+
          ' | '+describeLapFee(result.platformFee)));
      }else{
        // Offline simulation remains a direct in-memory balance operation.
        if(!directPool){
          directPool=await getPoolInfoForToken(tokenAddress);
          if(!directPool)throw Error('DRY_RUN_POOL_UNAVAILABLE');
        }
        signature=await swap.swap(
          'sell',balance,tokenAddress,directPool.poolInfo,directPool.poolType,
          swapConfig.SLIPPAGE_PERCENT/100);
      }
      if(!signature)throw Error('Sell All: no verified finalized transaction signature');
      let next=balance;
      for(let check=0;check<5;check++){
        await sleepMs(1000);
        next=await swap.getTokenBalance(tokenAddress);
        if(next<balance)break;
      }
      if(next>=balance)
        throw Error('Sell All: finalized sale did not reduce token balance for '+owner);
      balance=next;
    }
    // In live mode even ONE unsold SPL base unit prevents a claim of full
    // liquidation. Dust is not automatically resubmitted at uneconomic sizes.
    if(!swapConfig.DRY_RUN){
      const residual=await finalizedTokenUnits(swap,owner);
      if(residual>0n)
        throw Error('SELL_ALL_RESIDUAL_TOKEN_BASE_UNITS_UNSOLD: '+owner+
          ' has '+residual.toString()+' raw token units');
    }else if(balance>0){
      throw Error('SELL_ALL_SIMULATED_RESIDUAL_TOKEN_UNSOLD: '+owner+': '+balance);
    }
  }
  console.log(chalk.green('Sell All: finalized raw token balances verify zero for every enumerated wallet'));
};

const handleUserOptions = async (tradingFlag?: { value: boolean }) => {
  const option = await prompt('Choose an option:\n1. Restart Trading\n2. Restart Bot\n3. Sell All Tokens\n');
  switch (option) {
    case '1':
      tradingPaused = false;
      break;
    case '2':
      requestShutdown();
      if (tradingFlag) tradingFlag.value = false;
      tradingPaused = false;
      console.log(chalk.yellow('Stopping safely: awaiting wallet tasks and recovery.'));
      break;
    case '3':
      await sellAllTokens();
      break;
    default:
      console.log(chalk.red('Invalid option. Please try again.'));
      await handleUserOptions(tradingFlag);
  }
};

let pauseKeyHandlerInstalled = false;
let pauseKeyHandler: ((ch: string, key: any) => void) | null = null;
let currentTradingFlag: { value: boolean } | undefined;
export const listenForPauseCommand = (tradingFlag?: { value: boolean }) => {
  currentTradingFlag = tradingFlag;
  if (pauseKeyHandlerInstalled) return;
  // Guard: subprocess stdin is not a TTY (spawned with stdio: ['ignore', ...])
  if (!process.stdin.isTTY) return;
  pauseKeyHandlerInstalled = true;

  keypress(process.stdin);

  pauseKeyHandler = async (ch, key) => {
    if (key && key.ctrl && key.name === 's') {
      console.log(chalk.yellow('Pausing trading...'));
      tradingPaused = true;
      await handleUserOptions(currentTradingFlag);
    }
    if (key && key.ctrl && key.name === 'c') {
      requestShutdown();
      if (currentTradingFlag) currentTradingFlag.value = false;
      tradingPaused = false;
      console.log(chalk.yellow('Shutdown requested: draining in-flight work before recovery.'));
    }
  };
  process.stdin.on('keypress', pauseKeyHandler);

  process.stdin.setRawMode(true);
  process.stdin.resume();
};

/** Restore terminal state only after the entire CLI lifecycle has settled. */
export function stopListeningForPauseCommand(): void {
  if (pauseKeyHandler) process.stdin.removeListener('keypress', pauseKeyHandler);
  pauseKeyHandler = null;
  pauseKeyHandlerInstalled = false;
  currentTradingFlag = undefined;
  if (process.stdin.isTTY && process.stdin.isRaw) {
    process.stdin.setRawMode(false);
  }
  rl.close();
  process.stdin.pause();
}

export const startTrading = async (globalTradingFlag: { value: boolean }, wallets?: WalletWithNumber[]) => {
  if (activeTradingTasks.length > 0) {
    throw new Error('Previous trading wallet tasks have not been settled; refusing overlapping session');
  }
  // Jito's builder/bundle submission is a separate transport from the
  // per-wallet DRY_RUN swap adapter. Never treat it as a nonbroadcast test.
  if (swapConfig.DRY_RUN && swapConfig.JITO_ENABLED) {
    throw new Error('Jito bundle simulation is not offline-safe; disable JITO_ENABLED for DRY_RUN');
  }
  // Verify all journal paths and fsync capability BEFORE any Jito
  // Build transaction can be submitted, rather than only during cleanup.
  if (!swapConfig.DRY_RUN) {
    verifyWritableLiveSpotJournals(swapConfig.SESSION_DIR);
  }
  loadTradingConfig();
  // Headless workers never install a stdin listener, but the same live flag
  // must still stop any LaunchLab migration wait before recovery starts.
  currentTradingFlag=globalTradingFlag;
  lastLaunchLabPhaseLogged=null;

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

  // Dry-run retains its synthetic/direct pool validation. Every live
  // purchase or sale (including Jito) instead prepares a fresh executable
  // quote inside the unified Jupiter router. Requiring a legacy direct pool
  // here would incorrectly reject tokens that Jupiter can already route.
  if(swapConfig.DRY_RUN){
    poolInfoCache = await resolveInitialTradingPool({
      tokenMint: tokenAddress,
      dryRun: swapConfig.DRY_RUN,
      maxRetries: swapConfig.poolSearchMaxRetries,
      retryIntervalMs: swapConfig.poolSearchRetryInterval,
      lookup: getPoolInfoForToken,
    });
    console.log(chalk.green(`Read-only venue ready: ${poolInfoCache.poolType} (${poolInfoCache.poolId})`));
  }else{
    // Standard execution quotes Jupiter and direct DEX candidates itself.
    // Do not insist on an already-known direct pool before quoting Jupiter.
    poolInfoCache=null;
    console.log(chalk.cyan('Unified spot engine ready: route discovered for each buy/sell'));
  }
  poolInfoReady = true;

  if (swapConfig.JITO_ENABLED) {
    // Both buy and sell legs use the approved Jupiter router with 50-bps
    // fee settlement. Grouped buys retain one ADMIN tip per 1-4 swaps.
    const adminKeypair=Keypair.fromSecretKey(bs58.decode(adminWalletKey));
    const walletInstances = walletKeys.map((key, i) => ({
      swap: new RaydiumSwap(swapConfig.RPC_URL, key),
      number: i + 1,
    }));
    console.log(chalk.green(
      `[JITO] Unified router active — ${walletInstances.length} wallets, up to 4 swaps per atomic Jito bundle, one admin tip, ` +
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
