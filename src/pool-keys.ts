/**
 * pool-keys.ts — Pool discovery with auto-DEX detection.
 *
 * Detection order:
 *   1. DexScreener API  — identifies the DEX (pump.fun vs Raydium)
 *   2. Raydium API v3   — used when DexScreener says Raydium or is unavailable
 *
 * Supported pool types:
 *   AMM      — Raydium AMM v4  (675kPX9M...)
 *   CLMM     — Concentrated Liquidity (CAMMCzo5...)
 *   CPMM     — Constant Product, no orderbook (CPMMoo8L...)
 *   PumpSwap — pump.fun bonding curve + graduated PumpSwap AMM
 *              Swaps are routed via pumpportal.fun/api/trade-local with pool:"pump"
 *              which automatically handles both pre- and post-graduation routing.
 */

import axios from 'axios';
import chalk from 'chalk';
import { Connection, PublicKey } from '@solana/web3.js';
import { swapConfig } from './swapConfig';

const RAYDIUM_API     = 'https://api-v3.raydium.io';
const DEXSCREENER_API = 'https://api.dexscreener.com/latest/dex/tokens';
const WSOL            = 'So11111111111111111111111111111111111111112';

export type PoolType = 'AMM' | 'CLMM' | 'CPMM' | 'PumpSwap' | 'LaunchLab';

/**
 * DexScreener may return many chains or token/quote orientations in an
 * arbitrary order. Never let an unrelated first result overwrite the mint
 * identity of the token that the session is actually trading.
 *
 * Metadata only: this does not select a trading venue or execute orders.
 */
export function selectVerifiedDexTokenMetadata(
  pairs:unknown,mintAddress:string,
):{name:string;symbol:string}|null{
  if(!Array.isArray(pairs))return null;
  try {
    if(new PublicKey(mintAddress).toBase58()!==mintAddress)return null;
  }catch{return null;}
  const candidates=pairs.filter((pair:any)=>
    pair?.chainId==='solana'&&
    pair?.baseToken?.address===mintAddress&&
    typeof pair.baseToken.name==='string'&&
    typeof pair.baseToken.symbol==='string'&&
    pair.baseToken.name.trim().length>0&&pair.baseToken.name.length<=120&&
    pair.baseToken.symbol.trim().length>0&&pair.baseToken.symbol.length<=40
  );
  const sorted=candidates.sort((left:any,right:any)=>{
    const liquidity=(x:any)=>{
      const v=x?.liquidity?.usd;
      return typeof v==='number'&&Number.isFinite(v)&&v>=0?v:0;
    };
    return liquidity(right)-liquidity(left);
  });
  const best=sorted[0];
  return best?{name:best.baseToken.name.trim(),symbol:best.baseToken.symbol.trim()}:null;
}

export interface PoolState {
  poolId:     string;
  poolType:   PoolType;
  poolInfo:   any;  // Raw pool object passed directly to swap methods
  /** Only set when poolType === 'PumpSwap'. Used to detect graduation events. */
  pumpStage?: 'bonding-curve' | 'graduated';
}

// Raydium API calls both AMM v4 and CPMM \"Standard\".
// The program ID, not the category label, identifies the executable venue.

// DexScreener dexId values that indicate a pump.fun / PumpSwap pool.
// Normalized (dots/underscores → dashes, lower-cased) before comparison.
const PUMP_DEX_IDS = new Set(['pumpfun', 'pump-fun', 'pump-amm', 'pumpswap']);

// Pump.fun program ID — used to derive bonding curve PDA for on-chain detection.
const PUMP_FUN_PROGRAM = new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P');

// ── Pump.fun bonding curve on-chain check ────────────────────────────────────
// Derives the bonding curve PDA for a token mint and checks if the account
// exists on-chain. This is the ONLY detection method that works for fresh
// launches before DexScreener/Raydium have indexed the token.
async function _checkPumpFunBondingCurve(tokenAddress: string): Promise<PoolState | null> {
  try {
    const connection = new Connection(swapConfig.RPC_URL, { commitment: 'confirmed' });
    const mintPubkey = new PublicKey(tokenAddress);
    const [bondingCurvePDA] = PublicKey.findProgramAddressSync(
      [Buffer.from('bonding-curve'), mintPubkey.toBuffer()],
      PUMP_FUN_PROGRAM
    );

    const accountInfo = await connection.getAccountInfo(bondingCurvePDA);
    if (accountInfo && accountInfo.owner.equals(PUMP_FUN_PROGRAM)) {
      // Official BondingCurve IDL: discriminator(8), five u64 fields,
      // complete(bool) at offset 48. A completed curve is not an active
      // bonding-curve venue; never classify it as available for buying.
      const data = Buffer.from(accountInfo.data);
      const curveDisc = Buffer.from([23, 183, 248, 55, 96, 216, 172, 96]);
      if (data.length < 49 || !data.subarray(0, 8).equals(curveDisc) || data[48] !== 0) {
        return null;
      }
      console.log(chalk.green(
        `Detected active pump.fun bonding curve on-chain — PDA: ${bondingCurvePDA.toBase58().slice(0, 20)}…`
      ));
      return {
        poolId:    bondingCurvePDA.toBase58(),
        poolType:  'PumpSwap',
        poolInfo:  {
          type:        'PumpSwap',
          mint:        tokenAddress,
          pairAddress: bondingCurvePDA.toBase58(),
          dexId:       'pumpfun',
        },
        pumpStage: 'bonding-curve',
      };
    }
    return null;
  } catch (err: any) {
    console.log(chalk.yellow(`Pump.fun on-chain check failed: ${err.message}`));
    return null;
  }
}

