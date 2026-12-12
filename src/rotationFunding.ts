/**
 * Exact-lamport wallet-funding plans shared by next-lap preflight and
 * distribution. Validation happens before any funds or tokens can move.
 *
 * Funds aren't a guarantee of tradability: token ATA rent and priority fees
 * can vary. Keep a conservative separate admin reserve and verify final
 * on-chain balances for every wallet before token redistribution.
 */
export const MIN_FUNDED_WALLET_LAMPORTS = 2_000_000; // 0.002 SOL
export const ADMIN_RESERVE_LAMPORTS = 5_000_000;
export const PER_WALLET_ATA_RESERVE_LAMPORTS = 4_000_000;
export const PER_TRANSFER_FEE_MARGIN_LAMPORTS = 50_000;

function safeLamports(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('ROTATION_INVALID_' + name + ': expected nonnegative safe integer lamports');
  }
}
function safeWalletCount(walletCount: number): void {
  if (!Number.isSafeInteger(walletCount) || walletCount < 1 || walletCount > 500) {
    throw new Error('ROTATION_INVALID_WALLET_COUNT');
  }
}
function platformFee(totalLamports: number, feeBps: number): number {
  safeLamports(totalLamports,'TOTAL_LAMPORTS');
  if (!Number.isSafeInteger(feeBps) || feeBps < 0 || feeBps >= 10_000) {
    throw new Error('ROTATION_INVALID_FEE_BPS');
  }
  return Number(BigInt(totalLamports) * BigInt(feeBps) / 10_000n);
}

export interface RotationFundingPlan {
  grossLamports: number;
  platformFeeLamports: number;
  distributableLamports: number;
  reserveLamports: number;
  walletCount: number;
}

/** Only call this when no swap/custody transaction remains unresolved. */
export function planNextLapFunding(input: {
  adminBalanceLamports: number;
  collectedLamports: number;
  walletCount: number;
  feeBps: number;
  needsTokenAccounts: boolean;
}): RotationFundingPlan {
  const {adminBalanceLamports,collectedLamports,walletCount,feeBps,needsTokenAccounts} = input;
  safeLamports(adminBalanceLamports,'ADMIN_BALANCE');
  safeLamports(collectedLamports,'COLLECTED_BALANCE');
  safeWalletCount(walletCount);
  if (typeof needsTokenAccounts !== 'boolean') throw new Error('ROTATION_INVALID_TOKEN_ACCOUNT_RESERVE');

  // ATA rent remains at admin until the token distribution creates ATAs.
  // Include one additional fee margin for potential platform fee submission.
  const reserveLamports = ADMIN_RESERVE_LAMPORTS
    + (needsTokenAccounts ? walletCount * PER_WALLET_ATA_RESERVE_LAMPORTS : 0)
    + (walletCount + 1) * PER_TRANSFER_FEE_MARGIN_LAMPORTS;
  const grossLamports = Math.max(0,Math.min(collectedLamports,adminBalanceLamports-reserveLamports));
  const platformFeeLamports = platformFee(grossLamports,feeBps);
  const distributableLamports = grossLamports-platformFeeLamports;
  if (distributableLamports < walletCount*MIN_FUNDED_WALLET_LAMPORTS) {
    throw new Error('ROTATION_UNFUNDABLE: collected/admin SOL cannot fund every wallet and reserve token account rent and network fees');
  }
  return {grossLamports,platformFeeLamports,distributableLamports,reserveLamports,walletCount};
}

export interface ExactSolDistributionPlan {
  grossLamports: number;
  feeLamports: number;
  amountLamports: number[];
  distributableLamports: number;
}

/**
 * Allocate EVERY recipient >= minLamports or reject the entire funding plan.
 * Never silently omit a wallet and call partial funding success.
 */
export function planExactSolDistribution(input: {
  grossLamports: number;
  walletCount: number;
  feeBps: number;
  jitterPercent: number;
  minLamports?: number;
  random?: () => number;
}): ExactSolDistributionPlan {
  const {grossLamports,walletCount,feeBps,jitterPercent} = input;
  safeLamports(grossLamports,'TOTAL_LAMPORTS');
  safeWalletCount(walletCount);
  const minLamports=input.minLamports??MIN_FUNDED_WALLET_LAMPORTS;
  safeLamports(minLamports,'MINIMUM_LAMPORTS');
  if (!Number.isFinite(jitterPercent) || jitterPercent < 0 || jitterPercent > 99) {
    throw new Error('ROTATION_INVALID_JITTER');
  }
  const feeLamports=platformFee(grossLamports,feeBps);
  const distributableLamports=grossLamports-feeLamports;
  if(distributableLamports < walletCount*minLamports) {
    throw new Error('ROTATION_UNFUNDABLE: every recipient must receive the minimum SOL');
  }
  const random=input.random??Math.random;
  const weights=Array.from({length:walletCount},()=>{
    const draw=random();
    if(!Number.isFinite(draw)||draw<0||draw>=1)throw new Error('ROTATION_INVALID_RANDOM_DRAW');
    return 1+(2*draw-1)*jitterPercent/100;
  });
  const sumWeights=weights.reduce((a,b)=>a+b,0);
  const extra=distributableLamports-walletCount*minLamports;
  const amounts=Array.from({length:walletCount},()=>minLamports);
  let assigned=0;
  for(let i=0;i<walletCount;i++){
    const share=i===walletCount-1?extra-assigned:Math.floor(extra*(weights[i]/sumWeights));
    if(!Number.isSafeInteger(share)||share<0)throw new Error('ROTATION_INVALID_ALLOCATION');
    amounts[i]+=share;
    assigned+=share;
  }
  if(amounts.reduce((a,b)=>a+b,0)!==distributableLamports ||
     amounts.some(x=>!Number.isSafeInteger(x)||x<minLamports)) {
    throw new Error('ROTATION_LAMPORT_CONSERVATION_FAILED');
  }
  return {grossLamports,feeLamports,amountLamports:amounts,distributableLamports};
}
