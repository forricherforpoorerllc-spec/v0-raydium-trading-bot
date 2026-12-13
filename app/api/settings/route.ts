import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { loadUserSettings, saveUserSettings } from '@/lib/user-settings'
import { validateSettingValue, validateSettingsRecord } from '@/lib/settings-validation'

// Allowed settings keys (whitelist)
const ALLOWED_KEYS = [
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
  'BOT_MEMO', 'SLIPPAGE_PERCENT', 'maxLamports', 'maxRetries',
  'RENT_EXEMPT_FEE', 'TOKEN_TRANSFER_THRESHOLD',
  'MIN_POOL_LIQUIDITY_SOL',
  'PUMPSWAP_PRIORITY_FEE_SOL',
]

// GET /api/settings — read current user settings
export async function GET(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  const userId = getUserId(req)!

  const settings = loadUserSettings(userId)
  return NextResponse.json({ ok: true, data: settings })
}

// PUT /api/settings — update user settings
export async function PUT(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  const userId = getUserId(req)!

  try {
    const body = await req.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ ok: false, error: 'Settings object required' }, { status: 400 })
    }
    const next = { ...loadUserSettings(userId) }

    // Preserve the existing key allowlist, but fail loudly on malformed
    // provided values instead of silently persisting NaN/negative durations.
    for (const [key, value] of Object.entries(body)) {
      if (!ALLOWED_KEYS.includes(key)) continue
      if (typeof value !== 'string') {
        return NextResponse.json({ ok: false, error: key + ' must be a string' }, { status: 400 })
      }
      next[key] = validateSettingValue(key, value)
    }

    saveUserSettings(userId, validateSettingsRecord(next))
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Settings update failed' }, {
      status: err instanceof RangeError ? 400 : 500,
    })
  }
}
