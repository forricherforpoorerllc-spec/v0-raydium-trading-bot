/** Server-side configuration checks. These validate the intended settings;
 * they do not adjust the trading strategy's default values or timing.
 */
type NumericRule = { min: number; max: number; integer?: boolean }
const NUMERIC_RULES: Record<string, NumericRule> = {
  buyDuration: { min: 1, max: 86_400_000, integer: true },
  sellDuration: { min: 1, max: 86_400_000, integer: true },
  loopInterval: { min: 1, max: 86_400_000, integer: true },
  minPercentage: { min: 0, max: 100, integer: true },
  maxPercentage: { min: 0, max: 100, integer: true },
  minSellPercentage: { min: 0, max: 100, integer: true },
  maxSellPercentage: { min: 0, max: 100, integer: true },
  DIST_JITTER_PERCENT: { min: 0, max: 100, integer: true },
  LAP_DURATION_JITTER_PERCENT: { min: 0, max: 100, integer: true },
  DUST_HOLDER_PERCENT: { min: 0, max: 100 },
  DUST_RETAIN_PERCENT: { min: 0, max: 100 },
  poolSearchMaxRetries: { min: 1, max: 100, integer: true },
  poolSearchRetryInterval: { min: 1, max: 3_600_000, integer: true },
  COLD_WALLET_MIN_KEEP_SOL: { min: 0, max: 1_000_000 },
  COLD_WALLET_SWEEP_EVERY_N_LAPS: { min: 0, max: 1_000_000, integer: true },
  SIM_TOKEN_PRICE_SOL: { min: Number.MIN_VALUE, max: 1_000_000 },
  SLIPPAGE_PERCENT: { min: 0, max: 100 },
  maxLamports: { min: 0, max: 1_000_000_000, integer: true },
  maxRetries: { min: 0, max: 1_000, integer: true },
  RENT_EXEMPT_FEE: { min: 0, max: 1_000_000_000, integer: true },
  TOKEN_TRANSFER_THRESHOLD: { min: 0, max: Number.MAX_SAFE_INTEGER, integer: true },
  MIN_POOL_LIQUIDITY_SOL: { min: 0, max: 1_000_000_000 },
  PUMPSWAP_PRIORITY_FEE_SOL: { min: 0, max: 1 },
}

export function validateSettingValue(key: string, input: string): string {
  if (typeof input !== 'string') throw new RangeError(key + ' must be a string')
  const value = input.replace(/[\r\n\0]/g, '').trim()
  if (value.length > 2048) throw new RangeError(key + ' is too long')
  const rule = NUMERIC_RULES[key]
  if (rule) {
    // Number(''), parseInt('5abc') and parseFloat('NaN') have unsafe or
    // misleading behavior; accept only the entire finite numeric literal.
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) {
      throw new RangeError(key + ' must be a finite nonnegative number')
    }
    const number = Number(value)
    if (!Number.isFinite(number) || number < rule.min || number > rule.max ||
        (rule.integer && !Number.isSafeInteger(number))) {
      throw new RangeError(key + ' is outside the supported range')
    }
    return value
  }
  if (key === 'ALERT_TYPES') {
    // These are the exact four notification checkboxes exposed by Settings.
    // Empty means explicitly disable every category.
    if (value !== '') {
      const parts = value.split(',')
      const valid = new Set(['crash', 'whale', 'pnl', 'status'])
      if (parts.some(v => !valid.has(v)) || new Set(parts).size !== parts.length) {
        throw new RangeError('ALERT_TYPES contains an unsupported notification category')
      }
    }
    return value
  }
  if (key === 'SLIPPAGE_MODE' && !['auto','manual'].includes(value)) {
    throw new RangeError('SLIPPAGE_MODE must be auto or manual')
  }
  if (key === 'JITO_ENABLED' && value !== 'true' && value !== 'false') {
    throw new RangeError('JITO_ENABLED must be true or false')
  }
  if (key === 'LOG_LEVEL' && !['debug', 'info', 'warn', 'error'].includes(value)) {
    throw new RangeError('LOG_LEVEL must be debug, info, warn or error')
  }
  if (key === 'COLD_WALLET_ADDRESS' && value && !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) {
    throw new RangeError('COLD_WALLET_ADDRESS must be a valid-looking Solana address')
  }
  if (key === 'ALERT_WEBHOOK_URL' && value) {
    let parsed: URL
    try { parsed = new URL(value) } catch { throw new RangeError('ALERT_WEBHOOK_URL is not a valid URL') }
    if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
      throw new RangeError('ALERT_WEBHOOK_URL must be an HTTPS endpoint without embedded credentials')
    }
  }
  return value
}

export function validateSettingsRecord(settings: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(settings)) {
    result[key] = validateSettingValue(key, value)
  }
  if (result.SLIPPAGE_MODE==='manual' &&
      (result.SLIPPAGE_PERCENT===undefined ||
       Number(result.SLIPPAGE_PERCENT)<0.1 || Number(result.SLIPPAGE_PERCENT)>6)) {
    throw new RangeError('Manual slippage must be between 0.1% and 6%')
  }
  for (const [minKey, maxKey] of [
    ['minPercentage', 'maxPercentage'],
    ['minSellPercentage', 'maxSellPercentage'],
  ]) {
    if (result[minKey] !== undefined && result[maxKey] !== undefined &&
        Number(result[minKey]) > Number(result[maxKey])) {
      throw new RangeError(minKey + ' cannot exceed ' + maxKey)
    }
  }
  return result
}
