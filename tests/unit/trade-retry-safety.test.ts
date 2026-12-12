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
    'FORWARD_UNKNOWN_FINALITY_NO_RESUBMISSION_5Qabc',
    'FORWARD_FINALIZED_IDENTITY_OR_STATUS_INVALID_signature',
    'FORWARD_FINALIZED_BUY_BALANCE_POLICY_signature',
    'FORWARD_FINALIZED_SELL_BALANCE_POLICY_signature',
    'FORWARD_FINALIZED_FEE_CAP_signature',
    'FORWARD_EXISTING_JUPITER_OUTCOME_UNRESOLVED',
    'FORWARD_DIRECT_FINALIZED_BELOW_APPROVED_MINIMUM',
    'FORWARD_PERSISTENT_JOURNAL_REQUIRED',
    'SPOT_JOURNAL_SIGNATURE_ALREADY_REGISTERED',
    'SPOT_JOURNAL_TERMINAL_STATE_IMMUTABLE',
    'SPOT_JOURNAL_PERSISTENT_STORAGE_REQUIRED',
    'TRADE_JOURNAL_ILLEGAL_STATE_REGRESSION',
  ])('halts after %s',error=>{
    expect(isUnsafeToRetrySwapError(new Error(error))).toBe(true);
  });
  test.each([
    'SWAP_STALE_BLOCKHASH_NO_BROADCAST',
    'RPC quote service temporarily unavailable before signing',
    'Raydium API temporarily unavailable before a transaction was built',
    'PumpPortal API 429: rate-limited before transaction download',
    'FORWARD_ORDER_STALE_BLOCKHASH_NO_SEND',
    'FORWARD_SIGNED_SIMULATION_FAILED',
    'FORWARD_BUILD_UNSIGNED_PREFLIGHT_FAILED',
    'FORWARD_ORDER_UNTESTED_ROUTER_okx',
    'FORWARD_CANDIDATE_EXPIRED_REQUOTE_AND_REAUTHORIZE',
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
