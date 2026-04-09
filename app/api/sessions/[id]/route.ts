import { NextRequest, NextResponse } from 'next/server'
import { getSessionManager } from '@/lib/session-manager'

// GET /api/sessions/:id — get session detail
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    const mgr = getSessionManager()
    const session = await mgr.getSession(id)

    if (!session) {
      return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
    }

    return NextResponse.json({ ok: true, data: session })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message || 'Failed to load session' }, { status: 500 })
  }
}
