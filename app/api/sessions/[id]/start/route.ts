import { NextRequest, NextResponse } from 'next/server'
import { getSessionManager } from '@/lib/session-manager'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const mgr = getSessionManager()

  // Read optional checkpoint from body
  let checkpoint: number | undefined
  try {
    const body = await req.json()
    if (body?.checkpoint != null) checkpoint = body.checkpoint
  } catch { /* no body is fine */ }

  const ok = await mgr.startSession(id, checkpoint)
  if (!ok) {
    return NextResponse.json({ ok: false, error: 'Cannot start session' }, { status: 400 })
  }
  return NextResponse.json({ ok: true })
}
