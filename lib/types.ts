// ─── Shared types between API routes and frontend ────────────────────────────

export type SessionStatus = 'idle' | 'starting' | 'running' | 'paused' | 'stopping' | 'completed' | 'error'
export type Strategy = 'INCREASE_MAKERS_VOLUME' | 'INCREASE_VOLUME_ONLY' | 'INCREASE_HOLDERS'
export type SwapDirection = 'buy' | 'sell'

export interface TokenInfo {
  name: string
  symbol: string
  address: string
  price: string
  volume24h: string
  priceChange24h: string
  buys24h: number
  sells24h: number
  imageUrl?: string
}

export interface PoolInfo {
  poolId: string
  poolType: 'AMM' | 'CLMM' | 'CPMM' | 'PumpSwap' | 'LaunchLab'
  pumpStage?: 'bonding-curve' | 'graduated'
  baseMint: string
  quoteMint: string
  lpMint?: string
}

export interface WalletInfo {
  number: number
  address: string
  privateKey?: string // only included in server-side, never sent to client
  role: 'admin' | 'trading' | 'archived' | 'holder'
  generationTimestamp?: string
}

export interface WalletBalance extends WalletInfo {
  sol: number
  tokens: number
  tokenSymbol: string
  txCount: number
}

export interface SessionSummary {
  id: string
  fileName: string
  token: string
  symbol: string
  tokenAddress: string
  strategy: Strategy
  status: SessionStatus
  walletCount: number
  lap: number
  buys: number
  sells: number
  totalVolumeSol: number
  adminWallet: string
  startedAt: string
  timestamp: string
}

export interface SessionDetail extends SessionSummary {
  autoTopUp?: {
    enabled: boolean; maxSessionSol: number; targetWalletSol: number
    refillBelowSol: number; refillToSol: number
    reservedSol: number; fundedSol: number; unresolvedCount: number
    lastSuccess: FundingEvent | null; lastIssue: FundingEvent | null
  }
  poolInfo: PoolInfo | null
  wallets: WalletInfo[]
  elapsedTradingMs?: number
  clockAsOfMs?: number
  clockRunning?: boolean
  currentProgress?: { stage: 'trading' | 'collecting'; lap: number } | null
  lastCompletedLap?: { lap: number; totalSolCollected: number; totalTokensCollected: number; ts: number } | null
}

export interface SwapEvent {
  type: SwapDirection
  wallet: number
  amount: string
  token: string
  tx: string
  ts: number
  sessionId: string
}

export interface LapEvent {
  lap: number
  lapPnlSol: number | null
  sessionPnlSol: number | null
  totalSolCollected: number
  totalTokensCollected: number
  sessionId: string
  ts: number
}

export interface FundingEvent {
  kind: 'refilled' | 'admin_low' | 'limit' | 'verifying'
  wallet: number
  amountSol?: number
  signature?: string
  message: string
  ts: number
}
export interface SessionEvent {
  kind: 'swap' | 'lap' | 'status' | 'error' | 'pnl' | 'progress' | 'funding'
  data: SwapEvent | LapEvent | { status: SessionStatus; sessionId: string } |
    { message: string; sessionId: string } |
    { stage: 'trading' | 'collecting'; lap: number; sessionId: string } | FundingEvent
  ts: number
}

export interface BotSettings {
  rpcUrl: string
  rpcUrlFallback1: string
  rpcUrlFallback2: string
  slippagePercent: number
  minBuyPct: number
  maxBuyPct: number
  minSellPct: number
  maxSellPct: number
  buyDuration: number
  sellDuration: number
  loopInterval: number
  maxRetries: number
  maxLamports: number
  poolSearchMaxRetries: number
  poolSearchRetryInterval: number
  rentExemptFee: number
  tokenTransferThreshold: number
  sessionDir: string
  jitoEnabled: boolean
  jitoBlockEngineUrl: string
  jitoTipLamports: number
  distJitterPercent: number
  lapDurationJitterPercent: number
  dustHolderPercent: number
  dustRetainPercent: number
  coldWalletAddress: string
  coldWalletMinKeepSol: number
  coldWalletSweepEveryNLaps: number
  alertWebhookUrl: string
  dryRun: boolean
  logLevel: string
  logDir: string
  sessionEncryptionKey: string
  minPoolLiquiditySol: number
}

export interface CreateSessionRequest {
  tokenAddress: string
  tokenName: string
  tokenSymbol: string
  strategy: Strategy
  walletCount: number
  adminKeyMode: 'generate' | 'import'
  adminPrivateKey?: string
  tradingWallets?: Array<{
    number: number
    address: string
    privateKey: string
    generationTimestamp?: string
    platformProof?: string
  }>
  solToDistribute: number
  distributeTokens?: boolean
  residualCustodyAccepted?: boolean
  temporaryRecoveryAccepted?: boolean
  adminWalletGeneratedForSession?: boolean
  adminWalletProof?: string
  poolInfo: PoolInfo | null
}

export interface ApiResponse<T = unknown> {
  ok: boolean
  data?: T
  error?: string
}
