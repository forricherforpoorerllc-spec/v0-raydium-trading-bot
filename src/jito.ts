/**
 * jito.ts — Jito bundle utilities for MEV-protected buy transactions.
 *
 * Jito is a Solana validator client with a private mempool. Bundles of up to
 * 5 signed VersionedTransactions are submitted to Jito's block engine REST API
 * and land atomically in the same block — protecting against sandwich attacks
 * and creating a cleaner on-chain maker footprint.
 *
 * No auth key or gRPC SDK required. The REST API is permissionless.
 * The tip transaction (SOL transfer to a Jito tip account) is the access
 * mechanism — no tip → bundle silently dropped.
 *
 * Docs: https://jito-labs.gitbook.io/mev/searcher-resources/json-rpc-api-reference
 * Tip accounts: https://jito-labs.gitbook.io/mev/searcher-resources/tip-accounts
 */

import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import bs58 from 'bs58';
import fetch from 'node-fetch';
import { swapConfig } from './swapConfig';

// ── Tip accounts ─────────────────────────────────────────────────────────────
// Official Jito tip accounts — rotate randomly each bundle so validator stake
// is distributed evenly across the Jito validator set.
const JITO_TIP_ACCOUNTS = [
  '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
  'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
  'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
  'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1uw1nbn3M4B',
  'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
  'ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt',
  'DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL',
  '3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT',
];

function randomTipAccount(): PublicKey {
  return new PublicKey(
    JITO_TIP_ACCOUNTS[Math.floor(Math.random() * JITO_TIP_ACCOUNTS.length)]!
  );
}

// ── Tip transaction ───────────────────────────────────────────────────────────
/**
 * Build and sign the Jito tip transaction.
 * MUST be the LAST transaction in every bundle — Jito will reject bundles
 * that have the tip in any other position.
 * The tip payer is always the admin wallet; cost is JITO_TIP_LAMPORTS per bundle.
 */
async function buildTipTx(
  payer: Keypair,
  tipLamports: number,
  connection: Connection
): Promise<VersionedTransaction> {
  const { blockhash } = await connection.getLatestBlockhash('confirmed');
  const message = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: randomTipAccount(),
        lamports: tipLamports,
      }),
    ],
  }).compileToV0Message();
  const tx = new VersionedTransaction(message);
  tx.sign([payer]);
  return tx;
}

// ── Bundle types ──────────────────────────────────────────────────────────────
export type BundleStatus = 'landed' | 'failed' | 'invalid' | 'timeout';

export interface BundleResult {
  bundleId: string;
  status: BundleStatus;
}

// ── sendJitoBundle ────────────────────────────────────────────────────────────
/**
 * Send a Jito bundle and poll for its final confirmed status.
 *
 * @param transactions  Up to 4 signed swap VersionedTransactions.
 *                      Tip tx is built internally and appended as tx[4].
 * @param connection    Active Solana RPC connection (used for blockhash + tip tx).
 * @param tipPayer      Admin keypair — pays JITO_TIP_LAMPORTS per bundle.
 *
 * Returns: { bundleId, status }
 *   status 'landed'  → all txs confirmed on-chain, atomic
 *   status 'failed'  → bundle included but ≥1 tx failed on-chain
 *   status 'invalid' → bundle rejected (low tip, expired blockhash, bad format)
 *   status 'timeout' → no confirmation within 30 s (may still land later)
 *
 * Throws on network/HTTP/JSON-RPC errors → caller falls back to direct broadcast.
 */
export async function sendJitoBundle(
  transactions: VersionedTransaction[],
  connection: Connection,
  tipPayer: Keypair
): Promise<BundleResult> {
  if (transactions.length === 0) {
    throw new Error('sendJitoBundle: no transactions provided');
  }
  if (transactions.length > 4) {
    throw new Error(
      `sendJitoBundle: max 4 swap txs per bundle (got ${transactions.length}) — tip tx occupies slot 5`
    );
  }

  // Append tip as the final transaction
  const tipTx = await buildTipTx(tipPayer, swapConfig.JITO_TIP_LAMPORTS, connection);
  const bundle = [...transactions, tipTx];

  // Serialize all txs to base58 strings for the JSON-RPC payload
  const serialized = bundle.map(tx => bs58.encode(tx.serialize()));

  const url = `${swapConfig.JITO_BLOCK_ENGINE_URL}/api/v1/bundles`;

  const sendRes = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'sendBundle',
      params: [serialized],
    }),
  });

  if (!sendRes.ok) {
    const body = await sendRes.text().catch(() => '(no body)');
    throw new Error(`Jito block engine HTTP ${sendRes.status}: ${body}`);
  }

  const sendJson = await sendRes.json() as { result?: string; error?: { message?: string } };
  if (sendJson.error) {
    throw new Error(`Jito sendBundle error: ${sendJson.error.message ?? JSON.stringify(sendJson.error)}`);
  }
  if (!sendJson.result) {
    throw new Error('Jito sendBundle returned no bundle ID');
  }

  const bundleId = sendJson.result;
  const status = await pollBundleStatus(bundleId, url);
  return { bundleId, status };
}

// ── Status polling ────────────────────────────────────────────────────────────
/**
 * Poll getBundleStatuses every 500 ms for up to 30 s.
 * Jito bundles typically land (or are rejected) within 5–15 s.
 */
async function pollBundleStatus(bundleId: string, url: string): Promise<BundleStatus> {
  const deadline = Date.now() + 30_000;

  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 500));

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getBundleStatuses',
          params: [[bundleId]],
        }),
      });

      const json = await res.json() as any;
      const entry = json?.result?.value?.[0];
      if (!entry) continue;

      // Check for on-chain errors FIRST — a bundle can be confirmed/finalized
      // but still have failed transactions (slippage exceeded, insufficient funds, etc).
      if (entry.err) return 'failed';

      // confirmation_status: 'processed' | 'confirmed' | 'finalized'
      const conf: string | undefined = entry.confirmation_status;
      if (conf === 'confirmed' || conf === 'finalized') return 'landed';
      if (entry.status === 'Invalid') return 'invalid';
    } catch {
      // transient poll error — keep trying until deadline
    }
  }

  return 'timeout';
}

// ── Utility ───────────────────────────────────────────────────────────────────
/**
 * Split an array into chunks of at most `size` elements.
 * wallets → bundles: chunkArray(wallets, 4) gives groups of max 4 swap txs
 * (the 5th slot in each bundle is reserved for the tip tx).
 */
export function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}
