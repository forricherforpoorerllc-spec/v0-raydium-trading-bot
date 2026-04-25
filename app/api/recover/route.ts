import { NextRequest, NextResponse } from 'next/server'
import { UID_COOKIE } from '@/lib/user'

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
  if (!/^[0-9a-f]{32}$/.test(candidate)) {
    return NextResponse.json({ ok: false, error: 'Invalid recovery code format' }, { status: 400 })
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
