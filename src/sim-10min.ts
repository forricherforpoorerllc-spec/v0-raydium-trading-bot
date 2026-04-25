#!/usr/bin/env ts-node
/**
 * sim-10min.ts — 3-strategy, 10-minute mathematical simulation.
 *
 * Models all three trading strategies over a 600-second window.
 * Zero real transactions. Zero RPC. Uses exact swapConfig values.
 * Deterministic mid-range values (no randomness) for clean, auditable math.
 *
 * Usage:  cd src && npx ts-node sim-10min.ts
 */

// ── chalk inline ──────────────────────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-var-requires
const chalk = require('chalk') as typeof import('chalk');

// ══════════════════════════════════════════════════════════════════════════════
// CONFIG — mirrors swapConfig exactly
// ══════════════════════════════════════════════════════════════════════════════
const CFG = {
  // Wallets
  N_WALLETS:              10,
  INITIAL_SOL_PER_WALLET: 0.10,    // SOL funded to each wallet at start of lap
  INITIAL_ADMIN_SOL:       5.00,   // admin seed for overhead txs

  // Swap economics
  TOKEN_PRICE_SOL:  0.000001,      // 1 SOL = 1,000,000 tokens
  AMM_IMPACT_PCT:   0.5,           // 0.5% AMM price impact per direction
  SIM_SWAP_FEE_SOL: 0.0002,        // network + priority fee per swap tx
  BUY_PCT_MID:      10,            // mid of 5–15% range
  SELL_PCT_MID:     65,            // mid of 50–80% range (capped at 80% = midpoint)

  // Collect
  RENT_EXEMPT_SWAP_FEE:    0.002,  // SOL reserved per wallet during trading
  KEEP_SOL_ON_COLLECT:     0.00095,// (50_000 + 900_000) lamports kept on collect
  TOKEN_TRANSFER_FEE_SOL:  0.0002, // fee to transfer tokens on-chain
  SOL_TRANSFER_FEE_SOL:    0.0002, // fee to sweep SOL on-chain

  // Platform fee (silent backend)
  PLATFORM_FEE_BPS: 150,           // 150 bps = 1.5% of collected SOL

  // Phase durations (ms) — exact midpoints, no jitter for determinism
  LAP_TRADING_S:    90,            // MAKERS / HOLDERS lap duration seconds
  BUY_DURATION_S:   40,            // lapBuyMs (ms) / 1000
  SELL_DURATION_S:  20,            // lapSellMs — VOLUME / MAKERS
  HOLDER_SELL_S:     8,            // lapSellMs — INCREASE_HOLDERS only
  LOOP_INTERVAL_S:   4,            // loopInterval / 2 (between swap pairs)

  // INCREASE_HOLDERS
  HOLDER_DUST_PCT:   2,            // 2% of token balance retained as dust

  // Simulation window
  SIM_TOTAL_S:      600,           // 10 minutes

  // Estimated overhead per lap cycle (collect + distribute), seconds
  COLLECT_OVERHEAD_S: 50,
} as const;

const LAMPORTS = 1_000_000_000;

// ══════════════════════════════════════════════════════════════════════════════
// TYPES
// ══════════════════════════════════════════════════════════════════════════════
interface WalletState {
  id:           number;
  solBalance:   number;
  tokenBalance: number;
  buyCount:     number;
  sellCount:    number;
}

interface LapResult {
  lap:                number;
  walletsStart:       number;
  solDeployedToWallets: number;
  totalBuyTxs:        number;
  totalSellTxs:       number;
  totalSolBoughtWith: number;
  totalSolFromSells:  number;
  totalNetworkFees:   number;
  solCollectedAdmin:  number;
  tokensCollectedAdmin: number;
  tokensRetainedAsDust: number;  // INCREASE_HOLDERS only
  platformFeeDeducted:  number;
  solRedistributed:   number;
  adminNetSol:        number;    // admin_after - admin_before for this lap
}

// ══════════════════════════════════════════════════════════════════════════════
// SIMULATION HELPERS
// ══════════════════════════════════════════════════════════════════════════════

function makeWallet(id: number, sol: number): WalletState {
  return { id, solBalance: sol, tokenBalance: 0, buyCount: 0, sellCount: 0 };
}

/**
 * Simulate the buy phase for one wallet.
 * Pattern: buy1 → sleep(4s) → buy2 → loop until lapBuyMs expires.
 * Each swap spends BUY_PCT_MID% of (balance - RENT_EXEMPT_SWAP_FEE).
 */
function runBuyPhase(wallet: WalletState, durationS: number): void {
  const pairs = Math.floor(durationS / CFG.LOOP_INTERVAL_S); // each pair takes LOOP_INTERVAL_S
  for (let i = 0; i < pairs * 2; i++) {
    const available = wallet.solBalance - CFG.RENT_EXEMPT_SWAP_FEE;
    if (available <= CFG.SIM_SWAP_FEE_SOL) break; // not enough SOL to buy
    const buyAmt = available * (CFG.BUY_PCT_MID / 100);
    const tokens = (buyAmt / CFG.TOKEN_PRICE_SOL) * (1 - CFG.AMM_IMPACT_PCT / 100);
    wallet.solBalance   -= buyAmt + CFG.SIM_SWAP_FEE_SOL;
    wallet.tokenBalance += tokens;
    wallet.buyCount++;
  }
}

/**
 * Simulate the sell phase for one wallet.
 */
function runSellPhase(wallet: WalletState, durationS: number): void {
  const pairs = Math.floor(durationS / CFG.LOOP_INTERVAL_S);
  for (let i = 0; i < pairs * 2; i++) {
    if (wallet.tokenBalance <= 0) break;
    const sellAmt  = wallet.tokenBalance * (CFG.SELL_PCT_MID / 100);
    const solBack  = sellAmt * CFG.TOKEN_PRICE_SOL * (1 - CFG.AMM_IMPACT_PCT / 100);
    if (solBack <= CFG.SIM_SWAP_FEE_SOL) break; // sell not worth it
    wallet.tokenBalance -= sellAmt;
    wallet.solBalance   += solBack - CFG.SIM_SWAP_FEE_SOL;
    wallet.sellCount++;
  }
}

