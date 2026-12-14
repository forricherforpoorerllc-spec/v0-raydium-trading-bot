/**
 * Raydium launch capability gate shared by dashboard and CLI.
 *
 * Pool-only CPMM is an existing verified adapter. Pool initialization plus
 * initial purchases requires a separate, PREPARED ordered Jito bundle on an
 * immediately tradable pool (AMM v4 or CLMM). We never claim that adapter is
 * available based on an environment flag or a pool's marketing name.
 *
 * No RPC, signing, token transfer or Jito submission is performed here.
 */
export type PoolFamily = 'cpmm' | 'amm-v4' | 'clmm';
export type PoolLaunchIntent = 'pool-only' | 'pool-with-purchases';
export type PoolLaunchRoute =
  | { ok: true; intent: 'pool-only'; family: 'cpmm'; adapter: 'existing-cpmm-pool-only'; buyCount: 0 }
  | { ok: false; intent: 'pool-with-purchases'; code: 'RAYDIUM_ATOMIC_POOL_SNIPE_UNAVAILABLE_NO_SUBMISSION';
      buyCount: number; candidateFamilies: readonly ['amm-v4','clmm']; noBroadcast: true };

export function selectPoolLaunchRoute(buyCount:number):PoolLaunchRoute {
  if(!Number.isSafeInteger(buyCount) || buyCount<0 || buyCount>3)
    throw Error('POOL_ROUTE_INVALID_BUY_COUNT');
  if(buyCount===0)
    return {ok:true,intent:'pool-only',family:'cpmm',adapter:'existing-cpmm-pool-only',buyCount:0};
  // Future adapters must atomically prepare the pool create + all initial buy
  // transactions before passing them to sendJitoBundle as ONE ordered bundle,
  // with no independent pool RPC broadcast or fallback. Until one exists and
  // is verified, the entire operation is prohibited before side effects.
  return {ok:false,intent:'pool-with-purchases',
    code:'RAYDIUM_ATOMIC_POOL_SNIPE_UNAVAILABLE_NO_SUBMISSION',
    buyCount,candidateFamilies:['amm-v4','clmm'],noBroadcast:true};
}
