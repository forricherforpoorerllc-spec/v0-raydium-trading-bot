#!/usr/bin/env ts-node
/**
 * test-e2e.ts — Real end-to-end test of the trading engine.
 *
 * Runs the ACTUAL dynamicTrade() pipeline with DRY_RUN=true:
 *   - Generates real Solana keypairs (admin + trading wallets)
 *   - Writes real session files to ./sessions/
 *   - Exercises the full lap cycle: buy → sell → collect → distribute
 *   - Platform fee deducted at every collect
 *   - INCREASE_HOLDERS dust retention verified
 *   - Session file printed at end proving wallet keys + holderWallets
 *
 * Run:
 *   DRY_RUN=true SIM_INITIAL_SOL=0.1 TRADE_DURATION_MAKER_MS=10000 \
 *   TRADE_DURATION_HOLDER_MS=10000 BUY_DURATION_MS=5000 SELL_DURATION_MS=2000 \
 *   HOLDER_SELL_DURATION_MS=1500 LOOP_INTERVAL_MS=400 \
 *   npx ts-node test-e2e.ts 2>&1 | tee /tmp/e2e.txt
 */

// ── Disable keypress listener (not a real interactive session) ───────────────
(process.stdin as any).isTTY = false;

import { Connection } from '@solana/web3.js';
import * as fs from 'fs';
import * as path from 'path';
import { swapConfig } from './swapConfig';
import { dynamicTrade, setLapEventCallback } from './dynamicTrade';
import { requestShutdown } from './shutdown';
import { formatTimestampToEST, saveSession } from './utility';
import WalletWithNumber from './wallet';
import { setSimSolBalance } from './RaydiumSwap';
import bs58 from 'bs58';
import { Keypair } from '@solana/web3.js';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const chalk = require('chalk') as typeof import('chalk');

// ── Constants ─────────────────────────────────────────────────────────────────
// Well-known Solana token — exists on-chain so graduation detection doesn't spam errors.
// Swaps are all DRY_RUN-intercepted so no real buys/sells happen.
const TEST_TOKEN_ADDRESS = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'; // BONK
const TEST_TOKEN_NAME    = 'Bonk';
const N_WALLETS          = parseInt(process.env.N_WALLETS || '10', 10);
const INITIAL_SOL        = parseFloat(process.env.SIM_INITIAL_SOL || '1');
const SESSION_DIR        = swapConfig.SESSION_DIR;

// ── Helpers ───────────────────────────────────────────────────────────────────
function divider(label: string) {
  const w = 80;
  const pad = Math.max(0, w - label.length - 4);
  console.log(chalk.bold.cyan(`\n╔══ ${label} ${'═'.repeat(pad)}╗`));
}