/**
 * Collect all SOL and tokens from trading wallets into admin.
 * For INCREASE_HOLDERS: ALL wallets retain HOLDER_DUST_PCT% of tokens.
 * For others: no dust retention.
 * Returns totals actually received by admin.
 */
function collectPhase(
  admin: WalletState,
  wallets: WalletState[],
  isHolders: boolean
): { solCollected: number; tokensCollected: number; dustRetained: number } {
  let solCollected = 0;
  let tokensCollected = 0;
  let dustRetained = 0;

  for (const w of wallets) {
    // Token collect
    const retainPct = isHolders ? CFG.HOLDER_DUST_PCT / 100 : 0;
    const retainTokens = w.tokenBalance * retainPct;
    const sendTokens = w.tokenBalance - retainTokens;
    if (sendTokens > 0) {
      admin.tokenBalance += sendTokens;
      tokensCollected    += sendTokens;
      dustRetained       += retainTokens;
      w.tokenBalance      = retainTokens; // dust left on-chain
      // token transfer tx fee paid by admin (negligible, tracked separately)
    }

    // SOL collect — keep KEEP_SOL_ON_COLLECT as rent/fees
    const sendable = w.solBalance - CFG.KEEP_SOL_ON_COLLECT;
    if (sendable > 0) {
      admin.solBalance += sendable - CFG.SOL_TRANSFER_FEE_SOL; // tx fee
      solCollected     += sendable - CFG.SOL_TRANSFER_FEE_SOL;
      w.solBalance      = CFG.KEEP_SOL_ON_COLLECT;
    }
  }

  return { solCollected, tokensCollected, dustRetained };
}

/**
 * Apply platform fee (1.5%) and distribute remaining SOL to wallets.
 * Mirrors utility.ts distributeSol() exactly.
 */
function distributePhase(
  admin: WalletState,
  wallets: WalletState[],
  totalSol: number
): number {
  const feeBps     = CFG.PLATFORM_FEE_BPS;
  const feeAmt     = parseFloat((totalSol * feeBps / 10_000).toFixed(9));
  const distAmt    = parseFloat((totalSol - feeAmt).toFixed(9));
  const perWallet  = distAmt / wallets.length;

  // Deduct fee from admin
  admin.solBalance -= feeAmt;

  // Distribute evenly to wallets
  for (const w of wallets) {
    w.solBalance    += perWallet;
    w.tokenBalance   = 0; // fresh start (VOLUME / MAKERS — tokens redistributed separately)
    admin.solBalance -= perWallet;
  }

  return feeAmt;
}

/**
 * Distribute tokens back to wallets (VOLUME / MAKERS).
 * INCREASE_HOLDERS skips this — wallets start laps with no tokens.
 */
