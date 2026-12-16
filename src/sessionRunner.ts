/**
 * sessionRunner.ts — headless trading runner spawned by the Next.js dashboard.
 *
 * Usage:
 *   ts-node --project src/tsconfig.json src/sessionRunner.ts \
 *     --session-file <filename_session.json> \
 *     --strategy <INCREASE_MAKERS_VOLUME|INCREASE_VOLUME> \
 *     [--lap <startLap>]
 *
 * Signal protocol:
 *   SIGUSR1 — pause trading (sets tradingPaused = true)
 *   SIGUSR2 — resume trading (sets tradingPaused = false)
 *   SIGTERM — stop trading (graceful; if _sellall.flag exists, sells all first)
 *
 * Events to stdout (one JSON per line, prefix BOT_EVENT:):
 *   { kind: 'status', data: { status: 'running'|'paused'|'selling'|'completed'|'error' } }
 *   { kind: 'swap',   data: { type, wallet, amount, tx, token } }
 *   { kind: 'lap',    data: { lap, lapPnlSol, sessionPnlSol, totalSolCollected, ... } }
 *   { kind: 'error',  data: { message } }
 */

import 'dotenv/config';
import * as path from 'path';
import * as fs from 'fs';
import { Connection, Keypair } from '@solana/web3.js';
import bs58 from 'bs58';

import { decrypt } from './sessionEncryption';
import { setTradingEventCallback, setTradingPaused, sellAllTokens, loadTradingConfig } from './startTrading';
import { setAutoTopUpEventCallback } from './autoTopUp';
import { setLapEventCallback, setLapProgressCallback, setWalletBackupCallback, dynamicTrade } from './dynamicTrade';
import WalletWithNumber from './wallet';
import { swapConfig } from './swapConfig';
import { requestShutdown } from './shutdown';
import { reconcileCustodyJournal } from './custodyJournal';
import { reconcileTradeJournal } from './tradeJournal';
import { waitForDurableParentStart } from './parentStartGate';
import { journalSessionIds } from './sessionIdentity';
import { requireResolvedForwardWallets } from './authorizedSpotForward';
import { verifyWritableLiveSpotJournals } from './liveSpotJournalGuard';
import { verifyStartupPreparedRoute } from './sessionStartupRouteReadiness';

// ── Arg parsing ───────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
function getArg(name: string): string | undefined {
  const idx = argv.indexOf(name);
  return idx !== -1 ? argv[idx + 1] : undefined;
}
const sessionFile = getArg('--session-file');
const strategy    = getArg('--strategy') || 'INCREASE_MAKERS_VOLUME';
const startLap    = parseInt(getArg('--lap') || '0', 10);

if (!sessionFile) {
  process.stderr.write('sessionRunner: --session-file is required\n');
  process.exit(1);
}

// Validate before joining or reading disk. Session IDs and paths must never
// resolve outside the authorized session directory.
const sessionJournalIds = journalSessionIds(sessionFile);
const sessionId = sessionJournalIds[0];

// ── Session file load ─────────────────────────────────────────────────────────
const sessionDir  = process.env.SESSION_DIR || path.join(process.cwd(), 'sessions');
const sessionPath = path.join(sessionDir, sessionFile);

if (!fs.existsSync(sessionPath)) {
  process.stderr.write(`sessionRunner: session file not found: ${sessionPath}\n`);
  process.exit(1);
}

let sessionData: any;
try {
  sessionData = JSON.parse(fs.readFileSync(sessionPath, 'utf-8'));
} catch (e: any) {
  process.stderr.write(`sessionRunner: corrupt session file: ${e.message}\n`);
  process.exit(1);
}

if (!sessionData?.admin?.privateKey) {
  process.stderr.write('sessionRunner: session file missing admin.privateKey\n');
  process.exit(1);
}
if (sessionData.rotation?.stage && sessionData.rotation.stage !== 'complete') {
  process.stderr.write('sessionRunner: ROTATION_INCOMPLETE; wallet funding/token receipts require manual reconciliation before restart\n');
  process.exit(1);
}

// ── Decrypt keys (handles both plaintext and AES-256-GCM encrypted) ───────────
const adminPrivKey = decrypt(sessionData.admin.privateKey);

// Pick the latest-generation wallets (same logic as CLI restart)
const allWallets: any[] = sessionData.wallets || [];
const latestTs = allWallets.reduce((max: number, w: any) => {
  const ts = w.generationTimestamp ? new Date(w.generationTimestamp).getTime() : 0;
  return ts > max ? ts : max;
}, 0);
const latestWallets = latestTs > 0
  ? allWallets.filter((w: any) => !w.generationTimestamp || new Date(w.generationTimestamp).getTime() >= latestTs - 2000)
  : allWallets;