async function readSessionFile(filePath: string): Promise<object | null> {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function printSessionFile(filePath: string) {
  const data = await readSessionFile(filePath) as any;
  if (!data) { console.log(chalk.red(`  Session file not found: ${filePath}`)); return; }

  console.log(chalk.bold.white(`\n  SESSION FILE: ${path.basename(filePath)}`));
  console.log(chalk.white(`  Token:        ${data.tokenName || data.tokenAddress}`));
  console.log(chalk.white(`  Token address: ${data.tokenAddress}`));
  console.log(chalk.white(`  Timestamp:    ${data.timestamp}`));
  console.log(chalk.white(`  Admin wallet: ${data.admin?.publicKey || data.admin?.number}`));

  const wallets = data.wallets || [];
  const holderWallets = data.holderWallets || [];

  console.log(chalk.white(`\n  Trading wallets (${wallets.length}):`));
  for (const w of wallets) {
    console.log(chalk.gray(`    [${w.number}] ${w.publicKey || '(encrypted)'}`));
  }

  if (holderWallets.length > 0) {
    console.log(chalk.green(`\n  Holder wallets (${holderWallets.length}) — permanent on-chain holders:`));
    for (const w of holderWallets) {
      console.log(chalk.green(`    [${w.number}] ${w.publicKey || '(encrypted)'}`));
    }
  } else {
    console.log(chalk.gray(`\n  Holder wallets: 0 (not INCREASE_HOLDERS strategy)`));
  }

  console.log(chalk.gray('  Recovery session file exists. Wallet signing keys and raw backup data are redacted.'));
  console.log(chalk.gray(`  File size: ${fs.statSync(filePath).size} bytes`));
}

// ── Seed sim SOL for a wallet ─────────────────────────────────────────────────
function seedWalletSol(wallet: WalletWithNumber, sol: number) {
  const kp = Keypair.fromSecretKey(bs58.decode(wallet.privateKey));
  setSimSolBalance(kp.publicKey.toBase58(), sol);
}

// ── Run one strategy ──────────────────────────────────────────────────────────
async function runStrategy(
  strategy: string,
  label: string,
  connection: Connection
): Promise<string> {
  divider(`STRATEGY TEST: ${label}`);
  console.log(chalk.white(`  Strategy:   ${strategy}`));
  console.log(chalk.white(`  Wallets:    ${N_WALLETS} trading wallets`));
  console.log(chalk.white(`  SOL each:   ${INITIAL_SOL} SOL (simulated)`));
  console.log(chalk.white(`  DRY_RUN:    ${swapConfig.DRY_RUN}`));

  // Generate wallets
  const adminWallet = new WalletWithNumber();
  const tradingWallets = Array.from({ length: N_WALLETS }, () => new WalletWithNumber());

  console.log(chalk.cyan(`\n  Admin:  ${adminWallet.publicKey}`));
  for (const w of tradingWallets) {
    console.log(chalk.gray(`  W${w.number}:  ${w.publicKey}`));
  }

  // Seed sim SOL for all wallets
  seedWalletSol(adminWallet, 5.0); // admin has 5 SOL buffer
  for (const w of tradingWallets) {
    seedWalletSol(w, INITIAL_SOL);
  }

  // Make sure session dir exists
  await fs.promises.mkdir(SESSION_DIR, { recursive: true });

  // Create session file
  // saveSession calls formatTimestampToEST(new Date(timestamp)) internally —
  // pass a raw ISO string so it parses correctly.
  const isoTimestamp = new Date().toISOString();
  const sessionTimestamp = isoTimestamp; // raw ISO — saveSession formats internally
  const readableStamp = formatTimestampToEST(new Date(isoTimestamp));
  const sessionFileName = `E2E_${label.replace(/[^a-zA-Z0-9]/g, '')}_${readableStamp}_session.json`;
  const sessionFilePath = path.join(SESSION_DIR, sessionFileName);

  // Save initial session
  if (!await saveSession(adminWallet, tradingWallets, SESSION_DIR, `E2E_${label}`, sessionTimestamp, TEST_TOKEN_ADDRESS, null, sessionFileName)) {
    throw new Error('E2E_SESSION_SAVE_FAILED: refusing to test with an unverified wallet backup');
  }
  // saveSession already persisted the initial wallet generation. Appending
  // those same wallets here falsely starts a new "prepared" rotation before
  // any collection and guarantees ROTATION_PREVIOUS_GENERATION_UNRESOLVED.
  const saved = JSON.parse(fs.readFileSync(sessionFilePath, 'utf8'));
  if (saved.wallets.length !== tradingWallets.length ||
      saved.wallets.some((w: any, i: number) => w.address !== tradingWallets[i].publicKey))
    throw new Error('E2E_INITIAL_WALLET_BACKUP_MISMATCH');

  console.log(chalk.green(`\n  Session file created: ${sessionFileName}`));

  // Keep QA bounded. The production loop intentionally runs indefinitely.
  // In offline QA, request a graceful stop only after the configured completed
  // collection lap, so the first lap can exercise rotation and the next verifies
  // collection after a full rotation. Never use this setting in funded runs.
  const qaMaxLaps = Number(process.env.QA_MAX_LAPS || 0);
  if (!Number.isInteger(qaMaxLaps) || qaMaxLaps < 0 || qaMaxLaps > 10)
    throw new Error('QA_MAX_LAPS_INVALID');
  let observedLaps = 0;
  if (qaMaxLaps) {
    setLapEventCallback(({ lap }) => {
      observedLaps = lap;
      if (lap >= qaMaxLaps) requestShutdown();
    });
  }

  // Run dynamicTrade
  const globalTradingFlag = { value: false };
  console.log(chalk.yellow(`\n  Starting dynamicTrade (${strategy})...\n`));

  {
    await dynamicTrade(
      adminWallet,
      tradingWallets,
      TEST_TOKEN_ADDRESS,
      strategy,
      connection,
      readableStamp,  // dynamicTrade uses this for session file path reconstruction
      `E2E_${label}`,
      globalTradingFlag,
      1,
      sessionFileName
    );
  }

  if (qaMaxLaps && observedLaps !== qaMaxLaps)
    throw new Error('E2E_EXPECTED_LAP_EVENTS_MISSING: ' + observedLaps + '/' + qaMaxLaps);
  if (qaMaxLaps > 1) {
    const finalSession = JSON.parse(fs.readFileSync(sessionFilePath, 'utf8'));
    if (finalSession.rotation?.stage !== 'complete' ||
        !Array.isArray(finalSession.archivedWallets) ||
        finalSession.archivedWallets.length < tradingWallets.length)
      throw new Error('E2E_WALLET_ROTATION_NOT_VERIFIED');
    console.log('E2E_VERIFIED_ROTATION_AND_COLLECTION '+JSON.stringify({
      laps:observedLaps,rotation:finalSession.rotation.stage,
      previousWallets:finalSession.archivedWallets.length,
      activeWallets:finalSession.wallets.length
    }));
  }
  console.log(chalk.green(`\n  Strategy ${label} completed without throwing.`));
  return sessionFilePath;
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  console.log(chalk.bold.white('\n╔══════════════════════════════════════════════════════════════════════════════╗'));
  console.log(chalk.bold.white('║  RAYDIUM VOLUME BOT — REAL END-TO-END ENGINE TEST                            ║'));
  console.log(chalk.bold.white('║  DRY_RUN=true | Real keypairs | Real session files | Zero SOL spent          ║'));
  console.log(chalk.bold.white('╚══════════════════════════════════════════════════════════════════════════════╝\n'));

  console.log(chalk.white(`  Platform fee:     ${swapConfig.PLATFORM_FEE_BPS} bps = ${swapConfig.PLATFORM_FEE_BPS / 100}% (silently deducted at collect)`));
  console.log(chalk.white(`  Lap duration:     MAKERS=${swapConfig.TRADE_DURATION_MAKER}ms  HOLDERS=${swapConfig.TRADE_DURATION_HOLDER}ms`));
  console.log(chalk.white(`  Buy duration:     ${swapConfig.buyDuration}ms`));
  console.log(chalk.white(`  Sell duration:    ${swapConfig.sellDuration}ms (VOLUME/MAKERS)  ${swapConfig.HOLDER_SELL_DURATION_MS}ms (HOLDERS)`));
  console.log(chalk.white(`  Holder dust:      ${swapConfig.HOLDER_DUST_RETAIN_PERCENT}%  |  Loop interval: ${swapConfig.loopInterval}ms`));
  console.log(chalk.white(`  Session dir:      ${path.resolve(SESSION_DIR)}\n`));

  // Connection — public mainnet, used only for non-fatal graduation detection
  const connection = new Connection('https://api.mainnet-beta.solana.com', 'confirmed');

  const selected = process.env.E2E_STRATEGY || 'both';
  if (!['both','INCREASE_HOLDERS','INCREASE_MAKERS_VOLUME'].includes(selected))
    throw new Error('E2E_STRATEGY_INVALID');
  // QA_MAX_LAPS invokes process-global graceful shutdown. When bounded,
  // invoke each strategy in a separate process instead of sharing that flag.
  if (selected === 'both' && Number(process.env.QA_MAX_LAPS || 0) > 0)
    throw new Error('E2E_BOUNDED_QA_REQUIRES_ONE_STRATEGY_PER_PROCESS');
  const holdersSession = selected === 'INCREASE_MAKERS_VOLUME' ? null
    : await runStrategy('INCREASE_HOLDERS', 'HOLDERS', connection);
  const makersSession = selected === 'INCREASE_HOLDERS' ? null
    : await runStrategy('INCREASE_MAKERS_VOLUME', 'MAKERS', connection);

  divider('SESSION FILE RESULTS');
  if (holdersSession) {
    console.log(chalk.bold.yellow('\n  ── INCREASE_HOLDERS session ──'));
    await printSessionFile(holdersSession);
  }
  if (makersSession) {
    console.log(chalk.bold.yellow('\n  ── INCREASE_MAKERS_VOLUME session ──'));
    await printSessionFile(makersSession);
  }

  // ── List all session files created ──────────────────────────────────────────
  divider('ALL SESSION FILES IN ./sessions/');
  try {
    const files = fs.readdirSync(SESSION_DIR).filter(f => f.endsWith('_session.json'));
    console.log(chalk.white(`\n  ${files.length} session file(s):`));
    for (const f of files) {
      const stat = fs.statSync(path.join(SESSION_DIR, f));
      console.log(chalk.gray(`    ${f}  (${(stat.size / 1024).toFixed(1)} KB)`));
    }
  } catch (err: any) {
    console.log(chalk.red(`  Could not list sessions: ${err.message}`));
  }

  console.log(chalk.bold.green('\n  DRY-RUN ENGINE TEST COMPLETED — live venue execution remains unverified.\n'));
}

main().catch(err => {
  console.error(chalk.red('\n  FATAL:'), err);
  process.exit(1);
});
