import { NextRequest, NextResponse } from 'next/server'
import { requireAdminToken } from '@/lib/admin-auth'
import { getAnalyticsSummary, projectEarnings } from '@/lib/analytics'

/**
 * GET /api/analytics
 * Returns operator revenue analytics — summary, 30-day buckets, and
 * projection tables. Requires owner token (X-Owner-Token header).
 * This endpoint exposes business-sensitive fee data and must never be
 * accessible to regular users.
 */
export async function GET(req: NextRequest) {
  const authErr = requireAdminToken(req)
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
