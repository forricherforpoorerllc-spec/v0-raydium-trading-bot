import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { loadUserSettings, saveUserSettings } from '@/lib/user-settings'
import { validateSettingValue, validateSettingsRecord } from '@/lib/settings-validation'

import { ALLOWED_KEYS } from '@/lib/allowed-user-settings'

// GET /api/settings — read current user settings
export async function GET(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  const userId = getUserId(req)!

  try {
    const settings=loadUserSettings(userId)
    // The UI must match the actual trading subprocess default. A saved user
    // opt-out always wins, even when the operator enables Jito globally.
    const effective={...settings,
      JITO_ENABLED:settings.JITO_ENABLED ??
        (process.env.JITO_ENABLED==='true'?'true':'false'),
    }
    return NextResponse.json({ok:true,data:effective},{
      headers:{'Cache-Control':'no-store'},
    })
  } catch {
    // Damaged or inaccessible persisted settings must not silently become
    // defaults or leak filesystem paths in a browser-visible response.
    return NextResponse.json({
      ok:false,error:'Saved settings cannot be verified; restore the persisted record.',
    },{status:503,headers:{'Cache-Control':'no-store'}})
  }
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
