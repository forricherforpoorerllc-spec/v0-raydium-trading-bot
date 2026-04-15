/**
 * lib/user.ts — anonymous user identity from cookie.
 *
 * Every visitor gets a random `uid` cookie set by middleware.ts.
 * API routes call getUserId(req) to scope data per user.
 */

import { NextRequest } from 'next/server'

export const UID_COOKIE = 'uid'

/** Generate a new anonymous user ID (Web Crypto — works in Edge + Node) */
export function generateUserId(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Extract userId from the request cookie. Returns null if missing. */
export function getUserId(req: NextRequest): string | null {
  return req.cookies.get(UID_COOKIE)?.value || null
}
