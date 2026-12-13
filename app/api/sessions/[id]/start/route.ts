import { NextRequest, NextResponse } from 'next/server'
import { getSessionManager, SessionLimitError } from '@/lib/session-manager'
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

    // A checkpoint is a persisted integer lap number, never an arbitrary
    // browser-supplied number/string. Empty bodies retain prior semantics.
    let checkpoint: number | undefined
    let body:unknown
    try { body=await req.json() }
    catch { body=undefined }
    if(body!==undefined){
      if(!body || typeof body!=='object' || Array.isArray(body))
        return NextResponse.json({ok:false,error:'Invalid start request'},{status:400})
      const supplied=(body as {checkpoint?:unknown}).checkpoint
      if(supplied!==undefined && supplied!==null){
        if(typeof supplied!=='number'||!Number.isSafeInteger(supplied)||
           supplied<0||supplied>1_000_000)
          return NextResponse.json({ok:false,error:'Invalid checkpoint'},{status:400})
        checkpoint=supplied
      }
    }

    const ok = await mgr.startSession(id, checkpoint)
    if (!ok) {
      return NextResponse.json({ ok: false, error: 'Cannot start session' }, { status: 400 })
    }
    // 202 acknowledges a spawned worker request, NOT a ready trading worker.
    // A verified running event follows only after wallet and journal checks.
    return NextResponse.json({ ok: true, data: { status: 'starting', ready: false } }, { status: 202 })
  } catch (e: any) {
    if (e instanceof SessionLimitError) {
      return NextResponse.json({ ok: false, error: e.message }, { status: 429 })
    }
    return NextResponse.json({ ok: false, error: e.message || 'Failed to start session' }, { status: 500 })
  }
}
