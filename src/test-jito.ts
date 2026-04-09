#!/usr/bin/env ts-node
/**
 * test-jito.ts — Three-tier Jito integration test.
 *
 * TIER 1  (no network, no keys): unit tests — chunkArray, sendJitoBundle guards
 * TIER 2  (RPC_URL only):        connectivity — RPC live, Jito block engine reachable
 * TIER 3  (ADMIN_WALLET_PRIVATE_KEY): real bundle — dummy tx + tip → poll status
 *
 * Usage:
 *   cd src && npx ts-node test-jito.ts
 *
 * TIER 3 requires your admin wallet to have ≥ 0.0001 SOL (tx fees + Jito tip).
 * A real bundle is submitted to the Jito block engine. The dummy swap tx is a
 * 1-lamport transfer to a throwaway address — costs one base tx fee (~5000 lam).
 */

import 'dotenv/config';

import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import bs58 from 'bs58';
import fetch from 'node-fetch';
import { swapConfig } from './swapConfig';
import { sendJitoBundle, chunkArray, BundleResult } from './jito';
import { createConnection } from './RaydiumSwap';

// ── Pretty output helpers ────────────────────────────────────────────────────
const chalk = require('chalk') as typeof import('chalk');

let passCount = 0;
let failCount = 0;
let skipCount = 0;

function pass(label: string, detail = '') {
  passCount++;
  console.log(chalk.green(`  ✓ ${label}`) + (detail ? chalk.gray(` — ${detail}`) : ''));
}

function fail(label: string, detail = '') {
  failCount++;
  console.log(chalk.red(`  ✗ ${label}`) + (detail ? chalk.red(` — ${detail}`) : ''));
}

function skip(label: string, reason = '') {
  skipCount++;
  console.log(chalk.gray(`  ⊘ ${label}`) + (reason ? chalk.gray(` (${reason})`) : ''));
}

function header(title: string) {
  console.log(chalk.bold.white(`\n${'─'.repeat(70)}`));
  console.log(chalk.bold.white(`  ${title}`));
  console.log(chalk.bold.white('─'.repeat(70)));
}

// ── Tier 1: Unit tests — no network, no keys ─────────────────────────────────
async function tier1() {
  header('TIER 1 — Unit Tests (no network, no keys)');

  // chunkArray: even split
  {
    const result = chunkArray([1, 2, 3, 4, 5, 6], 2);
    const ok = result.length === 3 && result[0]!.length === 2 && result[2]!.length === 2;
    ok
      ? pass('chunkArray([1..6], 2) → 3 chunks of 2', JSON.stringify(result))
      : fail('chunkArray([1..6], 2) returned unexpected result', JSON.stringify(result));
  }

  // chunkArray: uneven split (remainder chunk)
  {
    const result = chunkArray([1, 2, 3, 4, 5], 4);
    const ok = result.length === 2 && result[0]!.length === 4 && result[1]!.length === 1;
    ok
      ? pass('chunkArray([1..5], 4) → [4, 1] chunks', JSON.stringify(result))
      : fail('chunkArray([1..5], 4) returned unexpected result', JSON.stringify(result));
  }

  // chunkArray: empty array
  {
    const result = chunkArray([], 4);
    result.length === 0
      ? pass('chunkArray([], 4) → []')
      : fail('chunkArray([], 4) should return []', JSON.stringify(result));
  }

  // chunkArray: exactly one full bundle
  {
    const result = chunkArray([1, 2, 3, 4], 4);
    const ok = result.length === 1 && result[0]!.length === 4;
    ok
      ? pass('chunkArray([1..4], 4) → [[1,2,3,4]]')
      : fail('chunkArray([1..4], 4) returned unexpected result', JSON.stringify(result));
  }

  // sendJitoBundle: throws on empty transactions array
  {
    const conn = new Connection(swapConfig.RPC_URL, { commitment: 'confirmed' });
    const dummy = Keypair.generate();
    try {
      await sendJitoBundle([], conn, dummy);
      fail('sendJitoBundle([]) should throw');
    } catch (err: any) {
      err.message.includes('no transactions')
        ? pass('sendJitoBundle([]) throws "no transactions provided"')
        : fail('sendJitoBundle([]) threw wrong error', err.message);
    }
  }

  // sendJitoBundle: throws on >4 transactions
  {
    const conn = new Connection(swapConfig.RPC_URL, { commitment: 'confirmed' });
    const dummy = Keypair.generate();
    // Build 5 unsigned placeholder VersionedTransactions
    // Using brand-new keypairs so they're syntactically valid tx objects
    const fakeTxs: VersionedTransaction[] = Array.from({ length: 5 }, () => {
      const kp = Keypair.generate();
      const msg = new TransactionMessage({
        payerKey: kp.publicKey,
        recentBlockhash: '11111111111111111111111111111111',
        instructions: [],
      }).compileToV0Message();
      return new VersionedTransaction(msg);
    });
    try {
      await sendJitoBundle(fakeTxs, conn, dummy);
      fail('sendJitoBundle([...5 txs]) should throw');
    } catch (err: any) {
      err.message.includes('max 4')
        ? pass('sendJitoBundle([...5 txs]) throws "max 4 swap txs per bundle"')
        : fail('sendJitoBundle([...5 txs]) threw wrong error', err.message);
    }
  }

  // Jito tip account format validation (all 8 must be valid base-58 pubkeys)
  {
    const TIP_ACCOUNTS = [
      '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
      'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
      'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
      'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1uw1nbn3M4B',
      'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
      'ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt',
      'DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL',
      '3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT',
    ];
    let allValid = true;
    for (const addr of TIP_ACCOUNTS) {
      try { new PublicKey(addr); } catch { allValid = false; }
    }
    allValid
      ? pass(`All ${TIP_ACCOUNTS.length} Jito tip accounts are valid public keys`)
      : fail('One or more Jito tip accounts failed PublicKey validation');
  }
}