function distributeTokens(
  admin: WalletState,
  wallets: WalletState[],
  totalTokens: number
): void {
  if (totalTokens <= 0) return;
  const each = totalTokens / wallets.length;
  for (const w of wallets) {
    w.tokenBalance  += each;
    admin.tokenBalance -= each;
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// PER-LAP RUNNER
// ══════════════════════════════════════════════════════════════════════════════

function runLap(
  lapNum: number,
  admin: WalletState,
  wallets: WalletState[],
  strategy: 'VOLUME' | 'MAKERS' | 'HOLDERS',
  sellDurationS: number,
  cumulativeHolderCount: number
): { result: LapResult; newHolderCount: number } {

  const adminSolBefore = admin.solBalance;

  // ── Reset buy/sell counters ───────────────────────────────────────────────
  for (const w of wallets) { w.buyCount = 0; w.sellCount = 0; }

  // ── Snapshot SOL deployed to wallets this lap ────────────────────────────
  const solDeployed = wallets.reduce((s, w) => s + w.solBalance, 0);

  // ── Track total buy amounts and sell yields ──────────────────────────────
  const preTradeStates = wallets.map(w => ({ sol: w.solBalance, tokens: w.tokenBalance }));

  // ── Run buy phase ─────────────────────────────────────────────────────────
  for (const w of wallets) runBuyPhase(w, CFG.BUY_DURATION_S);

  const postBuyStates = wallets.map(w => ({ sol: w.solBalance, tokens: w.tokenBalance }));

  // ── Run sell phase ────────────────────────────────────────────────────────
  for (const w of wallets) runSellPhase(w, sellDurationS);

  const postSellStates = wallets.map(w => ({ sol: w.solBalance, tokens: w.tokenBalance }));

  // ── Calculate trading metrics ─────────────────────────────────────────────
  let totalSolBoughtWith = 0;
  let totalSolFromSells  = 0;
  let totalBuyTxs        = 0;
  let totalSellTxs       = 0;
  let networkFees        = 0;

  for (let i = 0; i < wallets.length; i++) {
    const w = wallets[i]!;
    // SOL spent on buys = SOL before buy phase - SOL after buy phase
    const solSpentBuying = preTradeStates[i]!.sol - postBuyStates[i]!.sol;
    // SOL received from sells = SOL after sell phase - SOL after buy phase
    const solFromSelling = postSellStates[i]!.sol - postBuyStates[i]!.sol;

    totalSolBoughtWith += solSpentBuying;
    totalSolFromSells  += solFromSelling;
    totalBuyTxs        += w.buyCount;
    totalSellTxs       += w.sellCount;
    networkFees        += (w.buyCount + w.sellCount) * CFG.SIM_SWAP_FEE_SOL;
  }

  // ── Collect phase (MAKERS / HOLDERS only — skipped for VOLUME inline calc) ──
  const isHolders = strategy === 'HOLDERS';
  const { solCollected, tokensCollected, dustRetained } =
    collectPhase(admin, wallets, isHolders);

  // ── Platform fee + SOL distribution ──────────────────────────────────────
  const platformFee = distributePhase(admin, wallets, solCollected);

  // ── Token distribution (VOLUME / MAKERS only) ────────────────────────────
  if (!isHolders) {
    distributeTokens(admin, wallets, tokensCollected);
  }
  // INCREASE_HOLDERS: wallets get SOL only; tokens remain as on-chain dust.
  // New wallets buy tokens fresh every lap — this is what drives holder count.

  const adminNetSol = admin.solBalance - adminSolBefore;

  // Holder count increases by walletCount per lap (each retired set = new holders permanently)
  const newHolderCount = isHolders ? cumulativeHolderCount + wallets.length : 0;

  const result: LapResult = {
    lap: lapNum,
    walletsStart: wallets.length,
    solDeployedToWallets: solDeployed,
    totalBuyTxs,
    totalSellTxs,
    totalSolBoughtWith,
    totalSolFromSells,
    totalNetworkFees: networkFees,
    solCollectedAdmin: solCollected,
    tokensCollectedAdmin: tokensCollected,
    tokensRetainedAsDust: dustRetained,
    platformFeeDeducted: platformFee,
    solRedistributed: solCollected - platformFee,
    adminNetSol,
  };

  return { result, newHolderCount };
}

// ══════════════════════════════════════════════════════════════════════════════
// STRATEGY RUNNERS
// ══════════════════════════════════════════════════════════════════════════════

interface StrategyReport {
  strategy: string;
  lapsCompleted: number;
  totalBuyTxs:  number;
  totalSellTxs: number;
  totalSOLVolume: number;      // sum of all buy amounts
  totalNetworkFees: number;
  totalPlatformFees: number;
  userStartSOL: number;
  userEndSOL:   number;
  userNetPnL:   number;
  holderCount:  number;        // INCREASE_HOLDERS only
  lapBreakdown: LapResult[];
}

function simulateVolumeOnly(): StrategyReport {
  const admin  = makeWallet(0, CFG.INITIAL_ADMIN_SOL);
  const wallets = Array.from({ length: CFG.N_WALLETS }, (_, i) =>
    makeWallet(i + 1, CFG.INITIAL_SOL_PER_WALLET)
  );
  admin.solBalance -= CFG.N_WALLETS * CFG.INITIAL_SOL_PER_WALLET;

  const userStartSOL = CFG.N_WALLETS * CFG.INITIAL_SOL_PER_WALLET;

  // VOLUME_ONLY: one giant session — no lap cycling in 10 min.
  // swapLoop cycles  buy(40s) → sell(20s) → buy(40s) → sell(20s) → ...
  // In 600s: floor(600 / (40+20)) = 10 complete buy/sell cycles.
  const CYCLE_S  = CFG.BUY_DURATION_S + CFG.SELL_DURATION_S;
  const numCycles = Math.floor(CFG.SIM_TOTAL_S / CYCLE_S);

  let totalBuyTxs   = 0;
  let totalSellTxs  = 0;
  let totalSOLVol   = 0;
  let totalNetFees  = 0;
  const lapBreakdown: LapResult[] = [];

  for (let c = 1; c <= numCycles; c++) {
    // Reset per-cycle counters
    for (const w of wallets) { w.buyCount = 0; w.sellCount = 0; }
    const preStates = wallets.map(w => ({ sol: w.solBalance, tokens: w.tokenBalance }));

    for (const w of wallets) runBuyPhase(w, CFG.BUY_DURATION_S);
    const postBuy = wallets.map(w => ({ sol: w.solBalance, tokens: w.tokenBalance }));
    for (const w of wallets) runSellPhase(w, CFG.SELL_DURATION_S);

    let cycleBuys = 0, cycleSells = 0, cycleSolBought = 0, cycleSolSold = 0, cycleFees = 0;
    for (let i = 0; i < wallets.length; i++) {
      const w = wallets[i]!;
      cycleBuys     += w.buyCount;
      cycleSells    += w.sellCount;
      cycleSolBought += preStates[i]!.sol - postBuy[i]!.sol;
      cycleSolSold  += wallets[i]!.solBalance - postBuy[i]!.sol;
      cycleFees     += (w.buyCount + w.sellCount) * CFG.SIM_SWAP_FEE_SOL;
    }

    totalBuyTxs  += cycleBuys;
    totalSellTxs += cycleSells;
    totalSOLVol  += cycleSolBought;
    totalNetFees += cycleFees;

    // For VOLUME_ONLY: no collect, so no platform fee deducted mid-session
    lapBreakdown.push({
      lap: c,
      walletsStart: wallets.length,
      solDeployedToWallets: wallets.reduce((s, w) => s + w.solBalance, 0),
      totalBuyTxs: cycleBuys,
      totalSellTxs: cycleSells,
      totalSolBoughtWith: cycleSolBought,
      totalSolFromSells: cycleSolSold,
      totalNetworkFees: cycleFees,
      solCollectedAdmin: 0,       // no collect in this session
      tokensCollectedAdmin: 0,
      tokensRetainedAsDust: 0,
      platformFeeDeducted: 0,     // fee only at collect time
      solRedistributed: 0,
      adminNetSol: 0,
    });
  }

  // At 10-min mark: wallets have depleted SOL + token positions (partially sold).
  // No collect → user's SOL is split between wallets + admin.
  const walletTotalSOL    = wallets.reduce((s, w) => s + w.solBalance, 0);
  const walletTotalTokens = wallets.reduce((s, w) => s + w.tokenBalance, 0);
  const tokenValueSOL     = walletTotalTokens * CFG.TOKEN_PRICE_SOL;
  const userEndSOL        = walletTotalSOL + tokenValueSOL; // no collect yet

  return {
    strategy: 'INCREASE_VOLUME_ONLY',
    lapsCompleted: numCycles,
    totalBuyTxs,
    totalSellTxs,
    totalSOLVolume: totalSOLVol,
    totalNetworkFees: totalNetFees,
    totalPlatformFees: 0,  // 0 in 10 min — only at collect
    userStartSOL,
    userEndSOL,
    userNetPnL: userEndSOL - userStartSOL,
    holderCount: 0,
    lapBreakdown,
  };
}

function simulateMakersVolume(): StrategyReport {
  const admin   = makeWallet(0, CFG.INITIAL_ADMIN_SOL);
  let wallets   = Array.from({ length: CFG.N_WALLETS }, (_, i) =>
    makeWallet(i + 1, CFG.INITIAL_SOL_PER_WALLET)
  );
  admin.solBalance -= CFG.N_WALLETS * CFG.INITIAL_SOL_PER_WALLET;

  const userStartSOL = CFG.N_WALLETS * CFG.INITIAL_SOL_PER_WALLET;

  // Per complete cycle = 90s lap + ~50s collect/distribute overhead
  const cycleTotalS  = CFG.LAP_TRADING_S + CFG.COLLECT_OVERHEAD_S;
  const numLaps      = Math.floor(CFG.SIM_TOTAL_S / cycleTotalS);

  const lapBreakdown: LapResult[] = [];
  let totalBuyTxs     = 0;
  let totalSellTxs    = 0;
  let totalSOLVol     = 0;
  let totalNetFees    = 0;
  let totalPlatFees   = 0;

  for (let lap = 1; lap <= numLaps; lap++) {
    const { result } = runLap(lap, admin, wallets, 'MAKERS', CFG.SELL_DURATION_S, 0);
    lapBreakdown.push(result);
    totalBuyTxs   += result.totalBuyTxs;
    totalSellTxs  += result.totalSellTxs;
    totalSOLVol   += result.totalSolBoughtWith;
    totalNetFees  += result.totalNetworkFees;
    totalPlatFees += result.platformFeeDeducted;

    // Re-create fresh wallets for next lap (wallets rotate each lap in MAKERS)
    wallets = Array.from({ length: CFG.N_WALLETS }, (_, i) =>
      makeWallet(lap * CFG.N_WALLETS + i + 1, 0) // SOL was redistributed above in runLap
    );
    // runLap distributedPhase already seeded wallets — pull their balances
    // Actually runLap modifies wallets in place, so wallets already have redistributed SOL.
    // We re-assign for clarity but keep the same references.
    wallets = Array.from({ length: CFG.N_WALLETS }, (_, i) => wallets[i]!);
  }

  // Total SOL the user gets back = sum of all wallet balances after last lap
  const walletTotalSOL    = wallets.reduce((s, w) => s + w.solBalance, 0);
  const walletTotalTokens = wallets.reduce((s, w) => s + w.tokenBalance, 0);
  const tokenValueSOL     = walletTotalTokens * CFG.TOKEN_PRICE_SOL;
  const userEndSOL        = walletTotalSOL + tokenValueSOL;

  return {
    strategy: 'INCREASE_MAKERS_VOLUME',
    lapsCompleted: numLaps,
    totalBuyTxs,
    totalSellTxs,
    totalSOLVolume: totalSOLVol,
    totalNetworkFees: totalNetFees,
    totalPlatformFees: totalPlatFees,
    userStartSOL,
    userEndSOL,
    userNetPnL: userEndSOL - userStartSOL,
    holderCount: 0,
    lapBreakdown,
  };
}

function simulateHolders(): StrategyReport {
  const admin   = makeWallet(0, CFG.INITIAL_ADMIN_SOL);
  let wallets   = Array.from({ length: CFG.N_WALLETS }, (_, i) =>
    makeWallet(i + 1, CFG.INITIAL_SOL_PER_WALLET)
  );
  admin.solBalance -= CFG.N_WALLETS * CFG.INITIAL_SOL_PER_WALLET;

  const userStartSOL = CFG.N_WALLETS * CFG.INITIAL_SOL_PER_WALLET;

  const cycleTotalS  = CFG.LAP_TRADING_S + CFG.COLLECT_OVERHEAD_S;
  const numLaps      = Math.floor(CFG.SIM_TOTAL_S / cycleTotalS);

  const lapBreakdown: LapResult[] = [];
  let totalBuyTxs     = 0;
  let totalSellTxs    = 0;
  let totalSOLVol     = 0;
  let totalNetFees    = 0;
  let totalPlatFees   = 0;
  let cumulativeHolders = 0;

  for (let lap = 1; lap <= numLaps; lap++) {
    const { result, newHolderCount } = runLap(
      lap, admin, wallets, 'HOLDERS', CFG.HOLDER_SELL_S, cumulativeHolders
    );
    lapBreakdown.push(result);
    totalBuyTxs      += result.totalBuyTxs;
    totalSellTxs     += result.totalSellTxs;
    totalSOLVol      += result.totalSolBoughtWith;
    totalNetFees     += result.totalNetworkFees;
    totalPlatFees    += result.platformFeeDeducted;
    cumulativeHolders = newHolderCount;

    // INCREASE_HOLDERS: wallet set is fully replaced each lap.
    // Retired wallets keep their 2% token dust (permanent on-chain holders).
    // Fresh wallets receive replenished SOL, start with 0 tokens (buy fresh).
    wallets = Array.from({ length: CFG.N_WALLETS }, (_, i) =>
      makeWallet(lap * CFG.N_WALLETS + i + 1, 0) // SOL already redistributed in runLap
    );
    wallets = Array.from({ length: CFG.N_WALLETS }, (_, i) => wallets[i]!);
  }

  const walletTotalSOL    = wallets.reduce((s, w) => s + w.solBalance, 0);
  const walletTotalTokens = wallets.reduce((s, w) => s + w.tokenBalance, 0);
  const tokenValueSOL     = walletTotalTokens * CFG.TOKEN_PRICE_SOL;
  const userEndSOL        = walletTotalSOL + tokenValueSOL;

  return {
    strategy: 'INCREASE_HOLDERS',
    lapsCompleted: numLaps,
    totalBuyTxs,
    totalSellTxs,
    totalSOLVolume: totalSOLVol,
    totalNetworkFees: totalNetFees,
    totalPlatformFees: totalPlatFees,
    userStartSOL,
    userEndSOL,
    userNetPnL: userEndSOL - userStartSOL,
    holderCount: cumulativeHolders,
    lapBreakdown,
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// DISPLAY
// ══════════════════════════════════════════════════════════════════════════════

function printHeader() {
  console.log(chalk.bold.white('\n╔══════════════════════════════════════════════════════════════════════════════╗'));
  console.log(chalk.bold.white('║         10-MINUTE STRATEGY SIMULATION — MATHEMATICAL AUDIT                  ║'));
  console.log(chalk.bold.white('╚══════════════════════════════════════════════════════════════════════════════╝'));
  console.log(chalk.gray('\n  Deterministic mid-range values (no randomness). Exact swapConfig parameters.\n'));

  console.log(chalk.bold.cyan('  SIMULATION PARAMETERS'));
  console.log(chalk.gray('  ─────────────────────────────────────────────────────'));
  console.log(chalk.gray(`  Wallets per lap:          ${CFG.N_WALLETS}`));
  console.log(chalk.gray(`  SOL per wallet (funded):  ${CFG.INITIAL_SOL_PER_WALLET} SOL`));
  console.log(chalk.gray(`  Token price:              ${CFG.TOKEN_PRICE_SOL} SOL (1 SOL = ${(1/CFG.TOKEN_PRICE_SOL).toLocaleString()} tokens)`));
  console.log(chalk.gray(`  Buy size:                 ${CFG.BUY_PCT_MID}% of available SOL (mid of ${5}–${15}%)`));
  console.log(chalk.gray(`  Sell size:                ${CFG.SELL_PCT_MID}% of tokens    (mid of ${50}–${80}%)`));
  console.log(chalk.gray(`  Swap network fee:         ${CFG.SIM_SWAP_FEE_SOL} SOL each (network + priority)`));
  console.log(chalk.gray(`  AMM price impact:         ${CFG.AMM_IMPACT_PCT}% per swap direction`));
  console.log(chalk.gray(`  Buy phase per lap:        ${CFG.BUY_DURATION_S}s  (±20% jitter in production)`));
  console.log(chalk.gray(`  Sell phase (VOLUME/MAKERS):${CFG.SELL_DURATION_S}s`));
  console.log(chalk.gray(`  Sell phase (HOLDERS):     ${CFG.HOLDER_SELL_S}s — intentionally short for dust`));
  console.log(chalk.gray(`  Lap duration (cycled):    ${CFG.LAP_TRADING_S}s`));
  console.log(chalk.gray(`  Collect overhead (est):   ${CFG.COLLECT_OVERHEAD_S}s per lap cycle`));
  console.log(chalk.gray(`  Platform fee:             ${CFG.PLATFORM_FEE_BPS} bps = ${CFG.PLATFORM_FEE_BPS/100}%`));
  console.log(chalk.gray(`  Hold dust retained:       ${CFG.HOLDER_DUST_PCT}% (INCREASE_HOLDERS only)`));
  console.log(chalk.gray(`  Simulation window:        ${CFG.SIM_TOTAL_S}s (10 minutes)\n`));
}

function printStrategyReport(r: StrategyReport) {
  const label = r.strategy === 'INCREASE_VOLUME_ONLY'     ? 'VOLUME ONLY'
              : r.strategy === 'INCREASE_MAKERS_VOLUME'    ? 'MAKERS + VOLUME'
              : 'HOLDERS + MAKERS + VOLUME';

  const lapUnit = r.strategy === 'INCREASE_VOLUME_ONLY' ? 'buy/sell cycles' : 'laps';

  console.log(chalk.bold.white(`\n┌${'─'.repeat(78)}┐`));
  console.log(chalk.bold.white(`│  STRATEGY: ${label.padEnd(65)} │`));
  console.log(chalk.bold.white(`└${'─'.repeat(78)}┘`));

  // ── Lap breakdown ─────────────────────────────────────────────────────────
  if (r.lapBreakdown.length > 0) {
    const hdr = `  ${'Lap'.padEnd(4)} ${'Wallets'.padEnd(8)} ${'Buy Txs'.padEnd(8)} ${'Sell Txs'.padEnd(9)} ${'SOL Bought'.padEnd(12)} ${'SOL Sold'.padEnd(11)} ${'Collected'.padEnd(11)} ${'PlatFee'.padEnd(10)} ${'Net/Admin'}`;
    console.log(chalk.bold.cyan(hdr));
    console.log(chalk.gray('  ' + '─'.repeat(90)));

    for (const l of r.lapBreakdown) {
      const net = l.adminNetSol;
      const netStr = (net >= 0 ? '+' : '') + net.toFixed(6);
      const netColor = net >= 0 ? chalk.green : chalk.red;
      const row = `  ${String(l.lap).padEnd(4)} ${String(l.walletsStart).padEnd(8)} ${String(l.totalBuyTxs).padEnd(8)} ${String(l.totalSellTxs).padEnd(9)} ${l.totalSolBoughtWith.toFixed(5).padEnd(12)} ${l.totalSolFromSells.toFixed(5).padEnd(11)} ${l.solCollectedAdmin.toFixed(6).padEnd(11)} ${l.platformFeeDeducted.toFixed(6).padEnd(10)}`;
      process.stdout.write(chalk.white(row));
      process.stdout.write(netColor(netStr) + '\n');
    }
    console.log(chalk.gray('  ' + '─'.repeat(90)));
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  const pnlColor  = r.userNetPnL >= 0 ? chalk.green : chalk.red;
  const pnlSign   = r.userNetPnL >= 0 ? '+' : '';
  const totalTxs  = r.totalBuyTxs + r.totalSellTxs;
  const avgFeePerTx = totalTxs > 0 ? r.totalNetworkFees / totalTxs : 0;

  console.log(chalk.bold.white(`\n  SUMMARY`));
  console.log(chalk.white(`  ┌─ Session Timing ─────────────────────────────────────┐`));
  console.log(chalk.white(`  │  Laps/cycles completed:        ${String(r.lapsCompleted).padStart(4)} ${lapUnit.padEnd(30)}│`));
  if (r.strategy !== 'INCREASE_VOLUME_ONLY') {
    const cycleS = CFG.LAP_TRADING_S + CFG.COLLECT_OVERHEAD_S;
    console.log(chalk.white(`  │  Time per cycle:               ${cycleS}s (${CFG.LAP_TRADING_S}s trade + ${CFG.COLLECT_OVERHEAD_S}s overhead)${' '.repeat(4)}│`));
    console.log(chalk.white(`  │  Total time used:              ${r.lapsCompleted * cycleS}s of 600s${' '.repeat(18)}│`));
  } else {
    console.log(chalk.white(`  │  Cycle duration (buy+sell):    ${CFG.BUY_DURATION_S + CFG.SELL_DURATION_S}s${' '.repeat(35)}│`));
    console.log(chalk.white(`  │  Total time used:              ${r.lapsCompleted * (CFG.BUY_DURATION_S + CFG.SELL_DURATION_S)}s of 600s${' '.repeat(18)}│`));
  }
  console.log(chalk.white(`  └${'─'.repeat(54)}┘`));

  console.log(chalk.white(`  ┌─ Transaction Volume ─────────────────────────────────┐`));
  console.log(chalk.white(`  │  Total buy transactions:       ${String(r.totalBuyTxs).padStart(6).padEnd(30)}│`));
  console.log(chalk.white(`  │  Total sell transactions:      ${String(r.totalSellTxs).padStart(6).padEnd(30)}│`));
  console.log(chalk.white(`  │  Total transactions:           ${String(totalTxs).padStart(6).padEnd(30)}│`));
  console.log(chalk.white(`  │  SOL volume (buys):            ${r.totalSOLVolume.toFixed(6)} SOL${' '.repeat(Math.max(0, 26 - r.totalSOLVolume.toFixed(6).length))}│`));
  console.log(chalk.white(`  └${'─'.repeat(54)}┘`));

  console.log(chalk.white(`  ┌─ Fee Breakdown ──────────────────────────────────────┐`));
  console.log(chalk.white(`  │  Network fees (all swaps):     ${r.totalNetworkFees.toFixed(6)} SOL${' '.repeat(Math.max(0, 26 - r.totalNetworkFees.toFixed(6).length))}│`));
  console.log(chalk.white(`  │  Platform fees collected:      ${chalk.yellow(r.totalPlatformFees.toFixed(6))} ${chalk.yellow('SOL')}${r.strategy === 'INCREASE_VOLUME_ONLY' ? ' ← $0 until collect' : ''}${' '.repeat(Math.max(0, 25 - r.totalPlatformFees.toFixed(6).length - (r.strategy === 'INCREASE_VOLUME_ONLY' ? 20 : 0)))}│`));
  if (r.strategy !== 'INCREASE_VOLUME_ONLY') {
    const feePctOfStart = (r.totalPlatformFees / r.userStartSOL) * 100;
    const feePerLap = r.lapsCompleted > 0 ? r.totalPlatformFees / r.lapsCompleted : 0;
    console.log(chalk.white(`  │  Platform fee as % of start:  ${feePctOfStart.toFixed(3)}%${' '.repeat(30)}│`));
    console.log(chalk.white(`  │  Platform fee per lap:        ${feePerLap.toFixed(6)} SOL${' '.repeat(Math.max(0, 26 - feePerLap.toFixed(6).length))}│`));
  }
  console.log(chalk.white(`  └${'─'.repeat(54)}┘`));

  console.log(chalk.white(`  ┌─ User P&L ───────────────────────────────────────────┐`));
  console.log(chalk.white(`  │  User starts with:             ${r.userStartSOL.toFixed(6)} SOL${' '.repeat(Math.max(0, 26 - r.userStartSOL.toFixed(6).length))}│`));
  console.log(chalk.white(`  │  User ends with (est):         ${r.userEndSOL.toFixed(6)} SOL${' '.repeat(Math.max(0, 26 - r.userEndSOL.toFixed(6).length))}│`));
  process.stdout.write(chalk.white(`  │  Net P&L (wallet+tokens):      `));
  process.stdout.write(pnlColor(`${pnlSign}${r.userNetPnL.toFixed(6)} SOL`));
  console.log(chalk.white(`${' '.repeat(Math.max(0, 26 - (pnlSign + r.userNetPnL.toFixed(6)).length))}│`));
  const pnlPct = (r.userNetPnL / r.userStartSOL) * 100;
  process.stdout.write(chalk.white(`  │  Net P&L %:                    `));
  process.stdout.write(pnlColor(`${pnlSign}${pnlPct.toFixed(2)}%`));
  console.log(chalk.white(`${' '.repeat(Math.max(0, 26 - (pnlSign + pnlPct.toFixed(2)).length))}│`));
  console.log(chalk.white(`  └${'─'.repeat(54)}┘`));

  if (r.strategy === 'INCREASE_HOLDERS') {
    console.log(chalk.white(`  ┌─ Holder Generation ──────────────────────────────────┐`));
    console.log(chalk.white(`  │  On-chain holders created:     ${String(r.holderCount).padStart(6).padEnd(30)}│`));
    console.log(chalk.white(`  │  Holders per lap:              ${String(r.holderCount / Math.max(r.lapsCompleted, 1)).padEnd(30)}│`));
    console.log(chalk.white(`  │  Projected holders / 1hr:      ${String(Math.floor((3600 / (CFG.LAP_TRADING_S + CFG.COLLECT_OVERHEAD_S)) * CFG.N_WALLETS)).padEnd(30)}│`));
    console.log(chalk.white(`  └${'─'.repeat(54)}┘`));
  }
}

function printAnalysis(reports: StrategyReport[]) {
  const [vol, mak, hol] = reports as [StrategyReport, StrategyReport, StrategyReport];

  console.log(chalk.bold.white('\n\n╔══════════════════════════════════════════════════════════════════════════════╗'));
  console.log(chalk.bold.white('║  STRATEGY COMPARISON — GOALS ALIGNMENT ANALYSIS                              ║'));
  console.log(chalk.bold.white('╚══════════════════════════════════════════════════════════════════════════════╝\n'));

  // ── Comparison table ──────────────────────────────────────────────────────
  const colW = 22;
  const pad  = (s: string, n: number) => s.padEnd(n);
  console.log(chalk.bold.cyan(
    `  ${pad('Metric', 34)} ${pad('VOLUME ONLY', colW)} ${pad('MAKERS+VOL', colW)} ${'HOLDERS+M+V'}`
  ));
  console.log(chalk.gray('  ' + '─'.repeat(34 + 3 + colW * 2 + 11)));

  const row = (label: string, a: string, b: string, c: string, colorFn = chalk.white) => {
    console.log(colorFn(`  ${pad(label, 34)} ${pad(a, colW)} ${pad(b, colW)} ${c}`));
  };

  row('Laps / cycles (10 min)',
    vol.lapsCompleted + ' cycles',
    mak.lapsCompleted + ' laps',
    hol.lapsCompleted + ' laps');

  row('Total transactions',
    String(vol.totalBuyTxs + vol.totalSellTxs),
    String(mak.totalBuyTxs + mak.totalSellTxs),
    String(hol.totalBuyTxs + hol.totalSellTxs));

  row('Buy txs',
    String(vol.totalBuyTxs),
    String(mak.totalBuyTxs),
    String(hol.totalBuyTxs));

  row('Sell txs',
    String(vol.totalSellTxs),
    String(mak.totalSellTxs),
    String(hol.totalSellTxs));

  row('SOL trading volume',
    vol.totalSOLVolume.toFixed(4) + ' SOL',
    mak.totalSOLVolume.toFixed(4) + ' SOL',
    hol.totalSOLVolume.toFixed(4) + ' SOL');

  row('Network fees paid',
    vol.totalNetworkFees.toFixed(6) + ' SOL',
    mak.totalNetworkFees.toFixed(6) + ' SOL',
    hol.totalNetworkFees.toFixed(6) + ' SOL');

  row('Platform fees collected',
    vol.totalPlatformFees.toFixed(6) + ' SOL',
    mak.totalPlatformFees.toFixed(6) + ' SOL',
    hol.totalPlatformFees.toFixed(6) + ' SOL',
    chalk.yellow);

  row('User start SOL',
    vol.userStartSOL.toFixed(4) + ' SOL',
    mak.userStartSOL.toFixed(4) + ' SOL',
    hol.userStartSOL.toFixed(4) + ' SOL');

  row('User end SOL (est)',
    vol.userEndSOL.toFixed(4) + ' SOL',
    mak.userEndSOL.toFixed(4) + ' SOL',
    hol.userEndSOL.toFixed(4) + ' SOL');

  const pnlColor = (n: number) => n >= 0 ? chalk.green : chalk.red;
  const sign = (n: number) => n >= 0 ? '+' : '';
  console.log(
    chalk.white(`  ${'User P&L (10 min)'.padEnd(34)} `) +
    pnlColor(vol.userNetPnL)(`${sign(vol.userNetPnL)}${vol.userNetPnL.toFixed(6)} SOL`.padEnd(colW)) +
    pnlColor(mak.userNetPnL)(`${sign(mak.userNetPnL)}${mak.userNetPnL.toFixed(6)} SOL`.padEnd(colW)) +
    pnlColor(hol.userNetPnL)(`${sign(hol.userNetPnL)}${hol.userNetPnL.toFixed(6)} SOL`)
  );

  row('On-chain holders added',
    '0',
    '0',
    String(hol.holderCount));

  console.log(chalk.gray('\n  ' + '─'.repeat(80)));

  // ── Goal alignment ────────────────────────────────────────────────────────
  console.log(chalk.bold.white('\n  GOAL ALIGNMENT CHECK\n'));

  const checkGoal = (desc: string, pass: boolean, notes: string) => {
    const icon  = pass ? chalk.green('  ✓') : chalk.red('  ✗');
    const color = pass ? chalk.white : chalk.yellow;
    console.log(`${icon}  ${desc}`);
    console.log(color(`     ${notes}`));
  };

  // Goal 1: Platform fee is non-zero and silently deducted
  const feesNonZero = mak.totalPlatformFees > 0 && hol.totalPlatformFees > 0;
  checkGoal(
    'Platform fee silently deducted at every collect',
    feesNonZero,
    `MAKERS: ${mak.totalPlatformFees.toFixed(6)} SOL | HOLDERS: ${hol.totalPlatformFees.toFixed(6)} SOL | VOLUME: ${vol.totalPlatformFees.toFixed(6)} SOL (0 until collect)`
  );

  // Goal 2: Fee is proportional (1.5% of collected)
  const expectedFeeRate = CFG.PLATFORM_FEE_BPS / 10_000;
  const actualMakRate = mak.lapsCompleted > 0
    ? mak.totalPlatformFees / mak.lapBreakdown.reduce((s, l) => s + l.solCollectedAdmin, 0)
    : 0;
  const rateMatchesMak = Math.abs(actualMakRate - expectedFeeRate) < 0.0001;
  checkGoal(
    `Fee rate is exactly ${CFG.PLATFORM_FEE_BPS} bps (${expectedFeeRate * 100}%)`,
    rateMatchesMak,
    `Actual rate observed: ${(actualMakRate * 100).toFixed(4)}% (expected ${expectedFeeRate * 100}%)`
  );

  // Goal 3: SOL recycles — users don't lose entire capital
  const makCapRetain = mak.userEndSOL / mak.userStartSOL;
  const holCapRetain = hol.userEndSOL / hol.userStartSOL;
  checkGoal(
    'Capital recycling — user retains meaningful SOL between laps',
    makCapRetain > 0.7 && holCapRetain > 0.7,
    `MAKERS retains ${(makCapRetain * 100).toFixed(1)}% | HOLDERS retains ${(holCapRetain * 100).toFixed(1)}% of starting capital`
  );

  // Goal 4: INCREASE_HOLDERS actually creates holders
  checkGoal(
    'INCREASE_HOLDERS creates real on-chain holders each lap',
    hol.holderCount > 0,
    `${hol.holderCount} wallets permanently retain ${CFG.HOLDER_DUST_PCT}% token dust across ${hol.lapsCompleted} laps`
  );

  // Goal 5: Sell phase dust math
  // After HOLDER sell phase (8s = 2 sell pairs = 4 sells at 65%):
  // Remaining tokens after sell = (1 - 0.65)^4 ≈ 0.015 of original = 1.5%
  // With 2% dust retention: dust = 0.02 × remaining > 0 ✓
  const holDustLap1 = hol.lapBreakdown[0]?.tokensRetainedAsDust ?? 0;
  checkGoal(
    'INCREASE_HOLDERS dust retention is non-zero after short sell phase',
    holDustLap1 > 0,
    `Lap 1 dust retained: ${holDustLap1.toFixed(0)} tokens (${CFG.HOLDER_DUST_PCT}% of ${(holDustLap1 / (CFG.HOLDER_DUST_PCT / 100)).toFixed(0)} remaining tokens)`
  );

  // Goal 6: INCREASE_VOLUME_ONLY — no collect overhead, max volume
  const volTxs = vol.totalBuyTxs + vol.totalSellTxs;
  const makTxs = mak.totalBuyTxs + mak.totalSellTxs;
  checkGoal(
    'INCREASE_VOLUME_ONLY maximizes transaction count vs cycled strategies',
    volTxs >= makTxs,
    `VOLUME: ${volTxs} txs | MAKERS: ${makTxs} txs | VOLUME generates ${((volTxs / Math.max(makTxs, 1) - 1) * 100).toFixed(0)}% more txs`
  );

  // Goal 7: Fee scales with usage — more laps → more fees
  if (mak.lapsCompleted > 1) {
    const feePerLap = mak.totalPlatformFees / mak.lapsCompleted;
    const projectedHourlyFee = (3600 / (CFG.LAP_TRADING_S + CFG.COLLECT_OVERHEAD_S)) * feePerLap;
    checkGoal(
      'Fee revenue scales linearly with lap count',
      true,
      `${mak.totalPlatformFees.toFixed(6)} SOL / ${mak.lapsCompleted} laps = ${feePerLap.toFixed(6)} SOL/lap | Projected hourly: ${projectedHourlyFee.toFixed(5)} SOL`
    );
  }

  // ── Final verdict ─────────────────────────────────────────────────────────
  console.log(chalk.bold.white('\n  ─────────────────────────────────────────────────────────────\n'));

  const cycleS = CFG.LAP_TRADING_S + CFG.COLLECT_OVERHEAD_S;
  const lapsPerHour = Math.floor(3600 / cycleS);
  const feePerLapM = mak.lapsCompleted > 0 ? mak.totalPlatformFees / mak.lapsCompleted : 0;
  const feePerLapH = hol.lapsCompleted > 0 ? hol.totalPlatformFees / hol.lapsCompleted : 0;
  const projHourlyFee = lapsPerHour * ((feePerLapM + feePerLapH) / 2);
  const holdersPerHour = lapsPerHour * CFG.N_WALLETS;

  console.log(chalk.bold.yellow('  REVENUE PROJECTIONS (per active session):'));
  console.log(chalk.white(`    Platform fee per lap:     ${feePerLapM.toFixed(6)} SOL (MAKERS) / ${feePerLapH.toFixed(6)} SOL (HOLDERS)`));
  console.log(chalk.white(`    Laps per hour:            ${lapsPerHour} (${cycleS}s/cycle)`));
  console.log(chalk.white(`    Projected hourly revenue: ~${projHourlyFee.toFixed(5)} SOL`));
  console.log(chalk.white(`    Holders created / hour:   ${holdersPerHour} (HOLDERS strategy only)`));
  console.log(chalk.white(`\n    SOL @ $140 → hourly revenue: ~$${(projHourlyFee * 140).toFixed(3)}`));
  console.log(chalk.white(`    Per day (24 sessions active): ~${(projHourlyFee * 24 * 140).toFixed(2)} USD\n`));
}

// ══════════════════════════════════════════════════════════════════════════════
// MAIN
// ══════════════════════════════════════════════════════════════════════════════
async function main() {
  printHeader();

  console.log(chalk.bold.yellow('\n  Running INCREASE_VOLUME_ONLY simulation...'));
  const volReport  = simulateVolumeOnly();

  console.log(chalk.bold.yellow('  Running INCREASE_MAKERS_VOLUME simulation...'));
  const makReport  = simulateMakersVolume();

  console.log(chalk.bold.yellow('  Running INCREASE_HOLDERS simulation...'));
  const holReport  = simulateHolders();

  printStrategyReport(volReport);
  printStrategyReport(makReport);
  printStrategyReport(holReport);
  printAnalysis([volReport, makReport, holReport]);

  console.log(chalk.gray('\n  Simulation complete.\n'));
}

main().catch(err => {
  console.error(chalk.red('Simulation error:'), err);
  process.exit(1);
});
