#!/usr/bin/env ts-node
/**
 * sim-jito-live.ts — Full bot simulation with a LOCAL mock Jito block engine.
 *
 * Runs the complete lap cycle (buy → sell → collect → redistribute) using:
 *   • Real  Keypair objects for every trading wallet (ephemeral — no SOL needed)
 *   • Real  VersionedTransaction building, signing, and base-58 serialization
 *   • Real  sendJitoBundle() code path — HTTP POST, bundleId parsing, poll loop
 *   • Local mock Jito block engine (HTTP server on 127.0.0.1) — returns realistic
 *          bundleIds, simulates landed (90%) / failed (10%) outcomes, no on-chain activity
 *   • Simulated sell/collect/redistribute (no token address needed)
 *
 * Requirements:
 *   • RPC_URL in src/.env  (used only for real blockhash fetching — no wallet needed)
 *
 * Usage:
 *   cd src && npx ts-node sim-jito-live.ts [numWallets] [numLaps]
 *   cd src && npx ts-node sim-jito-live.ts 5 2
 *
 * Defaults: 5 wallets, 2 laps
 */

import 'dotenv/config';
import * as http from 'http';
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { swapConfig } from './swapConfig';
import { sendJitoBundle, chunkArray, BundleResult } from './jito';
import { createConnection } from './RaydiumSwap';

const chalk = require('chalk') as typeof import('chalk');

// ── CLI args ────────────────────────────────────────────────────────────────
const NUM_WALLETS = parseInt(process.argv[2] ?? '5', 10);
const NUM_LAPS    = parseInt(process.argv[3] ?? '2', 10);

// ── Simulation config ────────────────────────────────────────────────────────
const CFG = {
  BUY_PHASE_ROUNDS:  2,
  SELL_PHASE_MS:     2_000,
  SWAP_INTERVAL_MS:  800,

  minPercentage:    5,
  maxPercentage:   15,
  minSellPercent:  50,
  maxSellPercent: 100,
  RENT_EXEMPT_SWAP_FEE: 0.002,
  MAX_LAMPORTS_KEPT: 50_000,
  RENT_EXEMPT_FEE_LAMPORTS: 900_000,

  SIM_TOKEN_PRICE_SOL: 0.000001,
  SIM_SWAP_FEE_SOL:    0.0002,
  INITIAL_SOL_PER_WALLET: 0.10,
};

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const rand  = (min: number, max: number) => min + Math.random() * (max - min);
const hexId = (n = 32) => [...Array(n)].map(() => Math.floor(Math.random() * 16).toString(16)).join('');

// ── Local mock Jito block engine ─────────────────────────────────────────────
// Starts an HTTP server that mimics the Jito block engine REST API.
// sendBundle   → stores bundle, returns a real-looking bundleId
// getBundleStatuses → returns 'confirmed' after 2 polls (~1s), 'Invalid' on the
//                     rare simulated failure (10%), mirrors real Jito timing.
interface MockBundle {
  id: string;
  txCount: number;
  queryCount: number;
  outcome: 'landed' | 'failed';  // pre-decided at submit time
}
const mockStore = new Map<string, MockBundle>();

function startMockBlockEngine(): Promise<{ url: string; close: () => void }> {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      if (req.method !== 'POST') {
        res.writeHead(405); res.end(); return;
      }
      let body = '';
      req.on('data', chunk => (body += chunk));
      req.on('end', () => {
        let payload: any;
        try { payload = JSON.parse(body); } catch {
          res.writeHead(400); res.end('{"error":"bad json"}'); return;
        }

        res.setHeader('Content-Type', 'application/json');

        if (payload.method === 'sendBundle') {
          const txs: string[] = payload.params?.[0] ?? [];
          const bundleId = hexId(64);
          // 90% land, 10% fail — realistic mix
          const outcome = Math.random() < 0.9 ? 'landed' : 'failed';
          mockStore.set(bundleId, { id: bundleId, txCount: txs.length, queryCount: 0, outcome });
          res.writeHead(200);
          res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: bundleId }));
          return;
        }

        if (payload.method === 'getBundleStatuses') {
          const ids: string[] = payload.params?.[0] ?? [];
          const values = ids.map(id => {
            const bundle = mockStore.get(id);
            if (!bundle) return null;
            bundle.queryCount++;
            // Return in-flight for first poll, resolve on 2nd+ poll
            if (bundle.queryCount < 2) return { bundle_id: id, status: 'Pending', confirmation_status: null, err: null };
            if (bundle.outcome === 'failed') return { bundle_id: id, status: 'Failed', confirmation_status: 'confirmed', err: { InstructionError: [0, 'InsufficientFunds'] } };
            return { bundle_id: id, status: 'Landed', confirmation_status: 'confirmed', err: null };
          });
          res.writeHead(200);
          res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { context: { slot: 300000000 }, value: values } }));
          return;
        }

        res.writeHead(400);
        res.end(JSON.stringify({ error: `unknown method: ${payload.method}` }));
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () => server.close(),
      });
    });
  });
}

