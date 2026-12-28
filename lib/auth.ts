/**
 * lib/auth.ts — request guard for API routes.
 *
 * Authentication is handled via the anonymous uid cookie that middleware.ts
 * sets automatically for every visitor. No passwords, no secrets, no config.
 *
 * Usage in a route handler:
 *   import { requireAuth } from '@/lib/auth'
 *   const authError = requireAuth(req)
 *   if (authError) return authError
 */

import { NextRequest, NextResponse } from 'next/server'
import { getUserId } from '@/lib/user'

/**
 * Returns a 401 NextResponse if the request has no valid user identity,
 * or null if the request is allowed to proceed.
 */
export function requireAuth(req: NextRequest): NextResponse | null {
  const userId = getUserId(req)
  if (!userId) {
    return NextResponse.json(
      { ok: false, error: 'Your session could not be verified. Refresh the page and try again. If you have a previous session, use Restore Access.' },
      { status: 401 },
    )
  }
  return null
}
