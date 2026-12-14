import { NextRequest, NextResponse } from 'next/server'
import { UID_COOKIE, getUserId, signUserCookie } from '@/lib/user'
import { COOKIE_TTL_SECONDS, getSessionAuthSecret } from '@/lib/user-id'
import * as fs from 'fs'
import * as path from 'path'

const UID_RE = /^[0-9a-f]{32}$/

function hasPersistedIdentity(uid: string): boolean {
  const usersDir = process.env.USER_SETTINGS_DIR || path.join(process.cwd(), 'data', 'users')
  const recoveryDir = process.env.RECOVERY_DIR || path.join(process.cwd(), 'data', '.wallet-recovery')
  const sessionDir = process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')

  const settingsPath = path.join(usersDir, `${uid}.json`)
  if (fs.existsSync(settingsPath)) return true

  const recoveryPath = path.join(recoveryDir, `${uid}.csv`)
  if (fs.existsSync(recoveryPath)) return true

  if (!fs.existsSync(sessionDir)) return false
  try {
    const sessionFiles = fs.readdirSync(sessionDir).filter((f) => f.endsWith('_session.json'))
    for (const file of sessionFiles) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(sessionDir, file), 'utf-8'))
        if (raw?.userId === uid) return true
      } catch {
        // ignore malformed session files
      }
    }
  } catch {
    // ignore unreadable session dir
  }

  return false
}

// GET /api/recover — return the current uid so the client can show it to the user
// for backup. The cookie is httpOnly, so the browser can't read it directly.
export async function GET(req: NextRequest) {
  const uid = getUserId(req)
  if (!uid) return NextResponse.json({ ok: false, error: 'No identity' }, { status: 401 })
  return NextResponse.json({ ok: true, uid }, { headers: { 'Cache-Control': 'no-store' } })
}

// POST /api/recover  body: { uid: string }
// Restores a previously-saved uid by re-setting the cookie. The user pastes
// in the recovery code they previously saved (e.g. after clearing cookies or
// switching browsers).
export async function POST(req: NextRequest) {
  let body: unknown = {}
  try { body = await req.json() } catch { /* missing body is invalid below */ }
  if(!body || typeof body!=='object'||Array.isArray(body))
    return NextResponse.json({ok:false,error:'Invalid recovery request'},{status:400})

  const supplied=(body as {uid?:unknown}).uid
  const candidate = (typeof supplied === 'string' ? supplied : '').trim().toLowerCase()
  // uid is exactly 32 hex chars (16 random bytes — see lib/user.ts generateUserId)
  if (!UID_RE.test(candidate)) {
    return NextResponse.json({ ok: false, error: 'Invalid recovery code format' }, { status: 400 })
  }

  const currentUid = getUserId(req)
  const rawCookie = req.cookies.get(UID_COOKIE)?.value || ''
  const legacyUid = UID_RE.test(rawCookie) ? rawCookie : null
  if ((currentUid && currentUid !== candidate) ||
      (legacyUid && legacyUid !== candidate)) {
    return NextResponse.json(
      { ok: false, error: 'Cannot replace an active identity in-place. Clear browser cookies, then restore.' },
      { status: 409 },
    )
  }

  if (!hasPersistedIdentity(candidate)) {
    return NextResponse.json({ ok: false, error: 'Recovery code not recognized on this server' }, { status: 404 })
  }

  if (!getSessionAuthSecret()) {
    return NextResponse.json({ ok: false, error: 'Secure session authentication is not configured' }, { status: 503 })
  }
  // A successful recovery exchanges the 128-bit legacy bearer recovery code
  // for a server-signed cookie. Ordinary APIs reject unsigned raw codes.
  const res = NextResponse.json({ ok: true, uid: candidate }, { headers: { 'Cache-Control': 'no-store' } })
  res.cookies.set(UID_COOKIE, signUserCookie(candidate), {
    path: '/',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: COOKIE_TTL_SECONDS,
  })
  return res
}