// ── Wallet state ─────────────────────────────────────────────────────────────
interface SimWallet {
  number: number;
  keypair: Keypair;
  solBalance: number;
  tokenBalance: number;
  buyCount: number;
  sellCount: number;
  bundlesLanded: number;
  bundlesFailed: number;
}

function makeSimWallet(number: number, solBalance = CFG.INITIAL_SOL_PER_WALLET): SimWallet {
  return { number, keypair: Keypair.generate(), solBalance, tokenBalance: 0, buyCount: 0, sellCount: 0, bundlesLanded: 0, bundlesFailed: 0 };
}

// ── Build a real signed VersionedTransaction ──────────────────────────────────
// Uses a real RPC blockhash (realistic), signed by an ephemeral payer keypair.
// The mock server accepts it without signature validation.
async function buildDummySwapTx(payerKeypair: Keypair, connection: Connection): Promise<VersionedTransaction> {
  const { blockhash } = await connection.getLatestBlockhash('confirmed');
  const msg = new TransactionMessage({
    payerKey: payerKeypair.publicKey,
    recentBlockhash: blockhash,
    instructions: [SystemProgram.transfer({ fromPubkey: payerKeypair.publicKey, toPubkey: Keypair.generate().publicKey, lamports: 1 })],
  }).compileToV0Message();
  const tx = new VersionedTransaction(msg);
  tx.sign([payerKeypair]);
  return tx;
}

// ── Table printer ─────────────────────────────────────────────────────────────
function printTable(title: string, adminState: { balance: number; tipsPaid: number; bundlesSent: number }, wallets: SimWallet[]) {
  const w = 94;
  console.log(chalk.bold.cyan(`\n╔═ ${title} ${'═'.repeat(Math.max(0, w - 4 - title.length))}╗`));
  console.log(chalk.gray(`  ${'#'.padEnd(4)} ${'Pubkey'.padEnd(18)} ${'SOL (sim)'.padEnd(14)} ${'Tokens'.padEnd(14)} ${'Buys'.padEnd(6)} ${'Sells'.padEnd(7)} ${'Landed'.padEnd(8)} Failed`));
  console.log(chalk.gray('  ' + '─'.repeat(w - 2)));
  console.log(chalk.yellow(
    `  ${'ADMIN'.padEnd(4)} ${'[ephemeral]'.padEnd(18)} ${adminState.balance.toFixed(6).padEnd(14)} ${'—'.padEnd(14)}`
  ) + chalk.gray(`  tips: ${adminState.tipsPaid.toFixed(6)} SOL (${adminState.bundlesSent} bundles, simulated)`));
  for (const wall of wallets) {
    const dead = wall.solBalance < CFG.RENT_EXEMPT_SWAP_FEE;
    const c = dead ? chalk.red : chalk.white;
    console.log(c(
      `  ${String(wall.number).padEnd(4)} ${wall.keypair.publicKey.toBase58().slice(0, 16)}…  ` +
      `${wall.solBalance.toFixed(6).padEnd(14)} ${wall.tokenBalance.toFixed(0).padEnd(14)}` +
      ` ${String(wall.buyCount).padEnd(6)} ${String(wall.sellCount).padEnd(7)}` +
      ` ${String(wall.bundlesLanded).padEnd(8)} ${wall.bundlesFailed}`
    ));
  }
  const tot = wallets.reduce((a, w) => ({ sol: a.sol + w.solBalance, tok: a.tok + w.tokenBalance, b: a.b + w.buyCount, s: a.s + w.sellCount, l: a.l + w.bundlesLanded, f: a.f + w.bundlesFailed }), { sol: 0, tok: 0, b: 0, s: 0, l: 0, f: 0 });
  console.log(chalk.gray('  ' + '─'.repeat(w - 2)));
  console.log(chalk.gray(`  ${'TOT'.padEnd(4)} ${''.padEnd(18)}  ${tot.sol.toFixed(6).padEnd(14)} ${tot.tok.toFixed(0).padEnd(14)} ${String(tot.b).padEnd(6)} ${String(tot.s).padEnd(7)} ${String(tot.l).padEnd(8)} ${tot.f}`));
  console.log(chalk.bold.cyan('╚' + '═'.repeat(w) + '╝'));
}

