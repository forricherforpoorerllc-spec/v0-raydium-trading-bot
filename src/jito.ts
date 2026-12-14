/**
 * Jito bundle transport, deliberately separate from trade construction.
 *
 * A bundle ID acknowledges receipt, not settlement. Never broadcast its signed
 * component transactions over ordinary RPC after an ambiguous Jito response.
 * Jito bundles are atomic in a normal leader slot, but skipped/uncled blocks
 * can leak individual transactions into normal Solana processing. Therefore a
 * bundle is "landed" here only after checking every on-chain signature.
 *
 * API: https://docs.jito.wtf/lowlatencytxnsend/
 */
import {
  Connection, Keypair, PublicKey, SystemProgram, TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import bs58 from 'bs58';
import fetch from 'node-fetch';
import { swapConfig } from './swapConfig';
import { createHash } from 'crypto';
import { prepareTradeJournal, markTradeJournal } from './tradeJournal';
import {prepareVerifiedLaunchJitoEnvelope} from './launch/verifiedJitoLaunchEnvelope';
import {verifySignedPumpCreatorBundle,VerifiedPumpCreatorBundleContext} from './launch/verifiedPumpCreatorBundle';

const MIN_TIP_LAMPORTS = 1_000;
const MAX_TIP_LAMPORTS = 5_000_000;
const MAX_SWAP_TRANSACTIONS = 4;
const RAYDIUM_AMM_V4_PROGRAM = new PublicKey('675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8');
const JITO_RATE_LIMIT_MS = 1_100; // default is one HTTP request per second per IP/region
const STATUS_POLL_MS = 2_000;
const STATUS_TIMEOUT_MS = 45_000;

export type BundleStatus = 'landed' | 'failed' | 'invalid' | 'timeout';
export interface BundleResult {
  bundleId: string;
  status: BundleStatus;
  /** Actual transaction signatures in the same order as the caller's swap txs. */
  signatures?: string[];
}

/** Strict extra preflight for a single new AMM v4 pool with 1-3 initial buyers.
 * Optional so existing spot-trade transport and its blockhash behavior stay unchanged.
 */
export interface VerifiedAmmV4JitoLaunchContext {
  venue:'raydium-amm-v4';
  poolId:PublicKey;
  platformFee:{recipient:PublicKey;lamports:number};
}

// This exception is ONLY raised before a launch transaction has been
// journaled or sent to Jito. The caller may safely release its reservation.
export class JitoLaunchPreSubmissionError extends Error {
  constructor(reason?:string) {
    // Preserve recognized structural preflight codes for existing tests and
    // internal diagnostics, never expose raw RPC URLs or provider responses.
    super(reason && /^JITO_LAUNCH_[A-Z0-9_]+$/.test(reason)
      ? reason : 'JITO_AMMV4_PRE_SUBMISSION_NO_BROADCAST');
    this.name='JitoLaunchPreSubmissionError';
  }
}

interface JsonRpcReply {
  result?: any;
  error?: {code?: number; message?: string};
}

let apiQueue: Promise<void> = Promise.resolve();
let nextCallAt = 0;
let tipCache: {addresses: PublicKey[]; expiresAt: number} | null = null;

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve,ms));

