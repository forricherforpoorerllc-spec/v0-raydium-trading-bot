import { NextRequest, NextResponse } from 'next/server'
import { checkAdminToken } from '@/lib/admin-auth'

// POST /api/admin/auth
// Body: { token: string }
// Returns 200 ok:true on success, 401 on failure.
// The client stores the token in sessionStorage and sends it as X-Owner-Token on every subsequent request.
export async function POST(req: NextRequest) {
  try {
    const { token } = await req.json()
    if (!token || typeof token !== 'string') {
      return NextResponse.json({ ok: false, error: 'token required' }, { status: 400 })
    }
    if (!checkAdminToken(token)) {
      // Simulate a small delay to slow brute-force attempts
      await new Promise(r => setTimeout(r, 500))
      return NextResponse.json({ ok: false, error: 'Invalid token' }, { status: 401 })
    }
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ ok: false, error: 'Bad request' }, { status: 400 })
  }
}
