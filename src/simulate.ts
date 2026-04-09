#!/usr/bin/env ts-node
/**
 * simulate.ts — End-to-end bot logic simulation.
 * Runs the complete lap cycle (buy → sell → collect → redistribute → new wallets)
 * with zero real transactions, zero RPC calls, and zero SOL spent.
 *
 * Shows: wallet tracking, balance transitions, bugs in logic flow.
 *
 * Usage:
 *   cd src && npx ts-node simulate.ts [numWallets] [numLaps]
 *   cd src && npx ts-node simulate.ts 5 3
 *   cd src && npx ts-node simulate.ts 5 3 jito
 *   cd src && npx ts-node simulate.ts 5 3 launch          (pump.fun launch sim)
 *   cd src && npx ts-node simulate.ts 5 3 launch-raydium  (Raydium launch sim)
 *
 * Defaults: 5 wallets, 2 laps
 */

// ── Simulation parameters (mirrors swapConfig values) ────────────────────────
const NUM_WALLETS = parseInt(process.argv[2] ?? '5', 10);
const NUM_LAPS    = parseInt(process.argv[3] ?? '2', 10);
const MODE_ARG    = process.argv[4] ?? '';
const JITO_MODE   = MODE_ARG === 'jito';
const LAUNCH_MODE = MODE_ARG === 'launch' ? 'pumpfun'
                  : MODE_ARG === 'launch-raydium' ? 'raydium'
                  : null;

const CFG = {
  // Timing — compressed from real bot (minutes → seconds)
  NUM_ROUNDS: 2,                        // rounds of mixed buy/sell per lap
  ROUND_DURATION_MS: 2_500,             // duration per round
  SWAP_INTERVAL_MS: 600,                // ms between individual swaps within a round

  // Mirrors swapConfig
  minPercentage:    5,      // % of SOL balance per buy
  maxPercentage:   15,
  minSellPercent:  50,      // % of token balance per sell
  maxSellPercent: 100,
  RENT_EXEMPT_SWAP_FEE: 0.002,          // SOL — kept per wallet to cover fees
  RENT_EXEMPT_FEE_LAMPORTS: 900_000,    // lamports — token account rent kept on collect
  MAX_LAMPORTS_KEPT: 50_000,            // lamports — priority fees kept on collect
  TOKEN_TRANSFER_THRESHOLD: 0,          // tokens — min kept in wallet on collect

  // Simulation economics
  SIM_TOKEN_PRICE_SOL: 0.000001,        // 1 SOL = 1,000,000 tokens
  SIM_SWAP_FEE_SOL:    0.0002,          // simulated fee per swap (network + priority)
  INITIAL_SOL_PER_WALLET: 0.10,
  INITIAL_ADMIN_SOL: 5.00,

  // Jito simulation (active when 'jito' is passed as 4th CLI arg)
  JITO_ENABLED: JITO_MODE,
  JITO_TIP_LAMPORTS: 10_000,            // lamports per bundle (mirrors default in swapConfig)
  JITO_BUNDLE_SIZE: 4,                  // max swap txs per bundle (5th slot = tip)

  // Launch simulation
  LAUNCH_MODE: LAUNCH_MODE,
  LAUNCH_TOKEN_NAME: 'SimToken',
  LAUNCH_TOKEN_SYMBOL: 'SIM',
  LAUNCH_TOKEN_SUPPLY: 1_000_000_000,
  LAUNCH_TOKEN_DECIMALS: 6,
  LAUNCH_DEV_BUY_SOL: 0.5,              // pump.fun dev buy
  LAUNCH_SNIPE_COUNT: Math.min(NUM_WALLETS, 3),
  LAUNCH_SNIPE_SOL: 0.5,                // SOL per snipe wallet
  LAUNCH_LIQUIDITY_SOL: 3.0,            // Raydium pool SOL side
  LAUNCH_LIQUIDITY_TOKEN_PCT: 80,       // % of supply for pool
  LAUNCH_TIP_LAMPORTS: 100_000,
  LAUNCH_REVOKE_MINT: true,
  LAUNCH_REVOKE_FREEZE: true,
  LAUNCH_BURN_LP: false,
};

const LAMPORTS = 1_000_000_000;

// ── Chalk — load inline so no swapConfig env guard fires ─────────────────────
// eslint-disable-next-line @typescript-eslint/no-var-requires
const chalk = require('chalk');

// ── Types ─────────────────────────────────────────────────────────────────────
interface SimWallet {
  number: number;
  label: string;
  publicKey: string;
  solBalance: number;
  tokenBalance: number;
  buyCount: number;
  sellCount: number;
  errors: string[];
}

interface BugReport {
  severity: 'CRITICAL' | 'WARNING';
  location: string;
  message: string;
  fix?: string;
}

// ── Utilities ─────────────────────────────────────────────────────────────────
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const rand  = (min: number, max: number) => min + Math.random() * (max - min);
const pct   = (n: number, total: number) => total > 0 ? `${((n / total) * 100).toFixed(1)}%` : 'n/a';

let _walletSeq = 0;
function makeWallet(number: number, label: string, solBalance: number): SimWallet {
  const pubkey = `SIM${String(++_walletSeq).padStart(4, '0')}${'x'.repeat(28)}`;
  return { number, label, publicKey: pubkey, solBalance, tokenBalance: 0, buyCount: 0, sellCount: 0, errors: [] };
}