/** Serialize calls globally inside the process to respect Jito's default rate limit. */
async function postJito(url: string, method: string, params: unknown[]): Promise<any> {
  const previous = apiQueue;
  let release: () => void = () => {};
  apiQueue = new Promise<void>(resolve => { release = resolve; });
  await previous;
  try {
    const delay = Math.max(0, nextCallAt-Date.now());
    if (delay > 0) await wait(delay);
    nextCallAt = Date.now() + JITO_RATE_LIMIT_MS;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9_000);
    let res: Awaited<ReturnType<typeof fetch>>;
    try {
      // Jito documents dedicated paths for read-only methods.
      const endpoint = method === 'sendBundle' ? url : url.replace(/\/bundles$/, '/' + method);
      res = await fetch(endpoint, {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        signal:controller.signal as any,
        body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!res.ok) {
      const errorBody = await res.text().catch(() => '');
      throw Error('JITO_HTTP_' + res.status + ': ' + errorBody.slice(0,220));
    }
    const data = await res.json() as JsonRpcReply;
    if (data.error) throw Error('JITO_RPC_' + (data.error.code ?? 'UNKNOWN') + ': ' + (data.error.message ?? 'unknown'));
    if (data.result === undefined) throw Error('JITO_MISSING_RESULT_' + method);
    return data.result;
  } finally {
    release();
  }
}

/**
 * Load the current on-chain tip-account allowlist from Jito's own read-only API.
 * Never guess a tip destination, or use hardcoded addresses after they change.
 */
async function currentTipAccount(url: string): Promise<PublicKey> {
  if (!tipCache || Date.now() >= tipCache.expiresAt) {
    const result = await postJito(url,'getTipAccounts',[]);
    if (!Array.isArray(result) || result.length !== 8 || new Set(result).size !== 8) {
      throw Error('JITO_TIP_ACCOUNT_RESPONSE_INVALID');
    }
    const addresses = result.map(address => new PublicKey(address));
    tipCache = {addresses,expiresAt:Date.now()+10*60_000};
  }
  const addresses = tipCache.addresses;
  return addresses[Math.floor(Math.random()*addresses.length)]!;
}

function requireSignedSwaps(txs: VersionedTransaction[], allowOneCreatorRepeat=false): string[] {
  if (txs.length === 0 || txs.length > MAX_SWAP_TRANSACTIONS) {
    throw Error('JITO_INVALID_BUNDLE_SIZE: only 1-4 signed trades plus one tip are supported');
  }
  const signatures: string[] = [];
  const walletOwners = new Set<string>();
  for (const [index,tx] of txs.entries()) {
    const keys = tx.message.staticAccountKeys;
    const requiredSignatures = tx.message.header.numRequiredSignatures;
    if (requiredSignatures < 1 || !keys[0] ||
        requiredSignatures !== tx.signatures.length ||
        requiredSignatures > keys.length) {
      throw Error('JITO_UNEXPECTED_SIGNING_ENVELOPE');
    }
    const payer = keys[0].toBase58();
    if(walletOwners.has(payer)&&!(allowOneCreatorRepeat&&txs.length===2&&index===1))
      throw Error('JITO_DUPLICATE_TRADING_WALLET');
    walletOwners.add(payer);
    if (tx.signatures.some(sig => sig.every(byte => byte === 0))) {
      throw Error('JITO_SWAP_MISSING_SIGNATURE');
    }
    signatures.push(bs58.encode(Buffer.from(tx.signatures[0])));
  }
  if (new Set(signatures).size !== signatures.length) throw Error('JITO_DUPLICATE_TRANSACTION_SIGNATURE');
  return signatures;
}

function validateTip(tipLamports: number): void {
  if (!Number.isSafeInteger(tipLamports) ||
      tipLamports < MIN_TIP_LAMPORTS ||
      tipLamports > MAX_TIP_LAMPORTS) {
    throw Error('JITO_TIP_OUT_OF_SAFE_RANGE');
  }
}

async function buildTipTransaction(
  tipAccount: PublicKey, payer: Keypair, connection: Connection, tipLamports: number,
  existingBlockhash?: string,
): Promise<VersionedTransaction> {
  const balance = await connection.getBalance(payer.publicKey,'confirmed');
  if (balance < tipLamports + 5_000) throw Error('JITO_TIP_PAYER_INSUFFICIENT_SOL');
  const blockhash = existingBlockhash || (await connection.getLatestBlockhash('confirmed')).blockhash;
  const message = new TransactionMessage({
    payerKey:payer.publicKey,
    recentBlockhash:blockhash,
    instructions:[
      SystemProgram.transfer({fromPubkey:payer.publicKey,toPubkey:tipAccount,lamports:tipLamports}),
    ],
  }).compileToV0Message();
  const tx = new VersionedTransaction(message);
  tx.sign([payer]);
  return tx;
}

/** Jito returns {Ok:null} on success, not always a literal null err. */
export function jitoStatusError(err: unknown): boolean {
  if (err === null || err === undefined) return false;
  if (err && typeof err === 'object' && Object.keys(err).length === 1 &&
      Object.prototype.hasOwnProperty.call(err,'Ok') && (err as any).Ok === null) return false;
  return true;
}

/** Finalized signatures take precedence over bundle response statuses. */
async function verifyAllSignatures(
  connection: Connection, signatures: string[],
): Promise<'confirmed'|'pending'|'failed'|'partial'> {
  const answer = await connection.getSignatureStatuses(signatures,{searchTransactionHistory:true});
  if (!answer?.value || answer.value.length !== signatures.length) return 'pending';
  const statuses = answer.value;
  if (statuses.some(x => x?.confirmationStatus === 'finalized' && x.err)) return 'failed';
  const finalized = statuses.filter(x => x?.confirmationStatus === 'finalized' && !x.err).length;
  const observed = statuses.filter(x => x && (
    x.confirmationStatus === 'confirmed' || x.confirmationStatus === 'finalized'
  )).length;
  if (finalized === signatures.length) {
    // All signed swaps AND the tip must finalize in exactly the same slot.
    const slots = statuses.map(s => s?.slot);
    if (slots.some(s => !Number.isSafeInteger(s)) || new Set(slots).size !== 1) return 'partial';
    return 'confirmed';
  }
  // A complete confirmed-but-not-finalized set is still pending, not landed.
  // An observed missing member can indicate a partial/uncled bundle.
  if (observed > 0 && observed < signatures.length) return 'partial';
  return 'pending';
}

async function pollBundleStatus(
  bundleId: string, url: string, connection: Connection,
  signatures: string[],
): Promise<BundleStatus> {
  const deadline = Date.now() + STATUS_TIMEOUT_MS;
  let inflight: string | null = null;
  while (Date.now() < deadline) {
    let confirmed: 'confirmed'|'pending'|'failed'|'partial' = 'pending';
    try { confirmed = await verifyAllSignatures(connection,signatures); }
    catch { /* RPC unavailable: do not assume failure */ }
    if (confirmed === 'confirmed') return 'landed';
    if (confirmed === 'failed' || confirmed === 'partial') {
      // A failed/partial set of on-chain receipts cannot be assumed atomic.
      // Halt so that funds can be reconciled before any more trades occur.
      throw Error('JITO_ONCHAIN_INCONSISTENT_BUNDLE_RECEIPTS: ' + bundleId);
    }

    try {
      const result = await postJito(url,'getInflightBundleStatuses',[[bundleId]]);
      const entry = result?.value?.[0];
      if (entry?.status) inflight = String(entry.status);
    } catch {
      // Keep polling on transient Jito errors. Never switch to RPC broadcast.
    }
    if (inflight === 'Landed') {
      try {
        const result = await postJito(url,'getBundleStatuses',[[bundleId]]);
        const entry = result?.value?.[0];
        if (entry) {
          if (jitoStatusError(entry.err)) {
            throw Error('JITO_BUNDLE_REPORTED_ERROR: ' + JSON.stringify(entry.err));
          }
          if (entry.transactions && (
              !Array.isArray(entry.transactions) ||
              entry.transactions.length !== signatures.length ||
              entry.transactions.some((signature: string,i: number)=>signature!==signatures[i])
          )) throw Error('JITO_MISMATCHED_CONFIRMED_SIGNATURES');
          // Receipt verification, not this report, decides whether it landed.
        }
      } catch (e) {
        if (String(e).includes('JITO_BUNDLE_REPORTED_ERROR') ||
            String(e).includes('JITO_MISMATCHED_CONFIRMED_SIGNATURES')) throw e;
      }
    }
    // Failed and Invalid may still be ambiguous in skipped/uncled blocks.
    // Continue checking signatures to avoid false failure or unsafe fallback.
    if (inflight === 'Failed' || inflight === 'Invalid') {
      try {
        const followUp = await verifyAllSignatures(connection,signatures);
        if (followUp === 'confirmed') return 'landed';
        if (followUp === 'failed' || followUp === 'partial') throw Error('JITO_INCONSISTENT_CHAIN_STATE');
      } catch (e) {
        if (String(e).includes('JITO_INCONSISTENT_CHAIN_STATE')) throw e;
      }
      // Status is known, but this is not permission to resend components.
      return inflight === 'Failed' ? 'failed' : 'invalid';
    }
    await wait(STATUS_POLL_MS);
  }
  return 'timeout';
}

/**
 * Submit only signed transactions. It is never safe to silently rebroadcast
 * individual components after an ambiguous bundle submission.
 */
export async function sendJitoBundle(
  transactions: VersionedTransaction[],
  connection: Connection,
  tipPayer: Keypair,
  tipLamportsOverride?: number,
  journalSessionId?: string,
  verifiedAmmV4Launch?: VerifiedAmmV4JitoLaunchContext | VerifiedPumpCreatorBundleContext,
): Promise<BundleResult> {
  // This transport serves dashboard, CLI, launch, and standard Jito routes.
  // Server-wide DRY_RUN is authoritative regardless of caller configuration.
  // Do not probe tip accounts, sign a tip, or contact the block engine.
  if(process.env.DRY_RUN==='true')
    throw Error('JITO_DRY_RUN_BROADCAST_FORBIDDEN');
  const ammV4Launch=verifiedAmmV4Launch?.venue==='raydium-amm-v4'
    ?verifiedAmmV4Launch:undefined;
  const pumpCreatorLaunch=verifiedAmmV4Launch?.venue==='pumpfun-creator-buy'
    ?verifiedAmmV4Launch:undefined;
  const tradeSignatures=requireSignedSwaps(transactions,!!pumpCreatorLaunch);
  if(pumpCreatorLaunch)
    verifySignedPumpCreatorBundle(transactions,tipPayer.publicKey,pumpCreatorLaunch);
  if(ammV4Launch){
    if(ammV4Launch.venue!=='raydium-amm-v4'||
       transactions.length<2||transactions.length>4 ||
       !transactions[0].message.staticAccountKeys[0]?.equals(tipPayer.publicKey))
      throw Error('JITO_LAUNCH_INVALID_CREATOR_OR_BUYER_COUNT');
    if(!ammV4Launch.platformFee ||
       !Number.isSafeInteger(ammV4Launch.platformFee.lamports) ||
       ammV4Launch.platformFee.lamports<=0)
      throw Error('JITO_LAUNCH_INVALID_PLATFORM_FEE_EXPECTATION');
  }
  const tipLamports = Number(tipLamportsOverride ?? swapConfig.JITO_TIP_LAMPORTS);
  validateTip(tipLamports);
  const url = swapConfig.JITO_BLOCK_ENGINE_URL.replace(/\/$/,'') + '/api/v1/bundles';
  let tipTx:VersionedTransaction;
  try {
    let tipAccount:PublicKey|undefined;
    // AMM v4 alone retries transient, READ-ONLY tip discovery. No transaction
    // is signed/journaled/submitted during these safe preparation retries.
    for(let attempt=0;attempt<(verifiedAmmV4Launch?3:1);attempt++){
      try {tipAccount=await currentTipAccount(url);break}
      catch(error){
        if(!verifiedAmmV4Launch||attempt===2)throw error;
        await wait(350*(attempt+1));
      }
    }
    if(!tipAccount)throw Error('JITO_LAUNCH_TIP_ACCOUNT_UNAVAILABLE');
    // The AMM v4 create/buys and tip share one original blockhash.
    // Ordinary spot sends retain their original behavior.
    // Retry only pre-journal RPC reads and signing. Insufficient funds are
    // deterministic and are never masked by repeated attempts.
    for(let attempt=0;attempt<(verifiedAmmV4Launch?3:1);attempt++){
      try{
        tipTx=await buildTipTransaction(tipAccount,tipPayer,connection,tipLamports,
          verifiedAmmV4Launch?transactions[0].message.recentBlockhash:undefined);
        break
      }catch(error){
        if(!verifiedAmmV4Launch||attempt===2||
           (error instanceof Error&&error.message==='JITO_TIP_PAYER_INSUFFICIENT_SOL'))
          throw error
        await wait(350*(attempt+1))
      }
    }
    if(ammV4Launch){
      const envelope = prepareVerifiedLaunchJitoEnvelope({
        create:transactions[0],buys:transactions.slice(1),
        targetProgramId:RAYDIUM_AMM_V4_PROGRAM,
        targetPoolId:ammV4Launch.poolId,
        launchFee:ammV4Launch.platformFee,
        tipPayer,tipRecipient:tipAccount,tipLamports,
      });
      const actualTip=Buffer.from(tipTx.serialize());
      const validatedTip=Buffer.from(envelope.transactions[envelope.transactions.length-1].serialize());
      if(!actualTip.equals(validatedTip))
        throw Error('JITO_LAUNCH_VERIFIED_TIP_DIFFERS_FROM_SIGNED_TRANSPORT');
      if(envelope.totalSlots!==transactions.length+1)
        throw Error('JITO_LAUNCH_VERIFIED_ENVELOPE_SIZE_MISMATCH');
    }
  }catch(error){
    // None of the original pool/buyer packets can have been broadcast yet.
    // Do not apply this classification to existing spot trading.
    if(verifiedAmmV4Launch)
      throw new JitoLaunchPreSubmissionError(error instanceof Error?error.message:undefined);
    throw error;
  }
  const signatures = [...tradeSignatures,bs58.encode(Buffer.from(tipTx.signatures[0]))];
  const bundle = [...transactions,tipTx];
  // base64 is Jito's recommended representation; base58 is deprecated.
  const encoded = bundle.map(tx => Buffer.from(tx.serialize()).toString('base64'));

  // Record every exact signed byte payload, including the tip, on persistent
  // storage BEFORE contacting Jito. Crash/restart reconciliation operates on
  // these signatures rather than guessing from wallet balance changes.
  const journalSession = journalSessionId || process.env.BOT_SESSION_ID || 'standalone';
  const bundleKey = createHash('sha256').update(signatures.join('|')).digest('hex').slice(0,32);
  for(let i=0;i<bundle.length;i++) {
    prepareTradeJournal(bundle[i],signatures[i],'jito-bundle',journalSession,bundleKey,bundle.length);
  }

  let bundleId: string;
  try {
    const result = await postJito(url,'sendBundle',[encoded,{encoding:'base64'}]);
    if (typeof result !== 'string' || !result) throw Error('JITO_MISSING_BUNDLE_ID');
    bundleId = result;
  } catch (e: any) {
    // HTTP timeout is NEVER a proof that a signed bundle was not submitted.
    // The journal remains unresolved across process or server restarts.
    for(const signature of signatures) {
      markTradeJournal(signature,'unknown',journalSession,'Jito submission acknowledgement ambiguous');
    }
    throw Error('JITO_SUBMISSION_OUTCOME_UNKNOWN: '+(e?.message ?? String(e))+
      ' | signatures=' + signatures.join(','));
  }
  for(const signature of signatures) {
    markTradeJournal(signature,'submitted',journalSession,'Jito bundle received: '+bundleId);
  }
  let status: BundleStatus;
  try {
    status = await pollBundleStatus(bundleId,url,connection,signatures);
  } catch (e) {
    for(const signature of signatures) {
      markTradeJournal(signature,'unknown',journalSession,'Bundle status inconsistent; manual reconciliation required');
    }
    throw e;
  }
  if(status === 'landed') {
    // Verify and persist the SAME slot for each constituent swap and tip.
    // Never mark a bundle settled on a Jito bundle ID alone.
    const response = await connection.getSignatureStatuses(signatures,{searchTransactionHistory:true});
    const receipts=response?.value;
    const slots=receipts?.map(r=>r?.slot) || [];
    if(!receipts || receipts.length!==signatures.length ||
       receipts.some(r=>!r || r.err || r.confirmationStatus!=='finalized') ||
       slots.some(slot=>!Number.isSafeInteger(slot)) || new Set(slots).size!==1) {
      for(const signature of signatures) {
        markTradeJournal(signature,'unknown',journalSession,'Cannot verify atomic same-slot signatures after acknowledgement');
      }
      throw Error('JITO_LANDED_RECEIPT_UNVERIFIED: '+bundleId);
    }
    for(const signature of signatures) {
      markTradeJournal(signature,'confirmed',journalSession,'All bundle signatures finalized in same slot',slots[0]!);
    }
  } else {
    for(const signature of signatures) {
      markTradeJournal(signature,'unknown',journalSession,'Bundle status '+status+'; outcome not proven on chain');
    }
  }
  return {bundleId,status,signatures:tradeSignatures};
}

export function chunkArray<T>(items: T[],size: number): T[][] {
  if (!Number.isSafeInteger(size) || size <= 0) throw Error('JITO_INVALID_CHUNK_SIZE');
  const out: T[][] = [];
  for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));
  return out;
}
