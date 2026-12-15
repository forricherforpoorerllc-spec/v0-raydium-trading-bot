import { Connection, PublicKey, Keypair, VersionedTransaction } from '@solana/web3.js';
import {
  Raydium,
  TxVersion,
  CurveCalculator,
  FeeOn,
  PoolUtils,
  ApiV3PoolInfoStandardItem,
  ApiV3PoolInfoConcentratedItem,
  ApiV3PoolInfoStandardItemCpmm,
} from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import Decimal from 'decimal.js';
import bs58 from 'bs58';
import fetch from 'node-fetch';
import { swapConfig } from './swapConfig';
import { verifySolQuotedPumpMarket, PumpMarketVenue } from './pumpMarketValidation';
import { assertPumpPortalTradeIntent } from './pumpPortalSafety';
import { buildDirectPumpCurveTransaction } from './pumpCurveDirect';
import { prepareTradeJournal, markTradeJournal, recordDirectPreflightRejection } from './tradeJournal';
import { FinalizedAmmV4SlippageError } from './finalizedAmmV4Slippage';
import { FinalizedCpmmSlippageError } from './finalizedCpmmSlippage';
import {buildVerifiedLaunchLabTrade} from './launch/verifiedLaunchLabDirectSwap';
import { finalizedPumpSwapSlippageReceipt } from './finalizedPumpSwapSlippage';

export function pumpPortalPoolForVenue(venue: PumpMarketVenue): 'pump' | 'pump-amm' {
  if (venue === 'bonding-curve') return 'pump';
  if (venue === 'pump-amm') return 'pump-amm';
  throw new Error('Unsupported Pump market venue; refusing to ask external builder to route');
}

// ── RPC connection with automatic failover ───────────────────────────────────
// Builds a Connection, testing each endpoint in order. Falls back to the next
// URL if the primary times out or returns a non-200. Exported so index.ts can
// use the same logic for the admin-level connection.
export async function createConnection(): Promise<Connection> {
  const candidates = [
    swapConfig.RPC_URL,
    swapConfig.RPC_URL_FALLBACK_1,
    swapConfig.RPC_URL_FALLBACK_2,
  ].filter(Boolean) as string[];

  let lastErr: Error | null = null;
  for (const url of candidates) {
    try {
      const conn = new Connection(url, { commitment: 'confirmed' });
      await conn.getLatestBlockhash('confirmed'); // live probe
      return conn;
    } catch (err) {
      process.stdout.write(`\x1b[33m[RPC] ${url.slice(0, 40)}… failed, trying next\x1b[0m\n`);
      lastErr = err as Error;
    }
  }
  throw new Error(`All RPC endpoints failed. Last error: ${lastErr?.message}`);
}
// ─────────────────────────────────────────────────────────────────────────────

export type PoolType = 'AMM' | 'CLMM' | 'CPMM' | 'PumpSwap' | 'LaunchLab';

const WSOL = 'So11111111111111111111111111111111111111112';
const COMPUTE_UNITS = 600_000;
const MICRO_LAMPORTS = 50_000;
const TX_CONFIRM_TIMEOUT_MS = 60_000; // status can be unknown after timeout; never assume a dropped transaction

/** Exact decimal-to-base-unit conversion, with unsigned-64 size validation. */
export function toSwapBaseUnits(amount: number, decimals: number): BN {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error('Invalid token amount or decimal precision');
  }
  // BN(number) and floating-point scaling can silently lose base units for
  // larger token positions. Work in decimal strings until conversion to BN.
  const raw = new Decimal(amount.toString()).mul(new Decimal(10).pow(decimals)).floor();
  if (raw.lte(0)) throw new Error('Swap amount below one token base unit');
  const baseUnits = new BN(raw.toFixed(0));
  if (baseUnits.gt(new BN('18446744073709551615'))) {
    throw new Error('Swap amount exceeds the Solana u64 token amount limit');
  }
  return baseUnits;
}


/**
 * CPMM creator fee direction follows Raydium's current SDK:
 * BothToken -> input; OnlyTokenA -> input when buying with mint A;
 * OnlyTokenB -> input when buying with mint B. The legacy
 * enableCreatorFee flag controls WHETHER creator fees exist, not which
 * side pays them. Incorrect orientation produces bad slippage quotes.
 */
export function cpmmCreatorFeeOnInput(
  data: { feeOn: FeeOn },
  baseIn: boolean,
): boolean {
  if (typeof baseIn !== 'boolean' ||
      ![FeeOn.BothToken, FeeOn.OnlyTokenA, FeeOn.OnlyTokenB].includes(data?.feeOn)) {
    throw new Error('Unknown CPMM fee orientation: refusing to quote');
  }
  return data.feeOn === FeeOn.BothToken ||
    (data.feeOn === FeeOn.OnlyTokenA && baseIn) ||
    (data.feeOn === FeeOn.OnlyTokenB && !baseIn);
}

