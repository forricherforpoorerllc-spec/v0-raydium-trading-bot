import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { getSessionManager } from '@/lib/session-manager'
import { getAutoTopUpView, setAutoTopUpSettings } from '@/lib/auto-top-up-state'

export const runtime = 'nodejs'
type Context = { params: Promise<{ id: string }> }
async function owned(req: NextRequest, context: Context) {
  const err = requireAuth(req)
  if (err) return { error: err }
  const { id } = await context.params
  const userId = getUserId(req)
  if (!userId)
    return { error: NextResponse.json({ ok: false, error: 'User identity required' }, { status: 401 }) }
  const mgr = getSessionManager()
  if (!mgr.checkOwnership(id, userId))
    return { error: NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 }) }
  return { id: id.replace(/_session\.json$/, ''), mgr }
}
export async function GET(req: NextRequest, context: Context) {
  const result = await owned(req, context)
  if (result.error) return result.error
  try {
    return NextResponse.json({ ok: true, data: getAutoTopUpView(result.id!) },
      { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ ok: false, error: 'Auto Top-Up status is unavailable' }, { status: 503 })
  }
}
export async function POST(req: NextRequest, context: Context) {
  const result = await owned(req, context)
  if (result.error) return result.error
  try {
    const body: unknown = await req.json()
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return NextResponse.json({ ok: false, error: 'Invalid Auto Top-Up settings' }, { status: 400 })
    const input = body as { enabled?: unknown; maxSessionSol?: unknown }
    if (typeof input.enabled !== 'boolean' ||
        typeof input.maxSessionSol !== 'number' ||
        !Number.isFinite(input.maxSessionSol) ||
        input.maxSessionSol <= 0 || input.maxSessionSol > 1000)
      return NextResponse.json({ ok: false,
        error: 'Set a valid Auto Top-Up session limit (0–1000 SOL)' }, { status: 400 })
    const session = await result.mgr!.getSession(result.id!)
    if (!session || !['idle', 'starting', 'running', 'paused'].includes(session.status))
      return NextResponse.json({ ok: false, error: 'Session is no longer adjustable' }, { status: 409 })
    if (input.enabled && getAutoTopUpView(result.id!).targetWalletSol <= 0)
      return NextResponse.json({ ok: false,
        error: 'This session has no verified wallet funding allocation' }, { status: 409 })
    setAutoTopUpSettings(result.id!, {
      enabled: input.enabled, maxSessionSol: input.maxSessionSol,
    })
    return NextResponse.json({ ok: true, data: getAutoTopUpView(result.id!) },
      { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ ok: false, error: 'Could not update Auto Top-Up settings' },
      { status: 503 })
  }
}