// Validate Raydium's returned base/quote and on-chain program orientation.
// Both mint orders are supported, but arbitrary token/token or USDC pairs are not.
export function selectSolQuotedRaydiumPool(
  pools: any[], tokenAddress: string, onlyPoolType?: 'AMM' | 'CLMM' | 'CPMM'
): PoolState | null {
  const programs: Record<'AMM' | 'CLMM' | 'CPMM', string> = {
    AMM: swapConfig.RAYDIUM_AMM_V4,
    CLMM: swapConfig.RAYDIUM_CLMM,
    CPMM: swapConfig.RAYDIUM_CPMM,
  };
  for (const pool of pools) {
    // The live Raydium API reports \"Standard\" for AMM v4 AND CPMM.
    // Match the actual on-chain program ID before selecting the SDK adapter.
    const programId = pool?.programId;
    const type: 'AMM' | 'CLMM' | 'CPMM' | null =
      programId === programs.AMM ? 'AMM' :
      programId === programs.CLMM ? 'CLMM' :
      programId === programs.CPMM ? 'CPMM' : null;
    if (!type || (onlyPoolType && type !== onlyPoolType)) continue;
    // The category must still agree with its executable program family.
    if (type === 'CLMM' ? pool?.type !== 'Concentrated' :
        !['Standard', ...(type === 'CPMM' ? ['StandardCpmm'] : [])].includes(pool?.type)) {
      continue;
    }
    const mintA = pool?.mintA?.address;
    const mintB = pool?.mintB?.address;
    const exactSOLPair =
      (mintA === tokenAddress && mintB === WSOL) ||
      (mintA === WSOL && mintB === tokenAddress);
    if (!exactSOLPair) continue;
    try {
      if (new PublicKey(pool.id).toBase58() !== pool.id) continue;
    } catch {
      continue;
    }
    return { poolId: pool.id, poolType: type, poolInfo: pool };
  }
  return null;
}

/**
 * Find a VERIFIED SOL-quoted CPMM market, even when the most liquid pool is
 * an AMM or CLMM. A fresh on-chain CPMM state and fee quote is still required
 * by the automatic spot router before execution can be considered.
 */
export async function findSolQuotedRaydiumCpmmPool(tokenAddress: string): Promise<PoolState | null> {
  try{
    if(new PublicKey(tokenAddress).toBase58()!==tokenAddress||tokenAddress===WSOL)return null;
  }catch{return null;}
  for(const [mint1,mint2] of [[tokenAddress,WSOL],[WSOL,tokenAddress]]){
    try{
      const url=`${RAYDIUM_API}/pools/info/mint?mint1=${mint1}&mint2=${mint2}&poolType=all&poolSortField=liquidity&sortType=desc&pageSize=100&page=1`;
      const result=await axios.get(url,{timeout:10000});
      if(result.data?.success!==true)continue;
      const pools=result.data?.data?.data;
      if(!Array.isArray(pools))continue;
      const verified=selectSolQuotedRaydiumPool(pools,tokenAddress,'CPMM');
      if(verified)return verified;
    }catch{
      // No proof of a direct pool: the authorized router may use Jupiter.
    }
  }
  return null;
}

// ── Raydium pool lookup (internal) ───────────────────────────────────────────
async function _getRaydiumPool(tokenAddress: string): Promise<PoolState | null> {
  try {
    const url = `${RAYDIUM_API}/pools/info/mint?mint1=${tokenAddress}&mint2=${WSOL}&poolType=all&poolSortField=liquidity&sortType=desc&pageSize=5&page=1`;
    const response = await axios.get(url, { timeout: 10000 });

    if (!response.data?.success) {
      console.log(chalk.red('Raydium API returned an unsuccessful response.'));
      return null;
    }

    let pools: any[] = response.data.data?.data || [];

    // Retry with mints flipped (some pools are registered WSOL/token instead of token/WSOL)
    if (pools.length === 0) {
      const url2 = `${RAYDIUM_API}/pools/info/mint?mint1=${WSOL}&mint2=${tokenAddress}&poolType=all&poolSortField=liquidity&sortType=desc&pageSize=5&page=1`;
      const r2 = await axios.get(url2, { timeout: 10000 });
      pools = r2.data?.data?.data || [];
    }

    if (pools.length === 0) return null;

    // The API can return stale, unexpected or misidentified pools. Never pass
    // an unverified pool to a SOL-denominated swap just because it is ranked #1.
    const matching = selectSolQuotedRaydiumPool(pools, tokenAddress);
    if (!matching) {
      console.log(chalk.yellow('No verified SOL-quoted Raydium pool among API results.'));
      return null;
    }
    return matching;
  } catch (err: any) {
    console.log(chalk.red(`Raydium API error: ${err.message}`));
    return null;
  }
}