export function quoteCpmmExactInput(
  rpcData: {
    baseReserve: BN;
    quoteReserve: BN;
    feeOn: FeeOn;
    enableCreatorFee: boolean;
    configInfo?: {
      tradeFeeRate: BN;
      creatorFeeRate: BN;
      protocolFeeRate: BN;
      fundFeeRate: BN;
    };
  },
  amountIn: BN,
  baseIn: boolean,
): ReturnType<typeof CurveCalculator.swapBaseInput> {
  if (!rpcData.configInfo || typeof rpcData.enableCreatorFee !== 'boolean') {
    throw new Error('CPMM fee configuration unavailable; refusing to quote');
  }
  return CurveCalculator.swapBaseInput(
    amountIn,
    baseIn ? rpcData.baseReserve : rpcData.quoteReserve,
    baseIn ? rpcData.quoteReserve : rpcData.baseReserve,
    rpcData.configInfo.tradeFeeRate,
    rpcData.enableCreatorFee ? rpcData.configInfo.creatorFeeRate : new BN(0),
    rpcData.configInfo.protocolFeeRate,
    rpcData.configInfo.fundFeeRate,
    cpmmCreatorFeeOnInput(rpcData, baseIn),
  );
}

// Wraps the SDK execute function with:
//   1. A hard 60-second timeout — guards against RPC hangs and dropped txs
//      where sendAndConfirm never resolves (blockhash expiry, connection loss).
//   2. A post-confirmation status check — surfaces on-chain execution errors
//      the SDK may swallow (slippage exceeded, insufficient funds on-chain, etc).
async function executeWithTimeout(
  fn: () => Promise<{ txId: string }>,
  connection: Connection,
  timeoutMs = TX_CONFIRM_TIMEOUT_MS,
  pollIntervalMs = 2000
): Promise<string> {
  // SDK execute() can broadcast before resolving or throwing. Never conclude
  // "failed" on an RPC timeout; it might have landed after acknowledgement loss.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let result: { txId: string };
  try {
    result = await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('SWAP_OUTCOME_UNKNOWN: SDK execution did not return within timeout; reconcile wallet before a new swap')),
          timeoutMs,
        );
      }),
    ]);
  } catch (error: any) {
    const message = error instanceof Error ? error.message : String(error);
    if (/SWAP_OUTCOME_UNKNOWN|CUSTODY_OUTCOME_UNKNOWN/.test(message)) throw error;
    // SDK execute may already have submitted a transaction before throwing.
    // Without an independently verified absence of submission, do not retry.
    throw new Error('SWAP_OUTCOME_UNKNOWN: SDK may have broadcast before returning an error: ' + message);
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!result?.txId) {
    throw new Error('SWAP_OUTCOME_UNKNOWN: SDK returned no signature; verify wallet before another swap');
  }

  const txId = result.txId;
  const deadline = Date.now() + timeoutMs;
  let lastError = '';
  do {
    try {
      const response = await connection.getSignatureStatus(txId, {
        searchTransactionHistory: true,
      });
      const status = response.value;
      if (status?.err) {
        throw new Error('SWAP_ONCHAIN_FAILED: ' + txId + ': ' + JSON.stringify(status.err));
      }
      if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') {
        return txId;
      }
    } catch (error: any) {
      if (String(error?.message).startsWith('SWAP_ONCHAIN_FAILED:')) throw error;
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise<void>(r => setTimeout(r, Math.max(1, pollIntervalMs)));
  } while (Date.now() <= deadline);

  throw new Error('SWAP_OUTCOME_UNKNOWN: ' + txId +
    ' is not confirmed; reconcile the transaction and wallet before another trade. ' + lastError);
}

// A third-party builder must not introduce an unexpected signer or fee payer.
// This checks the signing envelope only; it does not replace validation of
// the exact instructions, recipients and intended token effects.
function assertPumpPortalSigningEnvelope(tx: VersionedTransaction, expectedSigner: PublicKey): void {
  const message = tx.message;
  if (message.header.numRequiredSignatures !== 1 ||
      !message.staticAccountKeys[0]?.equals(expectedSigner)) {
    throw new Error('Refusing PumpPortal transaction: unexpected signer or fee payer');
  }
}

// ── Dry-run simulation state ─────────────────────────────────────────────────
// Keyed by wallet public key. Balances are seeded once from the real chain,
// then updated in-memory on every simulated swap. Never touches the network
// after the initial seed fetch.
interface SimWallet {
  sol: number;
  tokens: Map<string, number>; // mintAddress → uiAmount
  solSeeded: boolean;
}
const _simState = new Map<string, SimWallet>();
let _simTxCounter = 0;

function _getSimWallet(pubkey: string): SimWallet {
  if (!_simState.has(pubkey)) {
    _simState.set(pubkey, { sol: 0, tokens: new Map(), solSeeded: false });
  }
  return _simState.get(pubkey)!;
}

// ── DRY_RUN sim state accessors — used by utility.ts and dynamicTrade.ts ─────
// Allows collect/distribute phases to read and write in-memory balances without
// any real transactions, completing the DRY_RUN intercept across the full pipeline.
export function getSimSolBalance(pubkey: string): number {
  return _simState.get(pubkey)?.sol ?? 0;
}
export function setSimSolBalance(pubkey: string, sol: number): void {
  const w = _getSimWallet(pubkey);
  w.sol = Math.max(0, sol);
  w.solSeeded = true;
}
export function getSimTokenBalance(pubkey: string, mint: string): number {
  return _simState.get(pubkey)?.tokens.get(mint) ?? 0;
}
export function setSimTokenBalance(pubkey: string, mint: string, amt: number): void {
  _getSimWallet(pubkey).tokens.set(mint, Math.max(0, amt));
}
// ─────────────────────────────────────────────────────────────────────────────