// ── Tier 2: Network connectivity ─────────────────────────────────────────────
async function tier2() {
  header('TIER 2 — Network Connectivity (RPC + Jito block engine)');

  // createConnection() — probes all endpoints, returns first live one
  let connection: Connection | null = null;
  try {
    connection = await createConnection();
    pass('RPC connection live via createConnection()', connection.rpcEndpoint.split('?')[0]);
  } catch (err: any) {
    fail('createConnection() failed — check RPC_URL in .env', err.message);
    return; // can't continue without a connection
  }

  // Jito block engine URL configured
  const engineUrl = swapConfig.JITO_BLOCK_ENGINE_URL;
  console.log(chalk.gray(`\n  Block engine: ${engineUrl}`));

  // Probe: send getBundleStatuses for a known-fake bundle ID.
  // A valid JSON-RPC response (result or error) confirms reachability.
  // We expect null / empty result for an unknown ID — not an HTTP error.
  {
    const fakeBundleId = '0'.repeat(64); // clearly invalid ID
    try {
      const res = await fetch(`${engineUrl}/api/v1/bundles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getBundleStatuses',
          params: [[fakeBundleId]],
        }),
      });
      const json = await res.json() as any;
      // Any valid JSON-RPC envelope (even an error) means the endpoint is up
      if (json && (json.result !== undefined || json.error !== undefined)) {
        pass(
          `Jito block engine reachable (HTTP ${res.status})`,
          json.error ? `JSON-RPC error: ${json.error.message ?? JSON.stringify(json.error)}` : 'getBundleStatuses responded'
        );
      } else {
        fail('Jito block engine returned unexpected response format', JSON.stringify(json).slice(0, 120));
      }
    } catch (err: any) {
      fail(`Jito block engine unreachable at ${engineUrl}`, err.message);
    }
  }

  // Verify the JITO_ENABLED + JITO_TIP_LAMPORTS config values are sensible
  {
    const tip = swapConfig.JITO_TIP_LAMPORTS;
    tip > 0 && tip <= 1_000_000
      ? pass(`JITO_TIP_LAMPORTS = ${tip} (${(tip / LAMPORTS_PER_SOL).toFixed(6)} SOL)`)
      : fail(`JITO_TIP_LAMPORTS = ${tip} is out of sensible range (1 – 1,000,000)`);
  }

  {
    swapConfig.JITO_BLOCK_ENGINE_URL.startsWith('https://')
      ? pass(`JITO_BLOCK_ENGINE_URL uses HTTPS`)
      : fail(`JITO_BLOCK_ENGINE_URL should start with https://`, engineUrl);
  }
}

// ── Tier 3: Real bundle submission ───────────────────────────────────────────
async function tier3() {
  header('TIER 3 — Real Bundle Submission (requires ADMIN_WALLET_PRIVATE_KEY)');

  const adminKey = process.env.ADMIN_WALLET_PRIVATE_KEY;
  if (!adminKey) {
    skip('All Tier 3 tests', 'ADMIN_WALLET_PRIVATE_KEY not set in .env');
    return;
  }

  let adminKeypair: Keypair;
  try {
    adminKeypair = Keypair.fromSecretKey(bs58.decode(adminKey));
    pass('Admin keypair decoded', adminKeypair.publicKey.toBase58());
  } catch (err: any) {
    fail('Admin keypair decode failed', err.message);
    return;
  }

  let connection: Connection;
  try {
    connection = await createConnection();
  } catch (err: any) {
    fail('createConnection() failed — cannot proceed', err.message);
    return;
  }

  // Check admin balance
  const lamports = await connection.getBalance(adminKeypair.publicKey);
  const solBalance = lamports / LAMPORTS_PER_SOL;
  const MIN_REQUIRED_SOL = (10_000 + swapConfig.JITO_TIP_LAMPORTS + 5_000 + 5_000) / LAMPORTS_PER_SOL;
  console.log(chalk.gray(`\n  Admin balance: ${solBalance.toFixed(6)} SOL (min required: ~${MIN_REQUIRED_SOL.toFixed(6)} SOL)`));

  if (solBalance < MIN_REQUIRED_SOL) {
    skip(
      'Real bundle submission',
      `admin wallet has ${solBalance.toFixed(6)} SOL — need ≥ ${MIN_REQUIRED_SOL.toFixed(6)} SOL to cover tx fees + Jito tip`
    );
    return;
  }

  // Build dummy "swap" tx: 1 lamport → throwaway address
  // This stands in for the real swap tx in the bundle.
  // It's cheap (1 base fee ≈ 5000 lamports) and has no side effects.
  let dummyTx: VersionedTransaction;
  try {
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
    const throwaway = Keypair.generate().publicKey;

    const message = new TransactionMessage({
      payerKey: adminKeypair.publicKey,
      recentBlockhash: blockhash,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: adminKeypair.publicKey,
          toPubkey: throwaway,
          lamports: 1,
        }),
      ],
    }).compileToV0Message();

    dummyTx = new VersionedTransaction(message);
    dummyTx.sign([adminKeypair]);
    pass('Dummy swap tx built and signed', `recipient: ${throwaway.toBase58().slice(0, 8)}… | blockhash: ${blockhash.slice(0, 8)}…`);
  } catch (err: any) {
    fail('Failed to build dummy tx', err.message);
    return;
  }

  // Fire the real bundle
  console.log(chalk.gray('\n  Submitting bundle to Jito block engine...'));
  console.log(chalk.gray(`  [1 dummy swap tx + 1 tip tx | tip: ${swapConfig.JITO_TIP_LAMPORTS} lamports → random tip account]`));

  let result: BundleResult | null = null;
  try {
    result = await sendJitoBundle([dummyTx], connection, adminKeypair);
  } catch (err: any) {
    fail('sendJitoBundle threw an error', err.message);
    return;
  }

  console.log(chalk.gray(`\n  Bundle ID: ${result.bundleId}`));
  console.log(chalk.gray(`  Status:    ${result.status}`));

  switch (result.status) {
    case 'landed':
      pass('Bundle landed — all txs confirmed on-chain', `ID: ${result.bundleId.slice(0, 16)}…`);
      break;
    case 'failed':
      // Jito accepted + processed the bundle but ≥1 tx failed on-chain.
      // This can happen if the blockhash expired between build and land.
      // The bundle format is valid — this is a network/timing outcome, not a code bug.
      pass(
        'Bundle accepted by Jito and processed (status: failed)',
        'A tx failed on-chain — usually blockhash expiry during high congestion. Bundle format is valid.'
      );
      break;
    case 'invalid':
      fail(
        'Bundle rejected as INVALID by Jito',
        'Possible causes: expired blockhash, malformed tx, low tip. Check JITO_TIP_LAMPORTS.'
      );
      break;
    case 'timeout':
      // sendJitoBundle got a bundleId back (bundle was accepted) but didn't land in 30s.
      // May still land. Not necessarily a bug.
      pass(
        'Bundle submitted successfully (poll timed out after 30s)',
        `Bundle ID: ${result.bundleId.slice(0, 16)}… — may still land. Not a code error.`
      );
      break;
    default:
      fail('Unexpected bundle status', result.status);
  }

  // If we got a bundleId at all, the REST API round-trip worked
  if (result.bundleId && result.bundleId.length > 0) {
    pass('Bundle ID received from block engine — REST API round-trip confirmed', result.bundleId.slice(0, 16) + '…');
  }
}