/**
 * Auto-detect which DEX the token is trading on, then return its pool state.
 *
 * Flow:
 *   1. Query DexScreener for the token → check dexId
 *   2. If pump.fun (bonding curve or PumpSwap AMM) → return PumpSwap pool state
 *   3. If Raydium → query Raydium API for full pool data
 *   4. If DexScreener unavailable or returns no match → fall through to Raydium API
 */
export async function getPoolInfoForToken(tokenAddress: string): Promise<PoolState | null> {
  // Step 1 — DexScreener: fast DEX identification
  try {
    const res = await axios.get(`${DEXSCREENER_API}/${tokenAddress}`, { timeout: 8000 });
    const pairs: any[] = Array.isArray(res.data?.pairs) ? res.data.pairs : [];
    // DexScreener can return cross-chain pairs or a pair where the requested
    // mint is the quote instead of the purchased asset. Reject both.
    const eligiblePairs = pairs.filter(pair =>
      pair?.chainId === 'solana' &&
      pair?.baseToken?.address === tokenAddress &&
      // This adapter's buy amount is SOL, not USDC or an arbitrary quote.
      pair?.quoteToken?.address === WSOL &&
      typeof pair?.pairAddress === 'string' &&
      pair.pairAddress.length > 0
    );

    if (eligiblePairs.length > 0) {
      // Rank only matching Solana markets by liquidity.
      const sorted = [...eligiblePairs].sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
      const top    = sorted[0];

      // Normalize dexId: lower-case, replace dots/underscores/spaces with dashes
      const rawDexId      = (top.dexId as string) ?? '';
      const normalDexId   = rawDexId.toLowerCase().replace(/[._\s]/g, '-');

      // ── PumpSwap / pump.fun ──────────────────────────────────────────────
      if (PUMP_DEX_IDS.has(normalDexId) || normalDexId.includes('pump')) {
        // "pump-amm" / "pumpswap" = graduated to PumpSwap AMM
        // everything else = still on bonding curve
        const pumpStage: 'bonding-curve' | 'graduated' =
          normalDexId === 'pump-amm' || normalDexId === 'pumpswap'
            ? 'graduated'
            : 'bonding-curve';

        console.log(chalk.green(
          `Detected pump.fun pool — stage: ${pumpStage} ` +
          `(dexId: ${rawDexId}, pair: ${top.pairAddress ?? 'n/a'})`
        ));

        return {
          poolId:    top.pairAddress ?? tokenAddress,
          poolType:  'PumpSwap',
          poolInfo:  {
            type:        'PumpSwap',
            mint:        tokenAddress,
            pairAddress: top.pairAddress,
            dexId:       rawDexId,
          },
          pumpStage,
        };
      }

      // ── Raydium ──────────────────────────────────────────────────────────
      if (normalDexId === 'raydium') {
        const pool = await _getRaydiumPool(tokenAddress);
        if (pool) return pool;
        // Fall through if Raydium API hasn't indexed it yet
      }
    }
  } catch (err: any) {
    console.log(chalk.yellow(`DexScreener unavailable — falling back to direct detection: ${err.message}`));
  }

  // Step 2 — Raydium API fallback (token not yet on DexScreener, or DexScreener failed)
  const raydiumPool = await _getRaydiumPool(tokenAddress);
  if (raydiumPool) return raydiumPool;

  // Step 3 — Pump.fun on-chain fallback: check if the token has a bonding curve PDA.
  // This is the ONLY detection path that works for tokens launched on pump.fun
  // before DexScreener indexes them (first few minutes after launch).
  return _checkPumpFunBondingCurve(tokenAddress);
}

// ── Backward-compatible aliases ──────────────────────────────────────────────
export async function getPoolKeysForTokenAddress(
  _connection: any,
  tokenAddress: string
): Promise<PoolState | null> {
  return getPoolInfoForToken(tokenAddress);
}

/** @deprecated Pool discovery now uses DexScreener + Raydium API. */
export async function getMarketIdForTokenAddress(
  _connection: any,
  _tokenAddress: string
): Promise<string | null> {
  return null;
}

