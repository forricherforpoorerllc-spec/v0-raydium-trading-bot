/** Fixed service charges only; never changes venue availability or protocol costs. */
export type LaunchFeeVenue = 'raydium-cpmm'|'raydium-amm-v4'|'pumpswap'|'pumpfun'|'launchlab';
export const LAUNCH_BASE_FEE_LAMPORTS: Readonly<Record<LaunchFeeVenue,number>> = Object.freeze({
  'raydium-cpmm':90_000_000, 'raydium-amm-v4':100_000_000,
  pumpswap:45_000_000, pumpfun:45_000_000, launchlab:45_000_000,
});
export const LAUNCH_ADDITIONAL_WALLET_FEE_LAMPORTS=40_000_000;
export function launchPlatformFeeLamports(venue:LaunchFeeVenue,additionalWallets=0):number {
  if(!Object.prototype.hasOwnProperty.call(LAUNCH_BASE_FEE_LAMPORTS,venue))
    throw Error('LAUNCH_FEE_UNKNOWN_VENUE');
  if(!Number.isSafeInteger(additionalWallets)||additionalWallets<0||additionalWallets>3)
    throw Error('LAUNCH_FEE_INVALID_WALLET_COUNT');
  if(venue==='raydium-cpmm'&&additionalWallets!==0)
    throw Error('LAUNCH_FEE_CPMM_POOL_ONLY');
  return LAUNCH_BASE_FEE_LAMPORTS[venue]+additionalWallets*LAUNCH_ADDITIONAL_WALLET_FEE_LAMPORTS;
}
export function launchPlatformFeeSol(venue:LaunchFeeVenue,additionalWallets=0):number {
  return launchPlatformFeeLamports(venue,additionalWallets)/1_000_000_000;
}

/** Fixed platform charge for standalone token minting, separate from pool and launch fees. */
export type MintOnlyStandard='spl'|'token2022';
export const MINT_ONLY_PLATFORM_FEE_LAMPORTS:Readonly<Record<MintOnlyStandard,number>>=Object.freeze({
  spl:100_000_000,
  token2022:150_000_000,
});
export function mintOnlyPlatformFeeLamports(standard:MintOnlyStandard):number {
  if(!Object.prototype.hasOwnProperty.call(MINT_ONLY_PLATFORM_FEE_LAMPORTS,standard))
    throw Error('MINT_ONLY_UNKNOWN_STANDARD');
  return MINT_ONLY_PLATFORM_FEE_LAMPORTS[standard];
}
export function mintOnlyPlatformFeeSol(standard:MintOnlyStandard):number {
  return mintOnlyPlatformFeeLamports(standard)/1_000_000_000;
}
