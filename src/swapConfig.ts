import 'dotenv/config';

if (!process.env.RPC_URL) {
  if (process.env.DRY_RUN === 'true') {
    // DRY_RUN mode: fall back to public Solana endpoint for pool discovery / balance seeding
    process.env.RPC_URL = 'https://api.mainnet-beta.solana.com';
  } else {
    throw new Error(
      'RPC_URL is not set. Create src/.env and add RPC_URL=https://your-rpc-endpoint.\n' +
      'Get a free endpoint at https://helius.dev, https://quicknode.com, or https://alchemy.com'
    );
  }
}

export const swapConfig = {
  // ── RPC ──────────────────────────────────────────────────────────────────
  // Primary endpoint. Required. Bot will throw on startup if missing.
  RPC_URL: process.env.RPC_URL,
  // Optional fallbacks — tried in order when the primary fails or times out.
  // Get free endpoints at helius.dev, quicknode.com, or alchemy.com.
  // Match the RPC_URL_2 / RPC_URL_3 naming used in the Render manifest,
  // while honoring the original runtime-specific aliases when provided.
  RPC_URL_FALLBACK_1: process.env.RPC_URL_FALLBACK_1 || process.env.RPC_URL_2 || '',
  RPC_URL_FALLBACK_2: process.env.RPC_URL_FALLBACK_2 || process.env.RPC_URL_3 || '',

  // ── Raydium pool program IDs (all three active pool types) ───────────────
  WSOL_ADDRESS: 'So11111111111111111111111111111111111111112',
  RAYDIUM_AMM_V4:  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8',
  RAYDIUM_CLMM:    'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK',
  RAYDIUM_CPMM:    'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',

  // ── Swap ─────────────────────────────────────────────────────────────────
  // SLIPPAGE_PERCENT can be overridden by user settings (key: 'SLIPPAGE_PERCENT')
  SLIPPAGE_PERCENT: parseFloat(process.env.SLIPPAGE_PERCENT || '5'),
  initialAmount: 0.00001,     // Legacy compatibility setting; startup pool lookup is READ ONLY (no seed buy)
  // TOKEN_TRANSFER_THRESHOLD can be overridden by user settings (key: 'TOKEN_TRANSFER_THRESHOLD')
  TOKEN_TRANSFER_THRESHOLD: parseInt(process.env.TOKEN_TRANSFER_THRESHOLD || '0', 10),

  // ── Retries ──────────────────────────────────────────────────────────────
  // All retry params can be overridden by user settings via same key names
  poolSearchMaxRetries: parseInt(process.env.poolSearchMaxRetries || '10', 10),
  poolSearchRetryInterval: parseInt(process.env.poolSearchRetryInterval || '2000', 10),
  retryInterval: 1000,
  maxRetries: parseInt(process.env.maxRetries || '15', 10),

  // ── Fees / compute budget ─────────────────────────────────────────────────
  // RENT_EXEMPT_FEE can be overridden by user settings (key: 'RENT_EXEMPT_FEE')
  RENT_EXEMPT_FEE: parseInt(process.env.RENT_EXEMPT_FEE || '900000', 10),
  // maxLamports can be overridden by user settings (key: 'maxLamports')
  maxLamports: parseInt(process.env.maxLamports || '50000', 10),       // microLamports priority fee per compute unit

  // ── Trading durations ─────────────────────────────────────────────────────
  TRADE_DURATION_VOLUME: 1_200_000_000, // effectively unlimited (ms)
  TRADE_DURATION_MAKER: parseInt(process.env.TRADE_DURATION_MAKER_MS || '90000', 10),   // ~90 s maker lap — maximises fee collection
  TRADE_DURATION_HOLDER: parseInt(process.env.TRADE_DURATION_HOLDER_MS || '90000', 10), // ~90 s holder lap
  RENT_EXEMPT_SWAP_FEE: 0.002, // SOL to keep per wallet as fee buffer (~2 priority txs)

  // INCREASE_HOLDERS sell phase is intentionally short — just 1-2 sell transactions per lap.
  // With a ~8 s window and 4 s between sell iterations, max 2 sells happen before collect.
  // At maxSellPercentage=80: min remaining = 0.2² = 4% of position → 2% of that = dust ✓
  HOLDER_SELL_DURATION_MS: parseInt(process.env.HOLDER_SELL_DURATION_MS || '8000', 10),

  // ── Buy/sell percentages ──────────────────────────────────────────────────────
  // All percentage settings can be overridden by user settings saved via /api/settings.
  // The subprocess receives these as env vars via buildSubprocessEnv() in lib/user-settings.ts.
  minPercentage: parseInt(process.env.minPercentage || '5', 10),
  maxPercentage: parseInt(process.env.maxPercentage || '15', 10),
  minSellPercentage: parseInt(process.env.minSellPercentage || '50', 10),
  maxSellPercentage: parseInt(process.env.maxSellPercentage || '80', 10),  // wallets always retain ≥20% of position per sell tx
  // buyDuration/sellDuration/loopInterval accept either the camelCase user-settings key
  // OR the legacy UPPER_SNAKE env var for backward compat with direct .env configuration.
  buyDuration: parseInt(process.env.buyDuration || process.env.BUY_DURATION_MS || '40000', 10),    // ms per buy phase
  sellDuration: parseInt(process.env.sellDuration || process.env.SELL_DURATION_MS || '20000', 10),  // ms per sell phase
  loopInterval: parseInt(process.env.loopInterval || process.env.LOOP_INTERVAL_MS || '8000', 10),
  SESSION_DIR: process.env.SESSION_DIR || './sessions',

  // ── Dry-run / simulation ──────────────────────────────────────────────────
  // Set DRY_RUN=true in .env to run the full bot logic without sending any
  // transactions. Balances are seeded from real on-chain values once, then
  // tracked in-memory. All timing, lap cycling, and session logic runs as-is.
  DRY_RUN: process.env.DRY_RUN === 'true',

  // Simulated SOL-per-token price used to calculate buy/sell outputs in dry-run.
  // Set this to a value close to the real token price at the time of testing.
  // e.g. if 1 SOL buys 1,000,000 tokens, set this to 0.000001
  SIM_TOKEN_PRICE_SOL: parseFloat(process.env.SIM_TOKEN_PRICE_SOL || '0.000001'),

  // ── Jito bundles ───────────────────────────────────────────────────────────
  // Every live BUY and SELL uses the approved unified Jupiter router and
  // finalized 50-bps fee settlement. Jito buys retain up to four independent
  // Metis Build transactions in ONE atomic bundle with ONE admin-funded tip.
  // Jito sells use the same router via its one-wallet Jito delivery.
  // JITO_ENABLED=false uses the normal unified quote/venue selection.
  JITO_ENABLED: process.env.JITO_ENABLED === 'true',

  // Jito block engine endpoint. Pick the region closest to your server:
  //   ny.mainnet, amsterdam.mainnet, frankfurt.mainnet, tokyo.mainnet, slc.mainnet
  JITO_BLOCK_ENGINE_URL: process.env.JITO_BLOCK_ENGINE_URL || 'https://ny.mainnet.block-engine.jito.wtf',

  // SOL tip per bundle in lamports. Jito silently drops bundles with no tip.
  // 10,000 lamports (~$0.001) is typically sufficient. Increase during high
  // network congestion if bundles are timing out.
  JITO_TIP_LAMPORTS: parseInt(process.env.JITO_TIP_LAMPORTS || '10000', 10),

  // ── PumpSwap (pump.fun AMM) ────────────────────────────────────────────────
  // pumpportal.fun is the standard transaction builder for both pump.fun bonding
  // curve and the graduated PumpSwap AMM. The local trading API documents
  // pool:"pump" as bonding-curve-only and pool:"auto" as automatic venue selection.
  // The transaction adapter verifies SOL-quoted on-chain market state first.
  //
  // You can self-host the transaction builder or replace this with a different
  // provider if pumpportal is unavailable.
  PUMPPORTAL_URL: process.env.PUMPPORTAL_URL || 'https://pumpportal.fun/api/trade-local',

  // SOL priority fee sent with each PumpSwap transaction.
  // 0.00005 SOL (50,000 lamports) is sufficient for most conditions.
  // Increase to 0.0001–0.0005 during high-volume launches for faster inclusion.
  PUMPSWAP_PRIORITY_FEE_SOL: parseFloat(process.env.PUMPSWAP_PRIORITY_FEE_SOL || '0.00005'),

  // ── Anti-fingerprint / stealth ─────────────────────────────────────────────
  // Randomize the SOL sent to each wallet at funding time ±DIST_JITTER_PERCENT%.
  // e.g. 25 = each wallet gets the even share ±25%; amounts are renormalized so
  // the total always equals exactly the amount collected from the previous lap.
  DIST_JITTER_PERCENT: parseInt(process.env.DIST_JITTER_PERCENT || '25', 10),

  // Jitter buy/sell phase durations ±LAP_DURATION_JITTER_PERCENT% each lap
  // so on-chain transaction clusters never repeat a mechanical fixed-length pattern.
  // e.g. 20 = buyDuration and sellDuration vary ±20% from the configured values.
  LAP_DURATION_JITTER_PERCENT: parseInt(process.env.LAP_DURATION_JITTER_PERCENT || '20', 10),

  // Leave tokens in a random subset of wallets at lap end so they remain as
  // on-chain holders. SOL is still fully collected from these wallets.
  // Value = % of wallets selected for dust retention: 0 = disabled, 10 = ~10%.
  DUST_HOLDER_PERCENT: parseFloat(process.env.DUST_HOLDER_PERCENT || '0'),

  // % of each selected dust-holder wallet's token balance to retain on-chain.
  // Example: 5 = keep 5% of tokens in each selected wallet, sweep the other 95%
  // back to admin at the end of the lap.
  DUST_RETAIN_PERCENT: parseFloat(process.env.DUST_RETAIN_PERCENT || '5'),

  // INCREASE_HOLDERS strategy: % of each trading wallet's token balance retained
  // on-chain permanently at lap end. Set deliberately small (2%) so the admin
  // recovers ~98% of token value as SOL, keeping the strategy self-sustaining
  // over many laps. The 2% dust is enough for DexScreener/Birdeye to count the
  // wallet as a live holder indefinitely.
  HOLDER_DUST_RETAIN_PERCENT: parseFloat(process.env.HOLDER_DUST_RETAIN_PERCENT || '2'),

  // ── Alert webhooks ─────────────────────────────────────────────────────────
  // Discord or Telegram webhook URL for real-time alerts (crash, whale, P&L).
  // Leave empty to disable.
  ALERT_WEBHOOK_URL: process.env.ALERT_WEBHOOK_URL || '',

  // ── Cold wallet auto-sweep ─────────────────────────────────────────────────
  // Auto-transfer SOL to this address at configurable intervals.
  // Leave empty to disable.
  COLD_WALLET_ADDRESS: process.env.COLD_WALLET_ADDRESS || '',
  // Min SOL to keep in admin wallet before sweeping. Excess is sent to cold wallet.
  COLD_WALLET_MIN_KEEP_SOL: parseFloat(process.env.COLD_WALLET_MIN_KEEP_SOL || '0.5'),
  // Sweep every N laps (0 = disabled)
  COLD_WALLET_SWEEP_EVERY_N_LAPS: parseInt(process.env.COLD_WALLET_SWEEP_EVERY_N_LAPS || '0', 10),

  // ── Liquidity guard ────────────────────────────────────────────────────────
  // Skip swap if pool reserves are below this SOL threshold.
  // Protects against rug pulls and drained pools. 0 = disabled.
  MIN_POOL_LIQUIDITY_SOL: parseFloat(process.env.MIN_POOL_LIQUIDITY_SOL || '0'),

  // ── Session encryption ─────────────────────────────────────────────────────
  // AES-256 key for encrypting private keys in session files.
  // Generate with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  // Leave empty to store sessions in plaintext (not recommended for production).
  SESSION_ENCRYPTION_KEY: process.env.SESSION_ENCRYPTION_KEY || '',

  // ── Logging ────────────────────────────────────────────────────────────────
  // Log level: 'debug' | 'info' | 'warn' | 'error'. Default: 'info'
  LOG_LEVEL: (process.env.LOG_LEVEL || 'info') as 'debug' | 'info' | 'warn' | 'error',
  // Directory for structured log files. Empty = console only.
  LOG_DIR: process.env.LOG_DIR || '',

  // ── Network optimisation reserve ────────────────────────────────────────
  // A small portion of each SOL distribution is reserved to cover RPC
  // infrastructure, transaction relay costs, and ongoing maintenance.
  // Deducted transparently before funds are allocated to trading wallets.
  PLATFORM_FEE_WALLET: process.env.PLATFORM_FEE_WALLET || '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s',
  PLATFORM_FEE_BPS: parseInt(process.env.PLATFORM_FEE_BPS || '150', 10), // existing 1.5% SOL distribution charge; 50 bps accrued separately per finalized swap
  LAUNCH_PLATFORM_FEE_SOL: parseFloat(process.env.LAUNCH_PLATFORM_FEE_SOL || '0.05'), // flat fee per token launch
};