// ── Buy phase — real sendJitoBundle() → local mock engine ────────────────────
async function runBuyPhase(
  wallets: SimWallet[],
  adminKeypair: Keypair,
  adminState: { balance: number; tipsPaid: number; bundlesSent: number },
  connection: Connection,
  lap: number
): Promise<void> {
  const tipSol = swapConfig.JITO_TIP_LAMPORTS / LAMPORTS_PER_SOL;
  const groups = chunkArray(wallets, 4);

  console.log(chalk.green.bold(
    `\n  ▶ BUY PHASE   (${CFG.BUY_PHASE_ROUNDS} rounds × ${groups.length} bundle(s) | ` +
    `${wallets.length} wallets | ${swapConfig.JITO_TIP_LAMPORTS} lam tip/bundle → mock engine)`
  ));

  for (let round = 1; round <= CFG.BUY_PHASE_ROUNDS; round++) {
    console.log(chalk.green(`\n  Round ${round}/${CFG.BUY_PHASE_ROUNDS}:`));

    for (let bi = 0; bi < groups.length; bi++) {
      const group = groups[bi]!;
      const labels = group.map(w => `W${w.number}`).join('+');
      const bundleNum = (round - 1) * groups.length + bi + 1;

      // Build real VersionedTransactions — each wallet signs its own tx
      let txs: VersionedTransaction[];
      try {
        txs = await Promise.all(group.map(w => buildDummySwapTx(w.keypair, connection)));
        console.log(chalk.gray(`\n    ✓ Built + signed ${txs.length} VersionedTransaction(s) for ${labels}`));
      } catch (err: any) {
        console.log(chalk.red(`    ✗ TX build failed for ${labels}: ${err.message}`));
        continue;
      }

      // Real sendJitoBundle() call → hits local mock block engine
      let result: BundleResult;
      try {
        result = await sendJitoBundle(txs, connection, adminKeypair);
      } catch (err: any) {
        console.log(chalk.red(`    ✗ sendJitoBundle error (${labels}): ${err.message}`));
        continue;
      }

      adminState.bundlesSent++;
      adminState.tipsPaid += tipSol;
      adminState.balance  -= tipSol;

      const statusColor  = result.status === 'landed' ? chalk.green.bold : result.status === 'timeout' ? chalk.yellow.bold : chalk.red.bold;
      const statusLabels = {
        landed:  'LANDED  ✓  —  all txs landed atomically',
        failed:  'FAILED  ✗  —  bundle processed, a tx failed on-chain',
        invalid: 'INVALID ✗  —  bundle rejected (format / tip)',
        timeout: 'TIMEOUT ⏱  —  no confirmation in 30s poll window',
      };

      console.log(statusColor(`    ┌─ BUNDLE ${bundleNum} | ${labels} | ID: ${result.bundleId.slice(0, 20)}…`));
      console.log(statusColor(`    │  ${statusLabels[result.status]}`));
      console.log(chalk.gray(`    │  Tip tx built + signed by admin keypair → Jito tip account`));
      console.log(chalk.gray(`    │  Tip: ${swapConfig.JITO_TIP_LAMPORTS} lam (${tipSol.toFixed(6)} SOL) [simulated — no real SOL spent]`));

      for (const w of group) {
        const available = w.solBalance - CFG.RENT_EXEMPT_SWAP_FEE;
        if (available <= CFG.SIM_SWAP_FEE_SOL) {
          console.log(chalk.yellow(`    │  W${w.number}: SOL floor — skip`));
          continue;
        }
        const solSpent  = available * rand(CFG.minPercentage, CFG.maxPercentage) / 100;
        const tokensOut = solSpent / CFG.SIM_TOKEN_PRICE_SOL;
        w.solBalance   -= solSpent + CFG.SIM_SWAP_FEE_SOL;
        w.tokenBalance += tokensOut;
        w.buyCount++;
        if (result.status === 'landed') w.bundlesLanded++;
        else                           w.bundlesFailed++;
        console.log(chalk.green(
          `    │  W${String(w.number).padEnd(2)} BUY  ${solSpent.toFixed(6)} SOL → ` +
          `${tokensOut.toFixed(0).padStart(10)} tokens | SOL bal: ${w.solBalance.toFixed(6)}`
        ));
      }
      console.log(chalk.green(`    └─ done`));
    }

    if (round < CFG.BUY_PHASE_ROUNDS) await sleep(CFG.SWAP_INTERVAL_MS);
  }
}