// ── Swap simulation (mirrors RaydiumSwap.swap() DRY_RUN intercept) ────────────
function simBuy(wallet: SimWallet, lap: number): { ok: boolean; sol: number; tokens: number; txid: string } {
  const available = wallet.solBalance - CFG.RENT_EXEMPT_SWAP_FEE;
  if (available <= CFG.SIM_SWAP_FEE_SOL) {
    wallet.errors.push(`LAP${lap} insufficient SOL for buy (${wallet.solBalance.toFixed(6)} SOL)`);
    return { ok: false, sol: 0, tokens: 0, txid: '' };
  }
  const pctBuy  = rand(CFG.minPercentage, CFG.maxPercentage) / 100;
  const solSpent = available * pctBuy;
  const tokens   = solSpent / CFG.SIM_TOKEN_PRICE_SOL * 0.995; // symmetric 0.5% AMM impact
  wallet.solBalance   -= solSpent + CFG.SIM_SWAP_FEE_SOL;
  wallet.tokenBalance += tokens;
  wallet.buyCount++;
  return { ok: true, sol: solSpent, tokens, txid: `SIM_BUY_W${wallet.number}_${wallet.buyCount}` };
}

function simSell(wallet: SimWallet, lap: number): { ok: boolean; tokens: number; sol: number; txid: string } {
  if (wallet.tokenBalance <= 0) {
    return { ok: false, tokens: 0, sol: 0, txid: '' };
  }
  const pctSell   = rand(CFG.minSellPercent, CFG.maxSellPercent) / 100;
  const tokenSold = wallet.tokenBalance * pctSell;
  const solBack   = tokenSold * CFG.SIM_TOKEN_PRICE_SOL * 0.995; // 0.5% AMM price impact

  // Guard: skip sell if proceeds don't cover the flat fee (avoids net-negative micro-sells)
  if (solBack <= CFG.SIM_SWAP_FEE_SOL) {
    return { ok: false, tokens: 0, sol: 0, txid: '' };
  }

  wallet.tokenBalance -= tokenSold;
  wallet.solBalance   += solBack - CFG.SIM_SWAP_FEE_SOL;
  wallet.sellCount++;
  return { ok: true, tokens: tokenSold, sol: solBack, txid: `SIM_SELL_W${wallet.number}_${wallet.sellCount}` };
}

// ── Phase runners ─────────────────────────────────────────────────────────────

// Mixed round: each wallet randomly picks BUY or SELL per swap, running concurrently.
// Runs NUM_ROUNDS rounds (default 2) per lap to simulate realistic interleaved trading.
async function runMixedRound(wallets: SimWallet[], lap: number, round: number, durationMs: number) {
  console.log(chalk.bold.white(`\n  ▶ ROUND ${round}  (${(durationMs / 1000).toFixed(1)}s, wallets concurrent, random buy/sell)`));
  const tasks = wallets.map(async (w, i) => {
    await sleep(i * 80); // stagger like real bot
    const deadline = Date.now() + durationMs;
    while (Date.now() < deadline) {
      // Randomly pick buy or sell — bias towards buy if no tokens, sell if low SOL
      const hasSol    = (w.solBalance - CFG.RENT_EXEMPT_SWAP_FEE) > CFG.SIM_SWAP_FEE_SOL;
      const hasTokens = w.tokenBalance > 0;

      let doBuy: boolean;
      if (hasSol && hasTokens) {
        doBuy = Math.random() < 0.5; // 50/50
      } else if (hasSol) {
        doBuy = true;  // can only buy
      } else if (hasTokens) {
        doBuy = false; // can only sell
      } else {
        break; // nothing to do
      }

      if (doBuy) {
        const r = simBuy(w, lap);
        if (r.ok) {
          console.log(chalk.green(
            `    W${String(w.number).padStart(2)} BUY  ${r.sol.toFixed(6)} SOL → ${r.tokens.toFixed(0).padStart(10)} tokens` +
            `  | SOL bal: ${w.solBalance.toFixed(6)}`
          ));
        }
      } else {
        const r = simSell(w, lap);
        if (r.ok) {
          console.log(chalk.red(
            `    W${String(w.number).padStart(2)} SELL ${r.tokens.toFixed(0).padStart(10)} tokens → ${r.sol.toFixed(6)} SOL` +
            `  | SOL bal: ${w.solBalance.toFixed(6)}`
          ));
        }
      }
      await sleep(CFG.SWAP_INTERVAL_MS + rand(0, 200));
    }
  });
  await Promise.all(tasks);
}

