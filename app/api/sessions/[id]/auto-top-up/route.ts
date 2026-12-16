import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { getSessionManager } from '@/lib/session-manager'
import { getAutoTopUpSettings, getAutoTopUpView, setAutoTopUpSettings } from '@/lib/auto-top-up-state'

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
    const input = body as {
      enabled?: unknown; maxSessionSol?: unknown
      refillBelowSol?: unknown; refillToSol?: unknown
    }
    if (typeof input.enabled !== 'boolean' ||
        typeof input.maxSessionSol !== 'number' ||
        !Number.isFinite(input.maxSessionSol) ||
        input.maxSessionSol <= 0 || input.maxSessionSol > 1000)
      return NextResponse.json({ ok: false,
        error: 'Set a valid total Auto Top-Up refill budget (0–1000 SOL)' }, { status: 400 })
    const session = await result.mgr!.getSession(result.id!)
    if (!session || !['idle', 'starting', 'running', 'paused'].includes(session.status))
      return NextResponse.json({ ok: false, error: 'Session is no longer adjustable' }, { status: 409 })
    if (input.enabled && getAutoTopUpView(result.id!).targetWalletSol <= 0)
      return NextResponse.json({ ok: false,
        error: 'This session has no verified wallet funding allocation' }, { status: 409 })
    // Legacy clients may send only enabled and maxSessionSol. Preserve any
    // existing custom trigger/target instead of silently resetting them.
    const prior = getAutoTopUpSettings(result.id!)
    const customProvided = input.refillBelowSol !== undefined ||
      input.refillToSol !== undefined
    if (customProvided && (
      typeof input.refillBelowSol !== 'number' ||
      typeof input.refillToSol !== 'number'))
      return NextResponse.json({ ok: false,
        error: 'Set both refill trigger and refill target in SOL' }, { status: 400 })
    const refillBelowSol = customProvided ? input.refillBelowSol as number : prior.refillBelowSol
    const refillToSol = customProvided ? input.refillToSol as number : prior.refillToSol
    if (customProvided && (
      !Number.isFinite(refillBelowSol) || !Number.isFinite(refillToSol) ||
      refillBelowSol! < 0.00002 || refillToSol! < 0.03 ||
      refillToSol! > 1000 || refillBelowSol! >= refillToSol! - 0.016))
      return NextResponse.json({ ok: false,
        error: 'Refill target must be at least 0.03 SOL, and the trigger must be below the target minus the 0.016 SOL trading reserve' }, { status: 400 })
    setAutoTopUpSettings(result.id!, {
      enabled: input.enabled, maxSessionSol: input.maxSessionSol,
      ...(refillBelowSol === undefined ? {} : { refillBelowSol }),
      ...(refillToSol === undefined ? {} : { refillToSol }),
    })
    return NextResponse.json({ ok: true, data: getAutoTopUpView(result.id!) },
      { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ ok: false, error: 'Could not update Auto Top-Up settings' },
      { status: 503 })
  }
}
