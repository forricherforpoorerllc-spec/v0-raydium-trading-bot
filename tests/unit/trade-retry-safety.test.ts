/**
 * Pure no-send regression for direct swap retry behavior. A journal collision
 * is potentially an in-flight original signature; never build another trade.
 */
import * as fs from 'fs';
import * as path from 'path';
import {isUnsafeToRetrySwapError} from '../../src/tradeRetrySafety';

describe('direct swap retry refuses uncertain or duplicate transaction history',()=>{
  test.each([
    'SWAP_OUTCOME_UNKNOWN: signed direct swap was not verified',
    'SWAP_ONCHAIN_FAILED: signature aborted',
    'SWAP_RPC_SIGNED_SIGNATURE_MISMATCH',
    'PUMPPORTAL_TX_UNSAFE',
    'PUMP_CURVE_COMPLETE',
    'TRADE_JOURNAL_SIGNATURE_MISMATCH',
    'TRADE_JOURNAL_RPC_UNAVAILABLE',
    "EEXIST: file already exists, open '/data/sessions/.trade-journal/abc.json'",
    'ENOSPC: no space left on device, write journal',
    'EROFS: read-only file system, open journal',
    'Cannot overwrite terminal trade receipt',
    'Malformed trade journal: missing signature',
    'CUSTODY_OUTCOME_UNKNOWN: original transfer unsettled',
  ])('halts after %s',error=>{
    expect(isUnsafeToRetrySwapError(new Error(error))).toBe(true);
  });
  test.each([
    'SWAP_STALE_BLOCKHASH_NO_BROADCAST',
    'RPC quote service temporarily unavailable before signing',
    'Raydium API temporarily unavailable before a transaction was built',
    'PumpPortal API 429: rate-limited before transaction download',
  ])('allows read-only/rebuild retry for %s',error=>{
    expect(isUnsafeToRetrySwapError(error)).toBe(false);
  });
  test('actual session retry loop imports and applies the guard before backoff',()=>{
    const source=fs.readFileSync(path.resolve(__dirname,'../../src/startTrading.ts'),'utf8');
    const guard=source.indexOf('if (isUnsafeToRetrySwapError(err)) {');
    const backoff=source.indexOf('const backoffMs =',guard);
    expect(guard).toBeGreaterThan(-1);
    expect(backoff).toBeGreaterThan(guard);
  });
});