// Jito mixed round: buys are bundled, sells broadcast directly (mirrors real bot).
async function runMixedRoundJito(
  wallets: SimWallet[], admin: SimWallet, lap: number, round: number, durationMs: number
): Promise<number> {
  const tipSol = CFG.JITO_TIP_LAMPORTS / LAMPORTS;
  console.log(chalk.bold.white(
    `\n  ▶ ROUND ${round}  (${(durationMs / 1000).toFixed(1)}s, JITO BUNDLE MODE — ` +
    `buys bundled in ${CFG.JITO_BUNDLE_SIZE}s, sells direct, random buy/sell)`
  ));

  let totalTipsSol = 0;
  const deadline = Date.now() + durationMs;
  let intervalBundles = 0;

  while (Date.now() < deadline) {
    // Each wallet randomly decides buy or sell
    const buyWallets: SimWallet[] = [];
    const sellWallets: SimWallet[] = [];

    for (const w of wallets) {
      const hasSol    = (w.solBalance - CFG.RENT_EXEMPT_SWAP_FEE) > CFG.SIM_SWAP_FEE_SOL;
      const hasTokens = w.tokenBalance > 0;

      if (hasSol && hasTokens) {
        (Math.random() < 0.5 ? buyWallets : sellWallets).push(w);
      } else if (hasSol) {
        buyWallets.push(w);
      } else if (hasTokens) {
        sellWallets.push(w);
      }
    }

    if (buyWallets.length === 0 && sellWallets.length === 0) break;

    // Bundle the buys
    if (buyWallets.length > 0) {
      const buys = buyWallets.map(w => {
        const available = w.solBalance - CFG.RENT_EXEMPT_SWAP_FEE;
        const pctBuy = rand(CFG.minPercentage, CFG.maxPercentage) / 100;
        return { wallet: w, sol: available * pctBuy };
      });

      for (let i = 0; i < buys.length; i += CFG.JITO_BUNDLE_SIZE) {
        const chunk = buys.slice(i, i + CFG.JITO_BUNDLE_SIZE);
        intervalBundles++;
        const walletLabels = chunk.map(b => `W${b.wallet.number}`).join('+');
        const fakeBundleId = `SIM${String(intervalBundles).padStart(4, '0')}${lap}`;

        console.log(chalk.green.bold(`\n    ┌─ BUNDLE ${intervalBundles} [${fakeBundleId.slice(0, 8)}…]: ${walletLabels} → landed`));

        for (const b of chunk) {
          const tokens = b.sol / CFG.SIM_TOKEN_PRICE_SOL * 0.995;
          b.wallet.solBalance -= b.sol + CFG.SIM_SWAP_FEE_SOL;
          b.wallet.tokenBalance += tokens;
          b.wallet.buyCount++;
          console.log(chalk.green(
            `    │  W${String(b.wallet.number).padStart(2)} BUY  ${b.sol.toFixed(6)} SOL → ` +
            `${tokens.toFixed(0).padStart(10)} tokens  | SOL bal: ${b.wallet.solBalance.toFixed(6)}`
          ));
        }

        admin.solBalance -= tipSol;
        totalTipsSol += tipSol;
        console.log(chalk.gray(`    │  TIP: ${CFG.JITO_TIP_LAMPORTS} lam (${tipSol.toFixed(6)} SOL) → Jito tip account`));
        console.log(chalk.green(`    └─ confirmed atomic`));
      }
    }

    // Sells broadcast directly (no bundle)
    for (const w of sellWallets) {
      const r = simSell(w, lap);
      if (r.ok) {
        console.log(chalk.red(
          `    W${String(w.number).padStart(2)} SELL ${r.tokens.toFixed(0).padStart(10)} tokens → ${r.sol.toFixed(6)} SOL` +
          `  | SOL bal: ${w.solBalance.toFixed(6)}`
        ));
      }
    }

    await sleep(CFG.SWAP_INTERVAL_MS + rand(0, 200));
  }

  console.log(chalk.gray(`\n    Bundles sent this round: ${intervalBundles} | Tips paid: ${totalTipsSol.toFixed(6)} SOL`));
  return totalTipsSol;
}

// ── Collect (mirrors collectSolAndTokensFromTradingWallets) ──────────────────
function collect(admin: SimWallet, wallets: SimWallet[]) {
  console.log(chalk.cyan.bold(`\n  ▶ COLLECT → ADMIN`));
  let totalSol = 0, totalTokens = 0;
  const keepSol = (CFG.MAX_LAMPORTS_KEPT + CFG.RENT_EXEMPT_FEE_LAMPORTS) / LAMPORTS; // 0.00095 SOL

  for (const w of wallets) {
    // Tokens
    const tokensToSend = Math.max(0, w.tokenBalance - CFG.TOKEN_TRANSFER_THRESHOLD);
    if (tokensToSend > 0) {
      admin.tokenBalance += tokensToSend;
      totalTokens += tokensToSend;
      console.log(chalk.cyan(`    W${String(w.number).padStart(2)} → admin  ${tokensToSend.toFixed(0).padStart(12)} tokens`));
      w.tokenBalance -= tokensToSend;
    }

    // SOL
    const sendable = w.solBalance - keepSol;
    if (sendable > 0) {
      admin.solBalance += sendable;
      totalSol += sendable;
      console.log(chalk.cyan(`    W${String(w.number).padStart(2)} → admin  ${sendable.toFixed(6)} SOL (kept ${keepSol.toFixed(6)} for rent+fees)`));
      w.solBalance -= sendable;
    } else {
      console.log(chalk.red(
        `    W${String(w.number).padStart(2)} ⚠ NOTHING TO SEND — bal ${w.solBalance.toFixed(6)} SOL ≤ keepSol ${keepSol.toFixed(6)}`
      ));
    }
  }

  console.log(chalk.cyanBright(`\n  Collected: ${totalSol.toFixed(6)} SOL + ${totalTokens.toFixed(0)} tokens`));
  return { totalSol, totalTokens };
}