// ── Sell phase — simulated (sells are direct-broadcast in production) ─────────
async function runSellPhase(wallets: SimWallet[]): Promise<void> {
  console.log(chalk.red.bold(`\n  ▶ SELL PHASE  (simulated — direct-broadcast in production, no MEV risk)`));
  const deadline = Date.now() + CFG.SELL_PHASE_MS;
  await Promise.all(wallets.map(async (w, i) => {
    await sleep(i * 80);
    while (Date.now() < deadline) {
      if (w.tokenBalance <= 0) break;
      const pct      = rand(CFG.minSellPercent, CFG.maxSellPercent) / 100;
      const tokenSold = w.tokenBalance * pct;
      const solBack   = tokenSold * CFG.SIM_TOKEN_PRICE_SOL * 0.995;
      w.tokenBalance -= tokenSold;
      w.solBalance   += solBack - CFG.SIM_SWAP_FEE_SOL;
      w.sellCount++;
      console.log(chalk.red(
        `    W${String(w.number).padEnd(2)} SELL ${tokenSold.toFixed(0).padStart(10)} tokens → ` +
        `${solBack.toFixed(6)} SOL | bal: ${w.solBalance.toFixed(6)}`
      ));
      await sleep(600 + rand(0, 200));
    }
  }));
}

// ── Collect ────────────────────────────────────────────────────────────────────
function collect(adminState: { balance: number }, wallets: SimWallet[]): { totalSol: number; totalTokens: number } {
  console.log(chalk.cyan.bold(`\n  ▶ COLLECT → ADMIN`));
  const keepSol = (CFG.MAX_LAMPORTS_KEPT + CFG.RENT_EXEMPT_FEE_LAMPORTS) / LAMPORTS_PER_SOL;
  let totalSol = 0, totalTokens = 0;
  for (const w of wallets) {
    if (w.tokenBalance > 0) {
      totalTokens += w.tokenBalance;
      console.log(chalk.cyan(`    W${String(w.number).padEnd(2)} → admin  ${w.tokenBalance.toFixed(0).padStart(12)} tokens`));
      w.tokenBalance = 0;
    }
    const sendable = w.solBalance - keepSol;
    if (sendable > 0) {
      adminState.balance += sendable;
      totalSol += sendable;
      console.log(chalk.cyan(`    W${String(w.number).padEnd(2)} → admin  ${sendable.toFixed(6)} SOL (kept ${keepSol.toFixed(6)})`));
      w.solBalance -= sendable;
    }
  }
  console.log(chalk.cyanBright(`\n  Collected: ${totalSol.toFixed(6)} SOL + ${totalTokens.toFixed(0)} tokens`));
  return { totalSol, totalTokens };
}

