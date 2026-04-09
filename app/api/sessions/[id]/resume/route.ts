import { NextRequest, NextResponse } from 'next/server'
import { getSessionManager } from '@/lib/session-manager'

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    const mgr = getSessionManager()
    const ok = await mgr.resumeSession(id)
    if (!ok) {
      return NextResponse.json({ ok: false, error: 'Cannot resume session' }, { status: 400 })
    }
    return NextResponse.json({ ok: true })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message || 'Resume failed' }, { status: 500 })
  }
}
