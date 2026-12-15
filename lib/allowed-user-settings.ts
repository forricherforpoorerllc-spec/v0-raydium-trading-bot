// Allowed settings keys (whitelist)
export const ALLOWED_KEYS = [
  // Alerts
  'ALERT_WEBHOOK_URL', 'ALERT_TYPES',

  // Timing + trading ranges
  'buyDuration', 'sellDuration', 'loopInterval',
  'minPercentage', 'maxPercentage', 'minSellPercentage', 'maxSellPercentage',

  // Advanced sections
  'DIST_JITTER_PERCENT', 'LAP_DURATION_JITTER_PERCENT',
  'DUST_HOLDER_PERCENT', 'DUST_RETAIN_PERCENT',
  'poolSearchMaxRetries', 'poolSearchRetryInterval',
  'COLD_WALLET_ADDRESS', 'COLD_WALLET_MIN_KEEP_SOL', 'COLD_WALLET_SWEEP_EVERY_N_LAPS',

  // Simulation price (used in dry-run only, operator enables dry-run via .env)
  'SIM_TOKEN_PRICE_SOL',

  // Log verbosity only — not log path (path traversal risk)
  'LOG_LEVEL',

  // Additional runtime settings used by UI
  'BOT_MEMO', 'SLIPPAGE_MODE', 'SLIPPAGE_PERCENT', 'maxLamports', 'maxRetries',
  'RENT_EXEMPT_FEE', 'TOKEN_TRANSFER_THRESHOLD',
  'MIN_POOL_LIQUIDITY_SOL',
  'PUMPSWAP_PRIORITY_FEE_SOL',
  // Per-session delivery preference; active workers keep their original value.
  'JITO_ENABLED',
]


export const ALLOWED_USER_SETTING_KEYS = new Set<string>(ALLOWED_KEYS)
