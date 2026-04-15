import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { loadUserSettings, saveUserSettings } from '@/lib/user-settings'

// Allowed settings keys (whitelist)
const ALLOWED_KEYS = [
  // Connection (user can bring their own RPC if they want)
  'RPC_URL', 'RPC_URL_FALLBACK_1', 'RPC_URL_FALLBACK_2',
  'JITO_ENABLED', 'JITO_TIP_LAMPORTS', 'JITO_BLOCK_ENGINE_URL',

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
  'DRY_RUN', 'SIM_TOKEN_PRICE_SOL',
  'LOG_LEVEL', 'LOG_DIR',
  'PUMPPORTAL_URL', 'PUMPSWAP_PRIORITY_FEE_SOL',

  // Additional runtime settings used by UI
  'BOT_MEMO', 'SLIPPAGE_PERCENT', 'maxLamports', 'maxRetries',
  'RENT_EXEMPT_FEE', 'TOKEN_TRANSFER_THRESHOLD',
  'MIN_POOL_LIQUIDITY_SOL',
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
    const current = loadUserSettings(userId)

    // Only update allowed keys
    for (const [key, value] of Object.entries(body)) {
      if (ALLOWED_KEYS.includes(key) && typeof value === 'string') {
        // Sanitize: strip newlines and control characters
        const safe = value.replace(/[\r\n\0]/g, '').trim()
        current[key] = safe
      }
    }

    saveUserSettings(userId, current)
    return NextResponse.json({ ok: true })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
