import { NextRequest, NextResponse } from 'next/server'
import { UID_COOKIE } from '@/lib/user'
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
  const uid = req.cookies.get(UID_COOKIE)?.value || null
  if (!uid) return NextResponse.json({ ok: false, error: 'No identity' }, { status: 401 })
  return NextResponse.json({ ok: true, uid })
}

// POST /api/recover  body: { uid: string }
// Restores a previously-saved uid by re-setting the cookie. The user pastes
// in the recovery code they previously saved (e.g. after clearing cookies or
// switching browsers).
export async function POST(req: NextRequest) {
  let body: { uid?: string } = {}
  try { body = await req.json() } catch { /* empty */ }

  const candidate = (body.uid || '').trim().toLowerCase()
  // uid is exactly 32 hex chars (16 random bytes — see lib/user.ts generateUserId)
  if (!UID_RE.test(candidate)) {
    return NextResponse.json({ ok: false, error: 'Invalid recovery code format' }, { status: 400 })
  }

  const currentUid = (req.cookies.get(UID_COOKIE)?.value || '').trim().toLowerCase()
  if (currentUid && currentUid !== candidate) {
    return NextResponse.json(
      { ok: false, error: 'Cannot replace an active identity in-place. Clear browser cookies, then restore.' },
      { status: 409 },
    )
  }

  if (!hasPersistedIdentity(candidate)) {
    return NextResponse.json({ ok: false, error: 'Recovery code not recognized on this server' }, { status: 404 })
  }

  const res = NextResponse.json({ ok: true, uid: candidate })
  res.cookies.set(UID_COOKIE, candidate, {
    path: '/',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365 * 2, // 2 years
  })
  return res
}