// ── Inject into process.env for swapConfig consumption ───────────────────────
process.env.ADMIN_WALLET_PRIVATE_KEY = adminPrivKey;
process.env.TOKEN_ADDRESS = sessionData.tokenAddress;
// A newly created private pool will not be in Jupiter/DexScreener indexes.
// Pass the SAVED session pool hint; the direct signer independently verifies
// on-chain program owner, mint and SOL quote before using it.
if(sessionData.poolKeys?.poolId&&
   ['PumpSwap','LaunchLab','CPMM','AMM'].includes(sessionData.poolKeys.poolType)){
  process.env.BOT_SESSION_POOL_ID=String(sessionData.poolKeys.poolId);
  process.env.BOT_SESSION_POOL_TYPE=String(sessionData.poolKeys.poolType);
}else{
  delete process.env.BOT_SESSION_POOL_ID;
  delete process.env.BOT_SESSION_POOL_TYPE;
}
latestWallets.forEach((w: any, i: number) => {
  process.env[`WALLET_PRIVATE_KEY_${i + 1}`] = decrypt(w.privateKey);
});
// Clear any stale extra keys from a previous run
let clearIdx = latestWallets.length + 1;
while (process.env[`WALLET_PRIVATE_KEY_${clearIdx}`]) {
  delete process.env[`WALLET_PRIVATE_KEY_${clearIdx}`];
  clearIdx++;
}

/**
 * Sell All must use the FINAL persisted wallet generation, not the env snapshot
 * captured before trading/rotation. Include archived and retained wallets:
 * a session with several funded laps can hold balances in any of them.
 * Every wallet key is verified against its saved public address before use.
 */
function loadSellAllWalletInventory():void {
  const latest=JSON.parse(fs.readFileSync(sessionPath,'utf8'));
  if(latest?.rotation?.stage && latest.rotation.stage!=='complete')
    throw Error('SELL_ALL_ROTATION_UNRESOLVED: recover saved wallet custody first')
  const records=[
    ...(Array.isArray(latest.wallets)?latest.wallets:[]),
    ...(Array.isArray(latest.archivedWallets)?latest.archivedWallets:[]),
    ...(Array.isArray(latest.holderWallets)?latest.holderWallets:[]),
  ];
  const unique=new Map<string,string>();
  const adminId=Keypair.fromSecretKey(bs58.decode(adminPrivKey)).publicKey.toBase58();
  for(const item of records){
    if(!item?.address||!item?.privateKey)
      throw Error('SELL_ALL_WALLET_INVENTORY_CORRUPT: missing address or recovery key')
    const secret=decrypt(item.privateKey);
    const verified=Keypair.fromSecretKey(bs58.decode(secret)).publicKey.toBase58();
    if(verified!==item.address)
      throw Error('SELL_ALL_WALLET_KEY_MISMATCH: '+item.address)
    if(verified!==adminId)unique.set(verified,secret);
  }
  // Reset old startup keys before filling in each original wallet.
  for(let i=1;process.env[`WALLET_PRIVATE_KEY_${i}`];i++)
    delete process.env[`WALLET_PRIVATE_KEY_${i}`];
  [...unique.values()].forEach((secret,i)=>{
    process.env[`WALLET_PRIVATE_KEY_${i+1}`]=secret;
  });
  if(unique.size===0)throw Error('SELL_ALL_WALLET_INVENTORY_EMPTY')
  process.env.ADMIN_WALLET_PRIVATE_KEY=adminPrivKey;
  process.env.TOKEN_ADDRESS=latest.tokenAddress;
}

// ── Event emission ────────────────────────────────────────────────────────────
function emitEvent(kind: string, data: object): void {
  const line = `BOT_EVENT:${JSON.stringify({ kind, data, ts: Date.now() })}\n`;
  process.stdout.write(line);
  // Debug: confirm event was emitted (stderr goes to parent's stderr handler)
  if (kind === 'swap') {
    process.stderr.write(`[sessionRunner] emitted swap event: ${JSON.stringify(data).slice(0, 120)}\n`);
  }
}

// Wire event callbacks
setLapProgressCallback((data) => emitEvent('progress', data));
setAutoTopUpEventCallback((data) => emitEvent('funding', data));
setTradingEventCallback((type,data)=>{
  emitEvent('swap',{type,...data})
  // The sell amount is a TOKEN quantity, never a SOL volume. Only count the
  // finalized SOL-side receipt emitted by the unified trading router.
  try{
    const sol=type==='buy'?Number(data.amount):
      data.solAmount!==undefined?Number(data.solAmount):NaN
    if(Number.isFinite(sol)&&sol>=0){
      const {recordVolumeEvent}=require('../lib/analytics')
      recordVolumeEvent({
        sessionId,swapType:type,amountSol:sol,signature:data.tx,
      })
    }
  }catch(error){
    process.stderr.write('[sessionRunner] analytics event failed: '+
      (error instanceof Error?error.message:'unknown')+'\\n')
  }
});
setLapEventCallback((data)=>{
  try{
    const {recordLapEvent}=require('../lib/analytics')
    recordLapEvent(sessionId,data.lap)
  }catch(error){
    process.stderr.write('[sessionRunner] durable lap analytics failed: '+
      (error instanceof Error?error.message:'unknown')+'\\n')
  }
  emitEvent('lap',data)
});

