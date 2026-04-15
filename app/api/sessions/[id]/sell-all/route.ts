import { NextRequest, NextResponse } from 'next/server'
import { getSessionManager } from '@/lib/session-manager'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authErr = requireAuth(req)
  if (authErr) return authErr
  try {
    const { id } = await params
    const userId = getUserId(req)
    if (!userId) return NextResponse.json({ ok: false, error: 'User identity required' }, { status: 401 })
    const mgr = getSessionManager()
    if (!mgr.checkOwnership(id, userId)) {
      return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
    }
    const ok = await mgr.sellAllSession(id)
    if (!ok) {
      return NextResponse.json({ ok: false, error: 'Cannot execute sell-all' }, { status: 400 })
    }
    return NextResponse.json({ ok: true })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message || 'Sell-all failed' }, { status: 500 })
  }
}