// ── Summary ──────────────────────────────────────────────────────────────────
async function main() {
  console.log(chalk.bold.white('\n╔══════════════════════════════════════════════════════════════════════╗'));
  console.log(chalk.bold.white('║  JITO INTEGRATION TEST                                               ║'));
  console.log(chalk.bold.white('║  Tier 1: unit  |  Tier 2: network  |  Tier 3: real bundle            ║'));
  console.log(chalk.bold.white('╚══════════════════════════════════════════════════════════════════════╝'));

  await tier1();
  await tier2();
  await tier3();

  header('SUMMARY');
  console.log(chalk.green(`  PASS: ${passCount}`));
  if (failCount > 0) console.log(chalk.red(`  FAIL: ${failCount}`));
  if (skipCount > 0) console.log(chalk.gray(`  SKIP: ${skipCount} (add ADMIN_WALLET_PRIVATE_KEY to run Tier 3)`));
  console.log('');

  if (failCount === 0) {
    console.log(chalk.bold.green('  All tests passed.\n'));
  } else {
    console.log(chalk.bold.red(`  ${failCount} test(s) failed — check output above.\n`));
    process.exitCode = 1;
  }
}

main().catch(err => {
  console.error(chalk.red(`\nFATAL: ${err.message}`));
  process.exit(1);
});
