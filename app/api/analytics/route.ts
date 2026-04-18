import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth'
import { getAnalyticsSummary, projectEarnings } from '@/lib/analytics'

/**
 * GET /api/analytics
 * Returns revenue analytics — summary, 30-day buckets, and
 * two projection tables (variable sessions-per-day × SOL-per-session).
 * Requires user auth cookie.
 */
export async function GET(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  const summary = getAnalyticsSummary()

  // Build projection matrix: 1–20 sessions/day × 1, 2, 5, 10 SOL each
  const projectionMatrix = [1, 2, 5, 10, 20].map(spd => ({
    sessionsPerDay: spd,
    scenarios: [1, 2, 5, 10].map(sol => ({
      solPerSession: sol,
      ...projectEarnings(sol, spd),
    })),
  }))

  return NextResponse.json({
    ok: true,
    data: {
      summary,
      projectionMatrix,
      feeRateBps: 150,
      feeRatePct: 1.5,
    },
  })
}
