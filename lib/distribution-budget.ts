/**
 * Shared, integer-lamport funding preflight for the existing session APIs.
 * Both /api/wallet/preflight and /api/sessions/:id/wallets MUST use this.
 * This is budget accounting only; it does not change trading parameters.
 */
export const WALLET_DISTRIBUTION_FEE_BUFFER_LAMPORTS = 10_000
export const TOKEN_ATA_RESERVE_PER_WALLET_LAMPORTS = 3_000_000

export interface DistributionBudgetInput {
  requestedLamports: number
  walletCount: number
  feeBps: number
  includeTokenAtaReserve: boolean
}

export interface DistributionBudget {
  requestedLamports: number
  feeLamports: number
  txFeeBufferLamports: number
  tokenAtaReserveLamports: number
  requiredLamports: number
}

export function calculateDistributionBudget(input: DistributionBudgetInput): DistributionBudget {
  const { requestedLamports, walletCount, feeBps, includeTokenAtaReserve } = input
  if (!Number.isSafeInteger(requestedLamports) || requestedLamports <= 0) {
    throw new RangeError('requestedLamports must be a positive, safe integer')
  }
  if (!Number.isSafeInteger(walletCount) || walletCount < 1 || walletCount > 100) {
    throw new RangeError('walletCount must be an integer between 1 and 100')
  }
  if (!Number.isSafeInteger(feeBps) || feeBps < 0 || feeBps > 10_000) {
    throw new RangeError('PLATFORM_FEE_BPS must be an integer between 0 and 10000')
  }
  if (typeof includeTokenAtaReserve !== 'boolean') {
    throw new RangeError('includeTokenAtaReserve must be boolean')
  }

  // Computing fee with bigint prevents loss of integer precision while
  // preserving the existing floor-rounding behavior (no fee-rate change).
  const feeLamports = Number(
    (BigInt(requestedLamports) * BigInt(feeBps)) / 10_000n,
  )
  const txFeeBufferLamports = WALLET_DISTRIBUTION_FEE_BUFFER_LAMPORTS * (walletCount + 1)
  const tokenAtaReserveLamports = includeTokenAtaReserve
    ? TOKEN_ATA_RESERVE_PER_WALLET_LAMPORTS * walletCount
    : 0
  const requiredLamports = requestedLamports + feeLamports + txFeeBufferLamports + tokenAtaReserveLamports
  if (!Number.isSafeInteger(requiredLamports)) {
    throw new RangeError('Distribution funding budget exceeds safe lamports')
  }
  return { requestedLamports, feeLamports, txFeeBufferLamports, tokenAtaReserveLamports, requiredLamports }
}

/** Same floor conversion used by the existing custody distribution handler. */
export function requestedSolToLamports(sol: number, lamportsPerSol = 1_000_000_000): number {
  if (typeof sol !== 'number' || !Number.isFinite(sol) || sol <= 0) {
    throw new RangeError('solToDistribute must be a positive finite SOL amount')
  }
  const lamports = Math.floor(sol * lamportsPerSol)
  if (!Number.isSafeInteger(lamports) || lamports <= 0) {
    throw new RangeError('solToDistribute must yield a positive safe lamport amount')
  }
  return lamports
}