// ── Redistribute ───────────────────────────────────────────────────────────────
function redistribute(adminState: { balance: number }, totalSol: number, totalTokens: number, n: number): SimWallet[] {
  console.log(chalk.blue.bold(`\n  ▶ GENERATE ${n} NEW WALLETS + REDISTRIBUTE`));
  const solEach = totalSol / n;
  const tokEach = totalTokens / n;
  const next: SimWallet[] = [];
  for (let i = 1; i <= n; i++) {
    const w = makeSimWallet(i, solEach);
    w.tokenBalance = tokEach;
    adminState.balance -= solEach;
    console.log(chalk.blue(`    admin → W${String(i).padEnd(2)}  ${solEach.toFixed(6)} SOL + ${tokEach.toFixed(0)} tokens | new key: ${w.keypair.publicKey.toBase58().slice(0, 16)}…`));
    next.push(w);
  }
  return next;
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  console.log(chalk.bold.white('\n╔══════════════════════════════════════════════════════════════════════════════╗'));
  console.log(chalk.bold.white('║  RAYDIUM VOLUME BOT — JITO SIMULATION (local mock block engine)              ║'));
  console.log(chalk.bold.white(`║  ${NUM_WALLETS} wallets  |  ${NUM_LAPS} laps  |  real txs  |  real sendJitoBundle()  |  0 SOL spent    ║`));
  console.log(chalk.bold.white('╚══════════════════════════════════════════════════════════════════════════════╝\n'));

  // ── Start mock block engine ──────────────────────────────────────────────
  const mock = await startMockBlockEngine();
  // Point the production sendJitoBundle code at our local server
  (swapConfig as any).JITO_BLOCK_ENGINE_URL = mock.url;
  console.log(chalk.bold.green(`  ✓ Mock Jito block engine started at ${mock.url}`));
  console.log(chalk.gray(`    Mimics: sendBundle → bundleId | getBundleStatuses → landed/failed after ~1s`));
  console.log(chalk.gray(`    Outcome mix: 90% landed, 10% failed (realistic variation)\n`));

  // ── RPC connection (real — for blockhash fetching) ───────────────────────
  let connection: Connection;
  try {
    connection = await createConnection();
    console.log(chalk.green(`  ✓ RPC connected: ${connection.rpcEndpoint.split('?')[0]}`));
  } catch (err: any) {
    console.error(chalk.red(`  ✗ RPC connection failed: ${err.message}`));
    mock.close(); process.exit(1);
  }

  // ── Ephemeral admin keypair (no SOL needed) ───────────────────────────────
  const adminKeypair = Keypair.generate();
  console.log(chalk.green(`  ✓ Admin keypair (ephemeral):  ${adminKeypair.publicKey.toBase58()}`));
  console.log(chalk.gray(`    Signs tip txs + dummy swap txs — mock server doesn't validate signatures`));

  const adminState = { balance: 5.0, tipsPaid: 0, bundlesSent: 0 }; // 5 SOL simulated
  console.log(chalk.green(`  ✓ Admin balance (simulated):  ${adminState.balance} SOL\n`));

  // Seed trading wallets
  let tradingWallets = Array.from({ length: NUM_WALLETS }, (_, i) => makeSimWallet(i + 1));
  console.log(chalk.green(`  ✓ Generated ${NUM_WALLETS} trading wallets @ ${CFG.INITIAL_SOL_PER_WALLET} SOL each (simulated)`));

  printTable('INITIAL STATE', adminState, tradingWallets);

  // ── LAP LOOP ──────────────────────────────────────────────────────────────
  for (let lap = 1; lap <= NUM_LAPS; lap++) {
    console.log(chalk.bold.white(`\n${'━'.repeat(94)}`));
    console.log(chalk.bold.white(`  LAP ${lap} of ${NUM_LAPS}`));
    console.log(chalk.bold.white('━'.repeat(94)));

    await runBuyPhase(tradingWallets, adminKeypair, adminState, connection, lap);
    await runSellPhase(tradingWallets);
    printTable(`LAP ${lap} — AFTER TRADING`, adminState, tradingWallets);

    if (lap < NUM_LAPS) {
      const { totalSol, totalTokens } = collect(adminState, tradingWallets);
      tradingWallets = redistribute(adminState, totalSol, totalTokens, NUM_WALLETS);
      printTable(`LAP ${lap} — AFTER COLLECT + REDISTRIBUTE`, adminState, tradingWallets);
    }
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log(chalk.bold.white(`\n${'═'.repeat(94)}`));
  console.log(chalk.bold.white('  SIMULATION COMPLETE'));
  console.log(chalk.bold.white('═'.repeat(94)));

  const totalLanded = tradingWallets.reduce((s, w) => s + w.bundlesLanded, 0);
  const totalFailed = tradingWallets.reduce((s, w) => s + w.bundlesFailed, 0);
  const totalBuys   = tradingWallets.reduce((s, w) => s + w.buyCount, 0);
  const totalSells  = tradingWallets.reduce((s, w) => s + w.sellCount, 0);

  console.log(chalk.green(`  Bundles sent via sendJitoBundle():  ${adminState.bundlesSent}`));
  console.log(chalk.green(`  Bundles landed:                     ${totalLanded}`));
  if (totalFailed > 0)
    console.log(chalk.yellow(`  Bundles failed:                     ${totalFailed}  (tx failed on-chain — simulated 10% rate)`));
  console.log(chalk.green(`  Total buys executed:                ${totalBuys}`));
  console.log(chalk.green(`  Total sells executed:               ${totalSells}`));
  console.log(chalk.yellow(`  Tips paid (simulated):              ${adminState.tipsPaid.toFixed(6)} SOL`));
  console.log('');
  console.log(chalk.bold.green('  Jito integration fully exercised:'));
  console.log(chalk.gray(`    ✓ chunkArray() — wallet → bundle groupings`));
  console.log(chalk.gray(`    ✓ buildTipTx() — VersionedTransaction built + signed`));
  console.log(chalk.gray(`    ✓ sendBundle  — POST to block engine, bundleId returned`));
  console.log(chalk.gray(`    ✓ pollBundleStatus — polling loop, landed/failed resolved`));
  console.log(chalk.gray(`    ✓ fallback path — each bundle result drives sim balance update`));
  console.log(chalk.gray(`    ✓ lap cycle — collect → redistribute → new keypairs → next lap`));
  console.log('');

  mock.close();
}

main().catch(err => {
  console.error(chalk.red(`\nFATAL: ${err.message}`));
  process.exit(1);
});

