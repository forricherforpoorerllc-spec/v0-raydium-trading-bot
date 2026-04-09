import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'

const ENV_PATH = path.join(process.cwd(), '.env')

function parseEnvFile(): Record<string, string> {
  if (!fs.existsSync(ENV_PATH)) return {}
  const lines = fs.readFileSync(ENV_PATH, 'utf-8').split('\n')
  const env: Record<string, string> = {}
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx === -1) continue
    const key = trimmed.slice(0, eqIdx).trim()
    let val = trimmed.slice(eqIdx + 1).trim()
    // Strip surrounding quotes
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    env[key] = val
  }
  return env
}

// Allowed settings keys (whitelist)
const ALLOWED_KEYS = [
  // Connection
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
  'SLIPPAGE_PERCENT', 'maxLamports', 'maxRetries',
  'RENT_EXEMPT_FEE', 'TOKEN_TRANSFER_THRESHOLD',
  'MIN_POOL_LIQUIDITY_SOL', 'SESSION_DIR',
]

// GET /api/settings — read current .env settings
export async function GET() {
  const env = parseEnvFile()
  const settings: Record<string, string> = {}
  for (const key of ALLOWED_KEYS) {
    if (env[key] !== undefined) settings[key] = env[key]
  }
  return NextResponse.json({ ok: true, data: settings })
}

// PUT /api/settings — update .env settings
export async function PUT(req: NextRequest) {
  try {
    const body = await req.json()
    const current = parseEnvFile()

    // Only update allowed keys
    for (const [key, value] of Object.entries(body)) {
      if (ALLOWED_KEYS.includes(key) && typeof value === 'string') {
        current[key] = value
      }
    }

    // Write back
    const content = Object.entries(current)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n')
    fs.writeFileSync(ENV_PATH, content + '\n')

    return NextResponse.json({ ok: true })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