// ── Sell-all flag file path ───────────────────────────────────────────────────
process.env.BOT_SESSION_ID = sessionId;
const sellAllFlag = path.join(sessionDir, `${sessionId}_sellall.flag`);

// Back up each new batch of lap wallets so funds can always be manually recovered
setWalletBackupCallback((wallets, lap) => {
  try {
    const { backupWalletsVerified } = require('../lib/wallet-recovery');
    if (!sessionData.userId) throw new Error('Missing session userId; cannot write a verified recovery backup');
    backupWalletsVerified(wallets.map((w: WalletWithNumber) => ({
      sessionId,
      userId: sessionData.userId || 'unknown',
      lap,
      role: 'trading',
      publicKey: w.publicKey,
      privateKey: w.privateKey,
      tokenAddress: sessionData.tokenAddress,
      createdAt: new Date().toISOString(),
    })));
  } catch (error: any) {
    throw new Error('Wallet backup failed; refusing to proceed to another funded round: ' + (error?.message || String(error)));
  }
});

// ── Trading flag (shared with dynamicTrade inner loops) ───────────────────────
const globalTradingFlag = { value: true };

// ── Signal handlers ───────────────────────────────────────────────────────────
let shutdownInProgress = false;

process.on('SIGUSR1', () => {
  setTradingPaused(true);
  emitEvent('status', { status: 'paused' });
});

process.on('SIGUSR2', () => {
  setTradingPaused(false);
  emitEvent('status', { status: 'running' });
});

const handleStopSignal = () => {
  if (shutdownInProgress) return;
  shutdownInProgress = true;

  // Request stop; do not exit. dynamicTrade must drain all pending wallet
  // operations, collect confirmed balances, and report recovery failures.
  requestShutdown();
  globalTradingFlag.value = false;
  setTradingPaused(false);
  emitEvent('status', { status: 'stopping' });
};
process.on('SIGTERM', handleStopSignal);
process.on('SIGINT', handleStopSignal);

