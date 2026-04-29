import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import { getSessionManager } from '@/lib/session-manager'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'

function getSessionDir(): string {
  return process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')
}

// GET /api/sessions/:id — get session detail
export async function GET(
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

    const session = await mgr.getSession(id)
    if (!session) {
      return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
    }

    return NextResponse.json({ ok: true, data: session })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message || 'Failed to load session' }, { status: 500 })
  }
}

// DELETE /api/sessions/:id — remove session record from disk (no on-chain ops)
export async function DELETE(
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

    // Refuse deletion while the session process is running — orphaned processes
    // would continue trading with no session record to recover from.
    if (mgr.getStatus(id) === 'running') {
      return NextResponse.json(
        { ok: false, error: 'Stop the session before deleting it' },
        { status: 409 },
      )
    }

    const dir = getSessionDir()
    const fileName = id.endsWith('_session.json') ? id : `${id}_session.json`
    const filePath = path.join(dir, fileName)

    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }

    // Clean up any associated flag files
    const flagPath = path.join(dir, `${id}_sellall.flag`)
    if (fs.existsSync(flagPath)) {
      try { fs.unlinkSync(flagPath) } catch { /* ignore */ }
    }

    return NextResponse.json({ ok: true })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message || 'Failed to delete session' }, { status: 500 })
  }
}