// ── Distribute (mirrors distributeSol + distributeTokens) ────────────────────
function distribute(admin: SimWallet, wallets: SimWallet[], totalSol: number, totalTokens: number) {
  console.log(chalk.blue.bold(`\n  ▶ DISTRIBUTE ${totalSol.toFixed(6)} SOL + ${totalTokens.toFixed(0)} tokens → ${wallets.length} new wallets`));
  if (wallets.length === 0) return;
  const solEach    = totalSol / wallets.length;
  const tokensEach = totalTokens / wallets.length;
  for (const w of wallets) {
    w.solBalance    += solEach;
    w.tokenBalance  += tokensEach;
    admin.solBalance    -= solEach;
    admin.tokenBalance  -= tokensEach;
    console.log(chalk.blue(
      `    admin → W${String(w.number).padStart(2)}  ${solEach.toFixed(6)} SOL + ${tokensEach.toFixed(0)} tokens`
    ));
  }
}

// ── Wallet table ──────────────────────────────────────────────────────────────
function printTable(header: string, admin: SimWallet, wallets: SimWallet[]) {
  const line = '─'.repeat(82);
  console.log(chalk.bold.cyan(`\n╔═ ${header} ${'═'.repeat(Math.max(0, 75 - header.length))}╗`));
  console.log(chalk.gray(`  ${'#'.padEnd(5)} ${'Label'.padEnd(12)} ${'SOL Balance'.padEnd(14)} ${'Tokens'.padEnd(16)} ${'Buys'.padEnd(6)} ${'Sells'.padEnd(6)} Errors`));
  console.log(chalk.gray('  ' + line));

  const row = (w: SimWallet, isAdmin = false) => {
    const hasError = w.errors.length > 0;
    const dead     = !isAdmin && w.solBalance < CFG.RENT_EXEMPT_SWAP_FEE;
    const color    = isAdmin ? chalk.yellow : (dead ? chalk.red : (hasError ? chalk.magenta : chalk.white));
    const errStr   = hasError ? chalk.red(`⚠ ${w.errors.length}`) : '';
    console.log(color(
      `  ${String(w.number).padEnd(5)} ${w.label.padEnd(12)} ${w.solBalance.toFixed(6).padEnd(14)}` +
      ` ${w.tokenBalance.toFixed(0).padEnd(16)} ${String(w.buyCount).padEnd(6)} ${String(w.sellCount).padEnd(6)} `
    ) + errStr);
    if (hasError && !isAdmin) {
      for (const e of w.errors) console.log(chalk.red(`         ↳ ${e}`));
    }
  };

  row(admin, true);
  for (const w of wallets) row(w);

  const totalSol    = wallets.reduce((s, w) => s + w.solBalance, 0);
  const totalTokens = wallets.reduce((s, w) => s + w.tokenBalance, 0);
  const totalBuys   = wallets.reduce((s, w) => s + w.buyCount, 0);
  const totalSells  = wallets.reduce((s, w) => s + w.sellCount, 0);
  const neverTraded = wallets.filter(w => w.buyCount === 0 && w.sellCount === 0);

  console.log(chalk.gray('  ' + line));
  console.log(chalk.gray(
    `  ${'TOTAL'.padEnd(5)} ${'(trading)'.padEnd(12)} ${totalSol.toFixed(6).padEnd(14)} ${totalTokens.toFixed(0).padEnd(16)} ${String(totalBuys).padEnd(6)} ${String(totalSells).padEnd(6)}`
  ));

  if (neverTraded.length > 0) {
    console.log(chalk.red.bold(
      `  ⚠ WALLETS WITH ZERO SWAPS: ${neverTraded.map(w => `W${w.number}(${w.solBalance.toFixed(4)} SOL)`).join('  ')}`
    ));
  }
  console.log(chalk.bold.cyan('╚' + '═'.repeat(82) + '╝'));
}