class RaydiumSwap {
  connection: Connection;
  keypair: Keypair;
  private raydium: Raydium | null = null;
  tokenDecimals: Record<string, number> = {};

  // rpcUrl is still accepted for callers that already have a confirmed connection
  // URL (e.g. after failover). Pass swapConfig.RPC_URL as the default.
  constructor(rpcUrl: string, privateKey: string) {
    this.connection = new Connection(rpcUrl, { commitment: 'confirmed' });
    this.keypair = Keypair.fromSecretKey(bs58.decode(privateKey));
  }

  // Async factory that probes RPC endpoints in order (primary + fallbacks) and
  // returns a RaydiumSwap instance on a confirmed-live connection.
  // Used by callers that need failover from the start, not just for admin-level ops.
  static async create(privateKey: string): Promise<RaydiumSwap> {
    const connection = await createConnection();
    const instance = new RaydiumSwap(swapConfig.RPC_URL, privateKey);
    instance.connection = connection; // replace with the live-probed connection
    return instance;
  }

  /**
   * Read-only adapter inspection on the EXISTING bot exchange class.
   * Shares the vetted three-venue route policy, without a new CLI,
   * wallet secret, signer, subscription or transaction submission.
   *
   * This is NOT a replacement for swap()/buildTx(), which retain their
   * original custody and Jito bundle behavior.
   */
  static async inspectExecutionRoutes(
    conn:Connection,
    request:{
      owner:string;tokenMint:string;direction:'buy'|'sell';
      inputAmountBaseUnits:string;
    },
  ):Promise<{
    selectedVenue:'raydium-direct'|'jupiter-order'|'jupiter-build';
    selectedRouter:'cpmm'|'metis'|'dflow';
    eligibleCount:number;
    eligible:ReadonlyArray<{
      venue:string;router:string;estimatedOutputBaseUnits:string;
      estimatedNetworkFeeLamports:string;
    }>;
    unavailable:readonly string[];
  }>{
    const {prepareForwardSpotPlan}=await import('./authorizedSpotForward');
    const result=await prepareForwardSpotPlan(request,conn);
    return {
      selectedVenue:result.selection.venue,
      selectedRouter:result.selection.router as 'cpmm'|'metis'|'dflow',
      eligibleCount:result.selection.comparedCount,
      eligible:result.quotes.map(q=>({
        venue:q.venue,router:q.router,
        estimatedOutputBaseUnits:q.expectedOutputBaseUnits,
        estimatedNetworkFeeLamports:q.estimatedNativeFeeLamports,
      })),
      unavailable:[...result.unavailable],
    };
  }

  private async getSDK(): Promise<Raydium> {
    if (this.raydium) return this.raydium;
    this.raydium = await Raydium.load({
      owner: this.keypair,
      connection: this.connection,
      cluster: 'mainnet',
      disableFeatureCheck: true,
      disableLoadToken: true,
      blockhashCommitment: 'confirmed', // 'finalized' adds ~400ms per tx; 'confirmed' is safe and 2-3x faster
    });
    return this.raydium;
  }

