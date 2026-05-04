/**
 * lib/admin-auth.ts — simple token gate for owner/operator API routes.
 *
 * Set OWNER_TOKEN in .env to a long random secret, e.g.:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 *
 * Every admin API route calls requireAdminToken(req).
 * The UI sends the token via the X-Owner-Token header.
 * The token is never exposed in the URL or response body.
 */

import { NextRequest, NextResponse } from 'next/server'
import * as crypto from 'crypto'

function getAdminToken(): string | null {
  return process.env.OWNER_TOKEN?.trim() || null
}

/**
 * Timing-safe comparison — prevents timing attacks on the secret.
 */
function safeCompare(a: string, b: string): boolean {
  try {
    const ab = Buffer.from(a, 'utf8')
    const bb = Buffer.from(b, 'utf8')
    if (ab.length !== bb.length) {
      // Still run timingSafeEqual on equal-length buffers to avoid timing leaks
      crypto.timingSafeEqual(ab, ab)
      return false
    }
    return crypto.timingSafeEqual(ab, bb)
  } catch {
    return false
  }
}

/**
 * Returns a 401 NextResponse if the request does not carry a valid admin token,
 * or null if the request is authorised.
 */
export function requireAdminToken(req: NextRequest): NextResponse | null {
  const expected = getAdminToken()
  if (!expected) {
    // OWNER_TOKEN not configured — owner console is disabled
    return NextResponse.json({ ok: false, error: 'Admin console not configured' }, { status: 503 })
  }

  const provided = req.headers.get('x-owner-token') ?? ''
  if (!safeCompare(provided, expected)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
  }

  return null
}

/** Returns true if OWNER_TOKEN is set and matches the provided value. */
export function checkAdminToken(token: string): boolean {
  const expected = getAdminToken()
  if (!expected) return false
  return safeCompare(token, expected)
}