// ── Bug reporter ──────────────────────────────────────────────────────────────
function printBugReport(bugs: BugReport[]) {
  console.log(chalk.bold.white(`\n${'═'.repeat(82)}`));
  console.log(chalk.bold.white('  BUG / LOGIC REPORT'));
  console.log(chalk.bold.white('═'.repeat(82)));
  if (bugs.length === 0) {
    console.log(chalk.green('  No issues detected in simulated logic.'));
  } else {
    for (const b of bugs) {
      const color = b.severity === 'CRITICAL' ? chalk.red.bold : chalk.yellow;
      console.log(color(`\n  [${b.severity}] ${b.location}`));
      console.log(chalk.white(`  ${b.message}`));
      if (b.fix) console.log(chalk.green(`  FIX: ${b.fix}`));
    }
  }
  console.log(chalk.bold.white('\n' + '═'.repeat(82)));
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  console.log(chalk.bold.white('\n╔══════════════════════════════════════════════════════════════════════════════╗'));
  console.log(chalk.bold.white(`║  RAYDIUM VOLUME BOT — END-TO-END SIMULATION                                  ║`));
  console.log(chalk.bold.white(`║  ${NUM_WALLETS} wallets  |  ${NUM_LAPS} laps  |  No real TXs  |  No RPC  |  No SOL spent${' '.repeat(Math.max(0, 30 - NUM_WALLETS.toString().length - NUM_LAPS.toString().length))}║`));
  console.log(chalk.bold.white('╚══════════════════════════════════════════════════════════════════════════════╝\n'));

  console.log(chalk.gray(`  Token price:    ${CFG.SIM_TOKEN_PRICE_SOL} SOL/token  (1 SOL = ${(1 / CFG.SIM_TOKEN_PRICE_SOL).toLocaleString()} tokens)`));
  console.log(chalk.gray(`  Rounds per lap: ${CFG.NUM_ROUNDS} (${CFG.ROUND_DURATION_MS / 1000}s each, mixed buy/sell)`));
  console.log(chalk.gray(`  Buy range:      ${CFG.minPercentage}–${CFG.maxPercentage}% of SOL balance per swap`));
  console.log(chalk.gray(`  Sell range:     ${CFG.minSellPercent}–${CFG.maxSellPercent}% of token balance per swap`));
  console.log(chalk.gray(`  Seed per wallet: ${CFG.INITIAL_SOL_PER_WALLET} SOL\n`));

  if (CFG.JITO_ENABLED) {
    console.log(chalk.bold.green('  [JITO MODE] Buys bundled in groups of 4 — tips deducted from admin per bundle'));
    console.log(chalk.bold.green(`  [JITO MODE] Tip: ${CFG.JITO_TIP_LAMPORTS} lamports per bundle | Sells: direct broadcast (unchanged)\n`));
  }

  if (CFG.LAUNCH_MODE) {
    console.log(chalk.bold.magenta(`  [LAUNCH MODE] ${CFG.LAUNCH_MODE.toUpperCase()} — simulating token creation + bundled snipe\n`));
  }

  const bugs: BugReport[] = [];
  let totalJitoTipsSol = 0; // accumulated across all laps when JITO_ENABLED

  // Create admin wallet
  const admin = makeWallet(0, 'ADMIN', CFG.INITIAL_ADMIN_SOL);
  console.log(chalk.yellow(`  Admin wallet seeded with ${CFG.INITIAL_ADMIN_SOL} SOL`));

  // ── LAUNCH PHASE (if launch mode) ──────────────────────────────────────
  let launchMintAddress = '';
  if (CFG.LAUNCH_MODE) {
    console.log(chalk.bold.white(`\n${'━'.repeat(82)}`));
    console.log(chalk.bold.white('  LAUNCH PHASE'));
    console.log(chalk.bold.white('━'.repeat(82)));

    launchMintAddress = `SIM_MINT_${String(++_walletSeq).padStart(4, '0')}${'x'.repeat(24)}`;

    if (CFG.LAUNCH_MODE === 'pumpfun') {
      // ── pump.fun launch simulation ─────────────────────────────────────
      console.log(chalk.magenta.bold('\n  ▶ PUMP.FUN TOKEN CREATION'));
      console.log(chalk.gray(`    Token:     ${CFG.LAUNCH_TOKEN_NAME} (${CFG.LAUNCH_TOKEN_SYMBOL})`));
      console.log(chalk.gray(`    Supply:    ${CFG.LAUNCH_TOKEN_SUPPLY.toLocaleString()}`));
      console.log(chalk.gray(`    Mint:      ${launchMintAddress}`));
      console.log(chalk.green(`    ✓ Metadata uploaded to IPFS (simulated)`));
      console.log(chalk.green(`    ✓ Create tx built`));

      // Dev buy
      if (CFG.LAUNCH_DEV_BUY_SOL > 0) {
        const devTokens = CFG.LAUNCH_DEV_BUY_SOL / CFG.SIM_TOKEN_PRICE_SOL;
        admin.solBalance -= CFG.LAUNCH_DEV_BUY_SOL + CFG.SIM_SWAP_FEE_SOL;
        admin.tokenBalance += devTokens;
        console.log(chalk.green(`    ✓ Dev buy:   ${CFG.LAUNCH_DEV_BUY_SOL} SOL → ${devTokens.toLocaleString()} tokens`));
      }

      // Snipe buys
      console.log(chalk.magenta.bold(`\n  ▶ BUNDLE: [createTx + ${CFG.LAUNCH_SNIPE_COUNT} snipeTx + tipTx]`));
      const snipeWallets: SimWallet[] = [];
      for (let i = 0; i < CFG.LAUNCH_SNIPE_COUNT; i++) {
        const w = makeWallet(100 + i, `SNIPE${i + 1}`, 0);
        // Fund snipe wallet
        const fundAmount = CFG.LAUNCH_SNIPE_SOL + 0.005;
        admin.solBalance -= fundAmount;
        w.solBalance = fundAmount;
        // Execute snipe buy
        const tokens = CFG.LAUNCH_SNIPE_SOL / CFG.SIM_TOKEN_PRICE_SOL;
        w.solBalance -= CFG.LAUNCH_SNIPE_SOL + CFG.SIM_SWAP_FEE_SOL;
        w.tokenBalance += tokens;
        w.buyCount++;
        snipeWallets.push(w);
        console.log(chalk.green(
          `    ✓ Snipe #${i + 1}: W${w.number} BUY ${CFG.LAUNCH_SNIPE_SOL} SOL → ${tokens.toLocaleString()} tokens`
        ));
      }

      // Jito tip
      const tipSol = CFG.LAUNCH_TIP_LAMPORTS / LAMPORTS;
      admin.solBalance -= tipSol;
      totalJitoTipsSol += tipSol;
      console.log(chalk.gray(`    TIP: ${CFG.LAUNCH_TIP_LAMPORTS} lamports (${tipSol.toFixed(6)} SOL) → Jito tip account`));
      console.log(chalk.bold.green('    ✓ BUNDLE LANDED (simulated)'));

      // Post-launch
      console.log(chalk.magenta.bold('\n  ▶ POST-LAUNCH'));
      if (CFG.LAUNCH_REVOKE_MINT)   console.log(chalk.green('    ✓ Mint authority revoked'));
      if (CFG.LAUNCH_REVOKE_FREEZE) console.log(chalk.green('    ✓ Freeze authority revoked'));

      // Snipe wallets become the initial trading wallets (or merge)
      console.log(chalk.cyan(`\n  Snipe wallets transition to trading phase...`));
      // Collect all from snipe wallets → admin, then redistribute fresh
      let snipeSol = 0, snipeTokens = 0;
      for (const w of snipeWallets) {
        snipeSol += Math.max(0, w.solBalance - 0.00095);
        snipeTokens += w.tokenBalance;
      }
      admin.solBalance += snipeSol;
      admin.tokenBalance += snipeTokens;

      printTable('AFTER LAUNCH (pre-trading)', admin, snipeWallets);

    } else {
      // ── Raydium CPMM launch simulation ─────────────────────────────────
      console.log(chalk.magenta.bold('\n  ▶ SPL TOKEN CREATION'));
      console.log(chalk.gray(`    Token:     ${CFG.LAUNCH_TOKEN_NAME} (${CFG.LAUNCH_TOKEN_SYMBOL})`));
      console.log(chalk.gray(`    Supply:    ${CFG.LAUNCH_TOKEN_SUPPLY.toLocaleString()}`));
      console.log(chalk.gray(`    Decimals:  ${CFG.LAUNCH_TOKEN_DECIMALS}`));
      console.log(chalk.gray(`    Mint:      ${launchMintAddress}`));
      console.log(chalk.green('    ✓ Mint account created'));
      console.log(chalk.green('    ✓ Supply minted to admin'));
      admin.tokenBalance = CFG.LAUNCH_TOKEN_SUPPLY;
      admin.solBalance -= 0.003; // rent + fee

      console.log(chalk.magenta.bold('\n  ▶ CPMM POOL CREATION'));
      const tokenForPool = CFG.LAUNCH_TOKEN_SUPPLY * (CFG.LAUNCH_LIQUIDITY_TOKEN_PCT / 100);
      const pricePerToken = CFG.LAUNCH_LIQUIDITY_SOL / tokenForPool;
      console.log(chalk.gray(`    Token side:  ${tokenForPool.toLocaleString()} tokens (${CFG.LAUNCH_LIQUIDITY_TOKEN_PCT}% of supply)`));
      console.log(chalk.gray(`    SOL side:    ${CFG.LAUNCH_LIQUIDITY_SOL} SOL`));
      console.log(chalk.gray(`    Price:       ${pricePerToken.toExponential(4)} SOL/token`));

      admin.solBalance -= CFG.LAUNCH_LIQUIDITY_SOL + 0.05; // SOL side + pool creation fee
      admin.tokenBalance -= tokenForPool;
      console.log(chalk.green('    ✓ Pool creation tx built'));

      // Snipe buys
      console.log(chalk.magenta.bold(`\n  ▶ BUNDLE: [poolTx + ${CFG.LAUNCH_SNIPE_COUNT} snipeTx + tipTx]`));
      const snipeWallets: SimWallet[] = [];
      for (let i = 0; i < CFG.LAUNCH_SNIPE_COUNT; i++) {
        const w = makeWallet(100 + i, `SNIPE${i + 1}`, 0);
        const fundAmount = CFG.LAUNCH_SNIPE_SOL + 0.005;
        admin.solBalance -= fundAmount;
        w.solBalance = fundAmount;
        const tokens = CFG.LAUNCH_SNIPE_SOL / pricePerToken;
        w.solBalance -= CFG.LAUNCH_SNIPE_SOL + CFG.SIM_SWAP_FEE_SOL;
        w.tokenBalance += tokens;
        w.buyCount++;
        snipeWallets.push(w);
        console.log(chalk.green(
          `    ✓ Snipe #${i + 1}: W${w.number} BUY ${CFG.LAUNCH_SNIPE_SOL} SOL → ${tokens.toLocaleString()} tokens`
        ));
      }

      const tipSol = CFG.LAUNCH_TIP_LAMPORTS / LAMPORTS;
      admin.solBalance -= tipSol;
      totalJitoTipsSol += tipSol;
      console.log(chalk.gray(`    TIP: ${CFG.LAUNCH_TIP_LAMPORTS} lamports (${tipSol.toFixed(6)} SOL)`));
      console.log(chalk.bold.green('    ✓ BUNDLE LANDED (simulated)'));

      // Post-launch
      console.log(chalk.magenta.bold('\n  ▶ POST-LAUNCH'));
      if (CFG.LAUNCH_REVOKE_MINT)   console.log(chalk.green('    ✓ Mint authority revoked'));
      if (CFG.LAUNCH_REVOKE_FREEZE) console.log(chalk.green('    ✓ Freeze authority revoked'));
      if (CFG.LAUNCH_BURN_LP)       console.log(chalk.green('    ✓ LP tokens burned'));

      let snipeSol = 0, snipeTokens = 0;
      for (const w of snipeWallets) {
        snipeSol += Math.max(0, w.solBalance - 0.00095);
        snipeTokens += w.tokenBalance;
      }
      admin.solBalance += snipeSol;
      admin.tokenBalance += snipeTokens;

      printTable('AFTER LAUNCH (pre-trading)', admin, snipeWallets);
    }

    console.log(chalk.bold.white('\n  ───── TRANSITIONING TO VOLUME TRADING ─────\n'));
  }

  // Create and seed initial trading wallets (mirrors distributeSol in utility.ts)
  const launchTokensToDistribute = admin.tokenBalance; // carry launch tokens into trading
  let tradingWallets: SimWallet[] = [];
  for (let i = 1; i <= NUM_WALLETS; i++) {
    const w = makeWallet(i, `W${i}·L1`, CFG.INITIAL_SOL_PER_WALLET);
    admin.solBalance -= CFG.INITIAL_SOL_PER_WALLET;
    tradingWallets.push(w);
  }

  // Distribute launch tokens evenly to trading wallets (if any from launch phase)
  if (launchTokensToDistribute > 0) {
    const tokensEach = launchTokensToDistribute / NUM_WALLETS;
    for (const w of tradingWallets) {
      w.tokenBalance += tokensEach;
      admin.tokenBalance -= tokensEach;
    }
    console.log(chalk.green(`  Distributed ${launchTokensToDistribute.toLocaleString()} launch tokens across ${NUM_WALLETS} wallets`));
  }
  console.log(chalk.green(`  Seeded ${NUM_WALLETS} trading wallets @ ${CFG.INITIAL_SOL_PER_WALLET} SOL each`));

  // Track what keys are "in process.env" (simulates the real env state)
  let envWalletKeys = tradingWallets.map(w => w.publicKey); // lap-1 keys

  printTable('INITIAL STATE', admin, tradingWallets);

  // ── LAP LOOP ───────────────────────────────────────────────────────────────
  for (let lap = 1; lap <= NUM_LAPS; lap++) {
    console.log(chalk.bold.white(`\n${'━'.repeat(82)}`));
    console.log(chalk.bold.white(`  LAP ${lap} of ${NUM_LAPS}`));
    console.log(chalk.bold.white('━'.repeat(82)));

    // ── FLAG: Lap 2+ wallet key mismatch (the #1 correctness bug) ──────────
    if (lap >= 2) {
      const newKeys = tradingWallets.map(w => w.publicKey);
      const keysMatch = newKeys.every(k => envWalletKeys.includes(k));

      if (!keysMatch) {
        console.log(chalk.red.bold(`
  ╔════════════════════════════════════════════════════════════════════════════╗
  ║  ⚠  BUG DETECTED: LAP ${lap} — WRONG WALLETS WILL BE TRADED                  ║
  ╠════════════════════════════════════════════════════════════════════════════╣
  ║  dynamicTrade() generated ${NUM_WALLETS} new wallets and distributed SOL to them.  ║
  ║  BUT startTrading() reads WALLET_PRIVATE_KEY_N from process.env, which    ║
  ║  still contains the LAP ${lap - 1} wallet keys.                                   ║
  ║                                                                            ║
  ║  Real result: LAP ${lap} swapLoops trade from empty LAP ${lap - 1} wallets.          ║
  ║               The new wallets HOLD FUNDS but NEVER TRADE.                 ║
  ║                                                                            ║
  ║  This simulation continues using the CORRECT new wallets so you can       ║
  ║  see intended behavior. In production the bot would silently fail here.   ║
  ╚════════════════════════════════════════════════════════════════════════════╝`));

        bugs.push({
          severity: 'CRITICAL',
          location: 'dynamicTrade.ts → startTrading.ts (loadTradingConfig)',
          message:
            `After lap ${lap - 1}: dynamicTrade() generates new WalletWithNumber() and distributes funds to them, ` +
            `then calls startTrading() again. But startTrading() calls loadTradingConfig() which reads ` +
            `WALLET_PRIVATE_KEY_N from process.env — those still hold LAP ${lap - 1} keys. ` +
            `New wallets receive SOL & tokens but are never traded. LAP ${lap}+ generates zero volume.`,
          fix:
            'Before calling startTrading() on each subsequent lap, call updateEnvFile() with the new wallet keys ' +
            'so process.env is updated. Or refactor swapLoop to accept a private key argument instead of reading from env.',
        });

        bugs.push({
          severity: 'WARNING',
          location: 'startTrading.ts → listenForPauseCommand()',
          message:
            'listenForPauseCommand() is called inside startTrading() which runs every lap. ' +
            'Each call adds another keypress listener to process.stdin without removing the previous one. ' +
            `After ${NUM_LAPS} laps there are ${NUM_LAPS} duplicate listeners.`,
          fix: 'Call listenForPauseCommand() once at startup (in index.ts), not inside startTrading().',
        });
      }
    }

    // ── MIXED ROUNDS (buys & sells interleaved) ────────────────────────────
    for (let round = 1; round <= CFG.NUM_ROUNDS; round++) {
      if (CFG.JITO_ENABLED) {
        totalJitoTipsSol += await runMixedRoundJito(tradingWallets, admin, lap, round, CFG.ROUND_DURATION_MS);
      } else {
        await runMixedRound(tradingWallets, lap, round, CFG.ROUND_DURATION_MS);
      }
    }

    printTable(`LAP ${lap} — AFTER TRADING`, admin, tradingWallets);

    // Check for wallets that never traded this lap
    const neverTraded = tradingWallets.filter(w => w.buyCount === 0 && w.sellCount === 0);
    if (neverTraded.length > 0) {
      bugs.push({
        severity: 'WARNING',
        location: 'swapLoop / runBuyPhase',
        message: `LAP ${lap}: ${neverTraded.length} wallet(s) never executed a swap: ` +
          neverTraded.map(w => `W${w.number} (${w.solBalance.toFixed(6)} SOL, ${w.errors.length} errors)`).join(', '),
      });
    }

    // ── COLLECT ─────────────────────────────────────────────────────────────
    const { totalSol, totalTokens } = collect(admin, tradingWallets);

    if (totalSol === 0 && totalTokens === 0) {
      bugs.push({
        severity: 'CRITICAL',
        location: 'dynamicTrade.ts → logTradingLapResults',
        message: `LAP ${lap}: Collected 0 SOL and 0 tokens. ` +
          'Real code: continueTrading = false → bot stops permanently. ' +
          'Cause: all wallet balances are at or below the keepSol threshold.',
        fix: 'Reduce keepSol threshold or ensure wallets are funded above the minimum before trading.',
      });
      console.log(chalk.red.bold(`\n  SIMULATION STOPPED — real bot would terminate here.\n`));
      printBugReport(bugs);
      return;
    }

    // ── GENERATE NEW WALLETS ────────────────────────────────────────────────
    if (lap < NUM_LAPS) {
      const newWallets: SimWallet[] = [];
      for (let i = 1; i <= NUM_WALLETS; i++) {
        newWallets.push(makeWallet(i, `W${i}·L${lap + 1}`, 0));
      }
      console.log(chalk.green(`\n  ▶ Generated ${NUM_WALLETS} new wallets for LAP ${lap + 1}`));

      distribute(admin, newWallets, totalSol, totalTokens);
      printTable(`LAP ${lap} → ${lap + 1} TRANSITION (new wallets funded)`, admin, newWallets);

      // startTrading() now receives wallets directly (our fix) so env keys match
      envWalletKeys = newWallets.map(w => w.publicKey);
      tradingWallets = newWallets;
    }
  }

  // ── FINAL STATE ────────────────────────────────────────────────────────────
  printTable('FINAL STATE', admin, tradingWallets);

  // ── ACCOUNTING CHECK ───────────────────────────────────────────────────────
  console.log(chalk.bold.cyan('\n  ACCOUNTING'));
  const startingTotal = CFG.INITIAL_ADMIN_SOL;
  const endingSol     = admin.solBalance + tradingWallets.reduce((s, w) => s + w.solBalance, 0);
  const endingTokens  = admin.tokenBalance + tradingWallets.reduce((s, w) => s + w.tokenBalance, 0);
  const tokenValueSol = endingTokens * CFG.SIM_TOKEN_PRICE_SOL;
  const endingTotal   = endingSol + tokenValueSol;
  const feesLost      = startingTotal - endingTotal;
  console.log(chalk.gray(`  Starting SOL (admin seed):  ${startingTotal.toFixed(6)}`));
  console.log(chalk.gray(`  Ending SOL (all wallets):   ${endingSol.toFixed(6)}`));
  console.log(chalk.gray(`  Ending tokens (all):        ${endingTokens.toFixed(0)} (≈ ${tokenValueSol.toFixed(6)} SOL at sim price)`));
  console.log(chalk.gray(`  Total ending value:         ${endingTotal.toFixed(6)} SOL`));
  console.log(chalk.gray(`  Simulated fees + slippage:  ${feesLost.toFixed(6)} SOL`));
  console.log(chalk.gray(`  Fees as % of starting:      ${pct(feesLost, startingTotal)}`));
  if (CFG.JITO_ENABLED) {
    const nonTipFees = feesLost - totalJitoTipsSol;
    const tipPct = startingTotal > 0 ? (totalJitoTipsSol / startingTotal) * 100 : 0;
    console.log(chalk.gray(`  Jito tips paid (all laps):   ${totalJitoTipsSol.toFixed(6)} SOL (${tipPct.toFixed(2)}% of starting)`) );
    console.log(chalk.gray(`  Swap fees (ex-tips):         ${nonTipFees.toFixed(6)} SOL`));
    if (tipPct > 10) {
      console.log(chalk.red(`  ⚠ Tip cost > 10% of starting SOL — consider lowering JITO_TIP_LAMPORTS or reducing swap frequency`));
    }
  }

  const totalBuys  = tradingWallets.reduce((s, w) => s + w.buyCount, 0);
  const totalSells = tradingWallets.reduce((s, w) => s + w.sellCount, 0);
  const errorCount = tradingWallets.reduce((s, w) => s + w.errors.length, 0);
  console.log(chalk.gray(`  Total buys (last lap):       ${totalBuys}`));
  console.log(chalk.gray(`  Total sells (last lap):      ${totalSells}`));
  console.log(chalk.gray(`  Swap errors:                 ${errorCount}`));

  // ── BUG REPORT ─────────────────────────────────────────────────────────────
  printBugReport(bugs);

  console.log(chalk.gray('  Run with more wallets/laps:  npx ts-node simulate.ts 10 3\n'));
  console.log(chalk.gray('  Jito bundle mode:            npx ts-node simulate.ts 5 3 jito\n'));
}

main().catch(err => {
  console.error(chalk.red(`\nFatal: ${err.message}\n${err.stack}`));
  process.exit(1);
});