// ── Main ──────────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  // A dashboard worker must not create an RPC connection or begin any transfer
  // until its parent has fsync'd the PID sentinel on persistent storage. If
  // the parent is killed or its disk write fails, stdin closes and we exit.
  await waitForDurableParentStart(process.stdin,process.env.BOT_START_GATE==='1');
  // This check must precede the parent's authoritative "running" event
  // AND precede the original Jito bundled buy phase. Otherwise the dashboard
  // could display ready before the fee/trade journals are writable.
  if (!swapConfig.DRY_RUN) {
    verifyWritableLiveSpotJournals(swapConfig.SESSION_DIR);
  }
  const connection = new Connection(swapConfig.RPC_URL!, 'confirmed');

  // A crash may have occurred after a custody transfer was submitted. Before
  // any resumed trades, reconcile EVERY journaled signature. A missing RPC
  // status must not be mistaken for a failed, safely retryable transaction.
  for (const journalId of sessionJournalIds) {
    const journal = await reconcileCustodyJournal(connection, journalId);
    if (journal.unresolved > 0 || journal.failed > 0) {
      throw new Error('Custody journal ' + journalId + ' requires reconciliation before restart: ' +
        journal.unresolved + ' unknown, ' + journal.failed + ' failed.');
    }
    const trades = await reconcileTradeJournal(connection, journalId);
    if (trades.unresolved > 0 || trades.failed > 0) {
      throw new Error('Unresolved/failed signed trades or Jito receipts for ' +
        journalId + ': ' + trades.unresolved + ' unknown, ' + trades.failed +
        ' failed. Manual settlement and balance review required.');
    }
  }

  // An independent Jupiter spot lock is stronger than a generic signature
  // status. A finalized signature alone cannot prove correct token deltas,
  // so unresolved forwarded wallet policy must block the worker on restart.
  const affectedWalletAddresses=[
    Keypair.fromSecretKey(bs58.decode(adminPrivKey)).publicKey.toBase58(),
    ...[sessionData.wallets,sessionData.archivedWallets,sessionData.holderWallets]
      .flatMap((items:any)=>Array.isArray(items)?items:[])
      .map((item:any)=>item?.address || item?.publicKey)
      .filter((value:any):value is string=>typeof value==='string'&&value.length>0),
  ];
  requireResolvedForwardWallets(affectedWalletAddresses,sessionDir);

  // Startup is not ready until wallet keys have also been validated.
  const adminWallet = WalletWithNumber.fromPrivateKey(adminPrivKey, 0);
  const tradingWallets: WalletWithNumber[] = latestWallets.map((w: any) =>
    WalletWithNumber.fromPrivateKey(decrypt(w.privateKey), w.number ?? 1)
  );

  if (tradingWallets.length === 0) {
    emitEvent('error', { message: 'No trading wallets found in session file' });
    process.exit(1);
  }

  // A no-taker Jupiter quote cannot prove that the approved engine can
  // prepare a real route for a funded wallet. Before the parent acknowledges
  // readiness, validate an independent, fresh unsigned candidate using the
  // SAME standard/Jito delivery selector used by the actual engine.
  // This prepares/simulates only; it never signs, submits or charges fees.
  let routeReadiness: Awaited<ReturnType<typeof verifyStartupPreparedRoute>> | null = null;
  if (!swapConfig.DRY_RUN) {
    routeReadiness = await verifyStartupPreparedRoute({
      connection,
      owner: tradingWallets[0].keypair.publicKey,
      tokenMint: sessionData.tokenAddress,
      sessionId,
      delivery: swapConfig.JITO_ENABLED ? 'jito' : 'standard',
      adminTipPayer: swapConfig.JITO_ENABLED ? adminWallet.keypair.publicKey : undefined,
    });
  }
  if (shutdownInProgress) {
    throw Error('SESSION_START_INTERRUPTED_BEFORE_ROUTE_READY_NO_SEND');
  }
  // Child readiness acknowledges journal reconciliation, custody-key checks,
  // and a fresh approved route candidate (synthetic only in DRY_RUN).
  // Actual swaps always re-quote; this does not guarantee future liquidity.
  emitEvent('status', {
    status: 'running',
    routePrepared: routeReadiness !== null,
    routeVenue: routeReadiness?.venue ?? null,
    routeCheckedAt: routeReadiness?.inspectedAt ?? null,
    simulated: swapConfig.DRY_RUN,
  });
  try {
    await dynamicTrade(
      adminWallet,
      tradingWallets,
      sessionData.tokenAddress,
      strategy,
      connection,
      sessionData.timestamp,
      sessionData.tokenName || sessionData.tokenAddress.slice(0, 8),
      globalTradingFlag,
      startLap,
      sessionFile,  // pass the actual filename so dynamicTrade never has to reconstruct it
    );
    // SIGTERM may have requested a Sell All. Never race liquidation with
    // the trading tasks or wallet collection. The main path reaches here
    // only after dynamicTrade has finished the custody handoff.
    if (fs.existsSync(sellAllFlag)) {
      emitEvent('status', { status: 'selling' });
      loadSellAllWalletInventory();
      loadTradingConfig();
      await sellAllTokens();
      fs.unlinkSync(sellAllFlag);
    }
    emitEvent('status', { status: 'completed' });
    process.exit(0);
  } catch (err: any) {
    // A finalized swap can precede an unresolved separate 50bps fee
    // transfer. Preserve its on-chain identity in the EXISTING dashboard
    // event channel, rather than reporting only an opaque worker error.
    const feeUnresolved=err?.feeSettlementStatus==='unresolved';
    const originalSwap=feeUnresolved?err?.swapReceipt:undefined;
    const swapSignature=typeof originalSwap?.signature==='string'?
      originalSwap.signature:undefined;
    const swapSlot=Number.isSafeInteger(originalSwap?.slot)?
      originalSwap.slot:undefined;
    emitEvent('error',feeUnresolved?{
      message:'Trade finalized but the 0.5% transaction fee is unresolved. '+
        'Reconcile the original signatures before further activity.'+
        (swapSignature?' Swap: '+swapSignature:''),
      feeSettlementStatus:'unresolved',
      ...(swapSignature?{swapSignature}:{}),
      ...(swapSlot?{swapSlot}:{}),
      ...(Array.isArray(err?.jitoGroupSwapSignatures) &&
         err.jitoGroupSwapSignatures.length<=4 &&
         err.jitoGroupSwapSignatures.every((s:unknown)=>typeof s==='string'&&s.length<=100)
         ?{jitoGroupSwapSignatures:err.jitoGroupSwapSignatures}:{}),
    }:{message:err instanceof Error?err.message:String(err)});
    emitEvent('status', { status: 'error' });
    process.exit(1);
  }
}

main().catch((error: unknown) => {
  // Startup reconciliation is outside the dynamicTrade catch. Still emit an
  // explicit error state and exit nonzero; never leave the session "running".
  const message = error instanceof Error ? error.message : String(error);
  emitEvent('error', { message });
  emitEvent('status', { status: 'error' });
  process.exitCode = 1;
});