  async getTokenDecimals(mintAddress: string): Promise<number> {
    if (swapConfig.DRY_RUN) {
      // A no-funds simulation must never query RPC to determine a fake token's
      // decimals; require a sane explicit synthetic mint precision.
      const decimals = Number(process.env.SIM_TOKEN_DECIMALS ?? '6');
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
        throw new Error('SIM_TOKEN_DECIMALS must be an integer from 0 to 18');
      }
      return decimals;
    }
    if (this.tokenDecimals[mintAddress] !== undefined) return this.tokenDecimals[mintAddress];
    const info = await this.connection.getParsedAccountInfo(new PublicKey(mintAddress));
    if (info.value && 'parsed' in info.value.data) {
      const decimals = info.value.data.parsed.info.decimals;
      this.tokenDecimals[mintAddress] = decimals;
      return decimals;
    }
    throw new Error(`Unable to fetch token decimals for ${mintAddress}`);
  }

  async getTokenBalance(mintAddress: string): Promise<number> {
    const pubkey = this.keypair.publicKey.toBase58();
    if (swapConfig.DRY_RUN) {
      const sim = _getSimWallet(pubkey);
      if (!sim.tokens.has(mintAddress)) {
        // When SIM_INITIAL_SOL is set, skip chain query (test wallets are unfunded)
        if (parseFloat(process.env.SIM_INITIAL_SOL || '0') > 0) {
          sim.tokens.set(mintAddress, 0);
        } else {
          // Seed once from chain, then track in-memory
          try {
            const accounts = await this.connection.getTokenAccountsByOwner(this.keypair.publicKey, {
              mint: new PublicKey(mintAddress),
            });
            if (accounts.value.length > 0) {
              const balance = await this.connection.getTokenAccountBalance(accounts.value[0].pubkey);
              sim.tokens.set(mintAddress, Number(balance.value.uiAmount) || 0);
            } else {
              sim.tokens.set(mintAddress, 0);
            }
          } catch {
            sim.tokens.set(mintAddress, 0);
          }
        }
      }
      return sim.tokens.get(mintAddress) ?? 0;
    }
    try {
      const accounts = await this.connection.getTokenAccountsByOwner(this.keypair.publicKey, {
        mint: new PublicKey(mintAddress),
      });
      if (accounts.value.length === 0) return 0;
      const balances = await Promise.all(accounts.value.map(async (account) => {
        const result = await this.connection.getTokenAccountBalance(account.pubkey);
        const value = Number(result.value.uiAmountString ?? result.value.uiAmount);
        if (!Number.isFinite(value) || value < 0) throw new Error('RPC returned an invalid token balance');
        return value;
      }));
      return balances.reduce((sum, value) => sum + value, 0);
    } catch (error) {
      // Unknown is not zero: callers must not treat an RPC outage as an empty wallet.
      throw new Error(`Unable to verify token balance: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async getBalance(): Promise<number> {
    const pubkey = this.keypair.publicKey.toBase58();
    if (swapConfig.DRY_RUN) {
      const sim = _getSimWallet(pubkey);
      if (!sim.solSeeded) {
        // When SIM_INITIAL_SOL is set, pre-seed instead of querying chain
        const envSol = parseFloat(process.env.SIM_INITIAL_SOL || '0');
        if (envSol > 0) {
          sim.sol = envSol;
        } else {
          const lamports = await this.connection.getBalance(this.keypair.publicKey);
          sim.sol = lamports / 1e9;
        }
        sim.solSeeded = true;
      }
      return sim.sol;
    }
    const lamports = await this.connection.getBalance(this.keypair.publicKey);
    return lamports / 1e9;
  }

  async swap(
    direction: 'buy' | 'sell',
    amount: number,
    tokenAddress: string,
    poolInfo: any,
    poolType: PoolType,
    slippage: number = 0.05
  ): Promise<string> {
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Trade amount must be positive and finite');
    if (!Number.isFinite(slippage) || slippage < 0 || slippage > 1) throw new Error('Slippage must be a fraction from 0 to 1');
    // ── Dry-run interception ─────────────────────────────────────────────────
    // Must be FIRST — skips SDK load, no RPC calls, no transactions.
    if (swapConfig.DRY_RUN) {
      const pubkey = this.keypair.publicKey.toBase58();
      const sim = _getSimWallet(pubkey);
      const price = swapConfig.SIM_TOKEN_PRICE_SOL;
      if (!Number.isFinite(price) || price <= 0) {
        throw new Error('Invalid dry-run token price');
      }
      if (!Number.isFinite(sim.sol) || sim.sol < 0) {
        throw new Error('Invalid simulated SOL balance');
      }
      const slipFactor = 1 - slippage;

      if (direction === 'buy') {
        if (sim.sol + 1e-12 < amount) {
          throw new Error('Insufficient simulated SOL for buy; no trade performed');
        }
        const tokensOut = (amount / price) * slipFactor;
        if (!Number.isFinite(tokensOut) || tokensOut < 0) throw new Error('Invalid simulated buy output');
        const fakeTxid = `DRY${String(++_simTxCounter).padStart(4, '0')}_${Date.now().toString(36)}`;
        sim.sol -= amount;
        sim.tokens.set(tokenAddress, (sim.tokens.get(tokenAddress) ?? 0) + tokensOut);
        process.stdout.write(
          `\x1b[90m[DRY-RUN] BUY  ${pubkey.slice(0, 8)}…  -${amount.toFixed(6)} SOL  +${tokensOut.toFixed(2)} tokens  SOL=${sim.sol.toFixed(6)}  tx=${fakeTxid}\x1b[0m\n`
        );
        return fakeTxid;
      } else {
        const available = sim.tokens.get(tokenAddress) ?? 0;
        if (!Number.isFinite(available) || available + 1e-9 < amount) {
          throw new Error('Insufficient simulated tokens for sell; no trade performed');
        }
        const solOut = amount * price * slipFactor;
        if (!Number.isFinite(solOut) || solOut < 0) throw new Error('Invalid simulated sell output');
        const fakeTxid = `DRY${String(++_simTxCounter).padStart(4, '0')}_${Date.now().toString(36)}`;
        sim.tokens.set(tokenAddress, available - amount);
        sim.sol += solOut;
        process.stdout.write(
          `\x1b[90m[DRY-RUN] SELL ${pubkey.slice(0, 8)}…  -${amount.toFixed(2)} tokens  +${solOut.toFixed(6)} SOL  SOL=${sim.sol.toFixed(6)}  tx=${fakeTxid}\x1b[0m\n`
        );
        return fakeTxid;
      }
    }
    // Direct Raydium LaunchLab is selected only after verifying the original
    // active SOL-quoted bonding-curve account. Never wait for off-chain token
    // indexing to trade a newly created pool, and never SDK.execute() unjournaled.
    if(poolType==='LaunchLab'){
      const mint=new PublicKey(tokenAddress);
      const decimals=direction==='buy'?9:await this.getTokenDecimals(tokenAddress);
      const input=BigInt(toSwapBaseUnits(amount,decimals).toString());
      if(!poolInfo||typeof poolInfo.id!=='string')
        throw Error('LAUNCHLAB_APPROVED_POOL_REQUIRED');
      const tx=await buildVerifiedLaunchLabTrade(
        this.connection,this.keypair,direction,mint,input,poolInfo.id,
        Math.max(1,Math.floor(slippage*10000)),
      );
      return this._submitSignedPumpTransaction(tx);
    }
    // ── PumpSwap (pump.fun bonding curve + graduated AMM) ───────────────────
    // PumpPortal builds an unsigned VersionedTransaction; this adapter signs
    // and broadcasts it. Pool selection uses the documented "auto" option,
    // which can select the current venue when a market migrates.
    if (poolType === 'PumpSwap') {
      // Validate the requested mint, quote currency and active on-chain venue
      // before trusting an unsigned transaction from an external provider.
      const verifiedVenue = await verifySolQuotedPumpMarket(this.connection, tokenAddress, poolInfo);
      if (verifiedVenue === 'bonding-curve') {
        const tx = await buildDirectPumpCurveTransaction(this.connection, {
          direction, amount, mint: tokenAddress,
          user: this.keypair.publicKey,
          slippageFraction: slippage,
          priorityFeeSol: swapConfig.PUMPSWAP_PRIORITY_FEE_SOL,
        });
        tx.sign([this.keypair]);
        return this._submitSignedPumpTransaction(tx);
      }
      try {
        return await this._swapViaPumpPortal(direction, amount, tokenAddress, slippage, pumpPortalPoolForVenue(verifiedVenue), poolInfo?.pairAddress);
      } catch(error) {
        // A finalized PumpSwap 6004 is an unfilled order, not a terminal
        // session error. Verify the original finalized transaction and
        // the exact PumpSwap program failure before allowing the next quote.
        // Pump.fun bonding-curve 6004 and unknown RPC results remain fatal.
        const proven=verifiedVenue==='pump-amm'
          ?await finalizedPumpSwapSlippageReceipt(error,this.connection)
          :null;
        if(proven)throw proven;
        throw error;
      }
    }

    // Direct Raydium AMM/CLMM/CPMM trades and Jito now use the SAME signed
    // SDK builder. Never call SDK execute(): it can broadcast before exposing
    // the signature, making crash recovery and exactly-once accounting opaque.
    // The signed V0 bytes are journaled before the ONLY network submission.
    if (poolType !== 'AMM' && poolType !== 'CLMM' && poolType !== 'CPMM') {
      throw new Error('Unsupported Raydium pool type: ' + poolType);
    }
    const signedTx = await this.buildTx(
      direction, amount, tokenAddress, poolInfo, poolType, slippage
    );
    try {
      return await this._submitSignedPumpTransaction(signedTx);
    } catch (error) {
      // Raydium AMM v4's native error 30 means this EXACT signed trade
      // finalized as an unfilled slippage rejection (no token exchange).
      // The submitter has already saved its failed signature on disk.
      // Do not reclassify CPMM/Pump/CLMM custom-30 errors or unknown RPC.
      const message=error instanceof Error?error.message:'';
      const failed=/^SWAP_ONCHAIN_FAILED: signature ([1-9A-HJ-NP-Za-km-z]{60,100}): (.+)$/.exec(message);
      if ((poolType==='AMM'||poolType==='CPMM') && failed) {
        let payload:unknown;
        try {payload=JSON.parse(failed[2]);} catch {payload=null;}
        if(payload && typeof payload==='object' && !Array.isArray(payload)){
          const ix=(payload as {InstructionError?:unknown}).InstructionError;
          if(Array.isArray(ix) && ix.length===2 &&
            Number.isSafeInteger(ix[0]) &&
            ix[1] && typeof ix[1]==='object' &&
            !Array.isArray(ix[1]) &&
            Object.keys(ix[1]).length===1 &&
            (ix[1] as {Custom?:unknown}).Custom===30 && poolType==='AMM')
            throw new FinalizedAmmV4SlippageError(failed[1]);
          if(Array.isArray(ix) && ix.length===2 &&
            Number.isSafeInteger(ix[0]) &&
            ix[1] && typeof ix[1]==='object' &&
            !Array.isArray(ix[1]) && Object.keys(ix[1]).length===1 &&
            (ix[1] as {Custom?:unknown}).Custom===6005 && poolType==='CPMM')
            throw new FinalizedCpmmSlippageError(failed[1]);
        }
      }
      throw error;
    }
  }

  // ── buildTx — for Jito bundling ──────────────────────────────────────────
  // Construct and sign a VersionedTransaction WITHOUT invoking SDK execute().
  // Raydium execute({ sendAndConfirm: false }) STILL BROADCASTS (only skips confirmation).
  // The caller (bundledBuyPhase) collects txs from all wallets, groups them
  // into bundles of 4, appends a tip tx, and POSTs to Jito's block engine.
  async buildTx(
    direction: 'buy' | 'sell',
    amount: number,
    tokenAddress: string,
    poolInfo: any,
    poolType: PoolType,
    slippage: number = 0.05
  ): Promise<VersionedTransaction> {
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Trade amount must be positive and finite');
    if (!Number.isFinite(slippage) || slippage < 0 || slippage > 1) throw new Error('Slippage must be a fraction from 0 to 1');
    // PumpSwap — builds via pumpportal API (no Raydium SDK needed)
    if (poolType === 'PumpSwap') {
      const verifiedVenue = await verifySolQuotedPumpMarket(this.connection, tokenAddress, poolInfo);
      if (verifiedVenue === 'bonding-curve') {
        const tx = await buildDirectPumpCurveTransaction(this.connection, {
          direction, amount, mint: tokenAddress,
          user: this.keypair.publicKey,
          slippageFraction: slippage,
          priorityFeeSol: swapConfig.PUMPSWAP_PRIORITY_FEE_SOL,
        });
        tx.sign([this.keypair]);
        return tx;
      }
      return this._buildPumpPortalTx(direction, amount, tokenAddress, slippage, pumpPortalPoolForVenue(verifiedVenue), poolInfo?.pairAddress);
    }

    const raydium = await this.getSDK();
    // A buy may create a token account after the SDK's prior wallet snapshot.
    // Bypass the Raydium SDK token-account cache before constructing a sell;
    // otherwise a rapid buy -> sell can fail with "user do not have token account".
    // Keep buy-side fetching unchanged to avoid unnecessary RPC work.
    await raydium.account.fetchWalletTokenAccounts(
      direction === 'sell' ? { forceUpdate: true } : undefined
    );

    const inputMint = direction === 'buy' ? WSOL : tokenAddress;
    const decimals = direction === 'buy' ? 9 : await this.getTokenDecimals(tokenAddress);
    const amountIn = toSwapBaseUnits(amount, decimals);
    const computeBudgetConfig = { units: COMPUTE_UNITS, microLamports: MICRO_LAMPORTS };

    let builtTx: VersionedTransaction | undefined;

    if (poolType === 'AMM') {
      const typedPool = poolInfo as ApiV3PoolInfoStandardItem;
      const { poolInfo: computePoolInfo, poolKeys } =
        await raydium.liquidity.getPoolInfoFromRpc({ poolId: typedPool.id });
      const { minAmountOut } = raydium.liquidity.computeAmountOut({
        poolInfo: computePoolInfo,
        mintIn: inputMint,
        mintOut: direction === 'buy' ? tokenAddress : WSOL,
        amountIn,
        slippage,
      });
      ({ transaction: builtTx } = await raydium.liquidity.swap({
        poolInfo: typedPool, poolKeys, amountIn, amountOut: minAmountOut,
        fixedSide: 'in', inputMint, txVersion: TxVersion.V0, computeBudgetConfig,
      }));
    } else if (poolType === 'CLMM') {
      const typedPool = poolInfo as ApiV3PoolInfoConcentratedItem;
      const { poolInfo: apiPoolInfo, poolKeys: clmmKeys, computePoolInfo, tickData } =
        await raydium.clmm.getPoolInfoFromRpc(typedPool.id);
      const epochInfo = await raydium.fetchEpochInfo();
      if (!computePoolInfo.exBitmapInfo || !tickData[typedPool.id]) {
        throw new Error('CLMM tick-array bitmap/data unavailable; refusing to build a stale quote');
      }
      const { minAmountOut, remainingAccounts } = PoolUtils.computeAmountOut({
        poolInfo: computePoolInfo,
        tickarrayBitmapExtension: computePoolInfo.exBitmapInfo,
        tickArrayCache: tickData[typedPool.id],
        baseMint: new PublicKey(inputMint), epochInfo, amountIn, slippage,
        blockTimestamp: Math.floor(Date.now() / 1000),
        priceLimit: new Decimal(0), catchLiquidityInsufficient: false,
      });
      ({ transaction: builtTx } = await raydium.clmm.swap({
        poolInfo: apiPoolInfo, poolKeys: clmmKeys, inputMint, amountIn,
        amountOutMin: minAmountOut.amount, remainingAccounts,
        observationId: new PublicKey(clmmKeys.observationId),
        ownerInfo: { useSOLBalance: true }, txVersion: TxVersion.V0, computeBudgetConfig,
      }));
    } else {
      const typedPool = poolInfo as ApiV3PoolInfoStandardItemCpmm;
      const { poolInfo: cpmmPoolInfo, poolKeys: cpmmKeys, rpcData } =
        await raydium.cpmm.getPoolInfoFromRpc(typedPool.id);
      const baseIn = inputMint === cpmmPoolInfo.mintA.address;
      const swapResult = quoteCpmmExactInput(rpcData, amountIn, baseIn);
      ({ transaction: builtTx } = await raydium.cpmm.swap({
        poolInfo: cpmmPoolInfo, poolKeys: cpmmKeys, inputAmount: amountIn,
        swapResult, slippage, baseIn, txVersion: TxVersion.V0, computeBudgetConfig,
      }));
    }

    // SDK v0 builder returns a transaction already signed by its keypair owner.
    // Do not use execute() here: sendAndConfirm:false is not a build-only flag.
    if (!(builtTx instanceof VersionedTransaction)) {
      throw new Error('RaydiumSwap.buildTx: SDK returned no V0 transaction');
    }
    if (!builtTx.message.staticAccountKeys[0]?.equals(this.keypair.publicKey)) {
      throw new Error('RaydiumSwap.buildTx: unexpected transaction fee payer');
    }
    // Re-sign our own fee-payer slot (the SDK may also include temporary signers).
    // This is an in-memory operation only, not an RPC submission.
    builtTx.sign([this.keypair]);
    return builtTx;
  }

  // ── PumpSwap swap via pumpportal.fun ─────────────────────────────────────
  // pumpportal returns raw VersionedTransaction bytes (unsigned). We sign and
  // broadcast. pool:"auto" allows current-market selection.
  // Confirmation uses signature polling — NOT getLatestBlockhash+confirmTransaction
  // because pumpportal bakes its own blockhash into the tx, so any blockhash we
  // fetch afterward belongs to a different block and gives the wrong lastValidBlockHeight.
  private async _swapViaPumpPortal(
    direction: 'buy' | 'sell',
    amount: number,
    tokenAddress: string,
    slippage: number,
    venue: 'pump' | 'pump-amm',
    pairAddress?: string,
  ): Promise<string> {
    // pumpportal expects `denominatedInSol` as the string literal 'true'/'false',
    // not a boolean — their API JSON-parses it as a string field.
    const body: Record<string, string | number> = {
      publicKey:        this.keypair.publicKey.toBase58(),
      action:           direction,
      mint:             tokenAddress,
      amount:           String(amount),
      denominatedInSol: direction === 'buy' ? 'true' : 'false',
      slippage:         slippage * 100, // internal fractional input -> PumpPortal percent
      priorityFee:      swapConfig.PUMPSWAP_PRIORITY_FEE_SOL,
      pool:             venue, // pin to the on-chain-verified venue, never route to another DEX
    };

    const response = await fetch(swapConfig.PUMPPORTAL_URL, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
      signal:  AbortSignal.timeout(12_000),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`PumpPortal API ${response.status}: ${errText.slice(0, 300)}`);
    }

    const bytes = Buffer.from(await response.arrayBuffer());
    const tx = VersionedTransaction.deserialize(bytes);
    assertPumpPortalSigningEnvelope(tx, this.keypair.publicKey);
    await assertPumpPortalTradeIntent(tx, this.connection, {
      direction,
      venue: venue === 'pump' ? 'bonding-curve' : 'pump-amm',
      mint: tokenAddress,
      pairAddress,
      signer: this.keypair.publicKey,
      buySol: direction === 'buy' ? amount : undefined,
      sellTokenBaseUnits: direction === 'sell'
        ? BigInt(toSwapBaseUnits(amount, await this.getTokenDecimals(tokenAddress)).toString())
        : undefined,
      slippageFraction: slippage,
      priorityFeeSol: swapConfig.PUMPSWAP_PRIORITY_FEE_SOL,
    });
    tx.sign([this.keypair]);
    return this._submitSignedPumpTransaction(tx);
  }

  /**
   * Shared receipt-safe submission for first-party Pump and guarded PumpPortal.
   * The same signed transaction is used for the only send and for reconciliation.
   */
  private async _submitSignedPumpTransaction(tx: VersionedTransaction): Promise<string> {
    // All direct venues (Raydium + Pump) share this submitter. Signed bytes
    // are journaled BEFORE the sole client broadcast; an unknown outcome
    // must never produce a second transaction or a new signature.
    if (!tx.signatures[0] || tx.signatures[0].every(byte => byte === 0)) {
      throw new Error('SWAP_SIGNED_FEE_PAYER_REQUIRED');
    }
    if (!tx.message.staticAccountKeys[0]?.equals(this.keypair.publicKey)) {
      throw new Error('SWAP_FEE_PAYER_MISMATCH');
    }
    // SDK-built transactions can carry an aged blockhash. Check it now,
    // before journal creation or sending; do not re-sign or substitute hashes.
    const context=await this.connection.getLatestBlockhashAndContext('confirmed');
    const validity=await this.connection.isBlockhashValid(
      tx.message.recentBlockhash,{commitment:'confirmed'}
    );
    if (!validity?.value) throw new Error('SWAP_STALE_BLOCKHASH_NO_BROADCAST');
    const txid = bs58.encode(Buffer.from(tx.signatures[0]));
    prepareTradeJournal(tx,txid,'swap');
    const scrub=(error:any)=>String(error?.message ?? error)
      .replace(/https?:\/\/[^\s"'<>]+/gi, '[RPC URL hidden]').slice(0,200);
    let submissionError = '';
    let accepted=false;
    let submitTimer:ReturnType<typeof setTimeout>|undefined;
    console.log('SWAP_SEND_PREPARED '+JSON.stringify({
      signature:txid,contextSlot:context.context.slot,
      signedBlockhash:tx.message.recentBlockhash
    }));
    try {
      const rpcSignature=await Promise.race([
        this.connection.sendRawTransaction(tx.serialize(), {
          skipPreflight:false,preflightCommitment:'confirmed',
          // Do not set minContextSlot here. Load-balanced RPC may forward
          // sends to a backend behind the just-read context slot; requiring
          // the slot rejects an otherwise valid signed transaction before
          // preflight. The actual signed blockhash is verified above.
          // RPC retransmission uses IDENTICAL bytes and signature; this
          // does not create another trade or bypass exactly-once protection.
          maxRetries:12,
        }),
        new Promise<never>((_,reject)=>{
          submitTimer=setTimeout(
            ()=>reject(new Error('SWAP_RPC_HTTP_TIMEOUT')),12000
          );
        }),
      ]);
      if (rpcSignature !== txid) {
        throw new Error('SWAP_RPC_SIGNED_SIGNATURE_MISMATCH');
      }
      accepted=true;
      markTradeJournal(txid,'submitted',undefined,'RPC accepted exact signed signature');
    } catch (error:any) {
      submissionError=scrub(error);
      markTradeJournal(txid,'unknown',undefined,
        'RPC submission/acknowledgement error: '+submissionError);
      // Preserve evidence for later owner-initiated withdrawal only. This
      // does not change submission, polling, restart or trade retry behavior.
      if(!accepted){
        try{
          recordDirectPreflightRejection(tx,txid,error,
            Math.max(context.context.slot,validity.context.slot),
            context.value.lastValidBlockHeight);
        }catch{
          console.warn('Owner recovery evidence unavailable; keep original receipt unresolved');
        }
      }
    } finally {
      if(submitTimer)clearTimeout(submitTimer);
    }
    console.log('SWAP_SEND_RESPONSE '+JSON.stringify({
      signature:txid,rpcAccepted:accepted,error:submissionError||undefined
    }));

    const POLL_INTERVAL_MS=2_000;
    const POLL_TIMEOUT_MS=90000;
    const deadline=Date.now()+POLL_TIMEOUT_MS;
    let lastStatusError='';
    do {
      try {
        const response=await this.connection.getSignatureStatus(txid,{
          searchTransactionHistory:true,
        });
        const status=response.value;
        if(status?.confirmationStatus==='finalized' && status.err){
          markTradeJournal(txid,'failed',undefined,JSON.stringify(status.err));
          throw new Error('SWAP_ONCHAIN_FAILED: signature '+txid+': '+JSON.stringify(status.err));
        }
        if(status?.confirmationStatus==='finalized' && !status.err){
          markTradeJournal(txid,'confirmed',undefined,
            'Finalized signed direct swap',status.slot);
          return txid;
        }
      } catch(error:any){
        if(String(error?.message).startsWith('SWAP_ONCHAIN_FAILED:'))throw error;
        lastStatusError=scrub(error);
      }
      await new Promise<void>(resolve=>setTimeout(resolve,POLL_INTERVAL_MS));
    }while(Date.now()<=deadline);
    const detail='Signature receipt timed out; rpcAccepted='+accepted+
      (submissionError?'; submitError='+submissionError:'')+
      (lastStatusError?'; statusError='+lastStatusError:'');
    markTradeJournal(txid,'unknown',undefined,detail);
    throw new Error('SWAP_OUTCOME_UNKNOWN: signed direct swap '+txid+
      ' was not verified; '+detail+
      '; reconcile this exact signature and wallet before another swap');
  }

  // PumpSwap buildTx — same request to pumpportal but returns signed tx without
  // broadcasting, for Jito bundling code paths.
  // Jito accepts individually valid recent blockhashes in the same bundle.
  // Caller must still revalidate all signed builders and build each group
  // immediately before submission to avoid blockhash expiry and stale quotes.
  private async _buildPumpPortalTx(
    direction: 'buy' | 'sell',
    amount: number,
    tokenAddress: string,
    slippage: number,
    venue: 'pump' | 'pump-amm',
    pairAddress?: string,
  ): Promise<VersionedTransaction> {
    const body: Record<string, string | number> = {
      publicKey:        this.keypair.publicKey.toBase58(),
      action:           direction,
      mint:             tokenAddress,
      amount:           String(amount),
      denominatedInSol: direction === 'buy' ? 'true' : 'false',
      slippage:         slippage * 100, // internal fractional input -> PumpPortal percent
      priorityFee:      swapConfig.PUMPSWAP_PRIORITY_FEE_SOL,
      pool:             venue, // pin to the on-chain-verified venue, never route to another DEX
    };

    const response = await fetch(swapConfig.PUMPPORTAL_URL, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
      signal:  AbortSignal.timeout(12_000),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`PumpPortal API ${response.status}: ${errText.slice(0, 300)}`);
    }

    const bytes = Buffer.from(await response.arrayBuffer());
    const tx = VersionedTransaction.deserialize(bytes);
    assertPumpPortalSigningEnvelope(tx, this.keypair.publicKey);
    await assertPumpPortalTradeIntent(tx, this.connection, {
      direction,
      venue: venue === 'pump' ? 'bonding-curve' : 'pump-amm',
      mint: tokenAddress,
      pairAddress,
      signer: this.keypair.publicKey,
      buySol: direction === 'buy' ? amount : undefined,
      sellTokenBaseUnits: direction === 'sell'
        ? BigInt(toSwapBaseUnits(amount, await this.getTokenDecimals(tokenAddress)).toString())
        : undefined,
      slippageFraction: slippage,
      priorityFeeSol: swapConfig.PUMPSWAP_PRIORITY_FEE_SOL,
    });
    tx.sign([this.keypair]);
    return tx;
  }
}

export default RaydiumSwap;
