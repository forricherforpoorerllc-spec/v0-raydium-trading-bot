/**
 * Anonymous session ownership is a bearer credential, not a caller-chosen uid.
 * Requests MUST present a valid HMAC-signed cookie from this service.
 *
 * Legacy raw 32-character uid values can be explicitly restored using the
 * recovery flow, but MUST NOT be accepted by ordinary money-moving APIs.
 */
import { createHmac, timingSafeEqual } from 'crypto'
import { NextRequest } from 'next/server'
import { UID_COOKIE, USER_ID_RE, COOKIE_TTL_SECONDS, generateUserId, getSessionAuthSecret } from './user-id'

export { UID_COOKIE, generateUserId }

function mac(secret: string, payload: string): string {
  return createHmac('sha256', secret).update('volume-session-cookie:' + payload).digest('hex')
}

export function signUserCookie(userId: string, issuedAt = Math.floor(Date.now() / 1000)): string {
  if (!USER_ID_RE.test(userId)) throw new Error('Invalid user identity')
  const secret = getSessionAuthSecret()
  if (!secret) throw new Error('SESSION_AUTH_SECRET must be configured with at least 32 bytes')
  if (!Number.isSafeInteger(issuedAt) || issuedAt <= 0) throw new Error('Invalid issued-at timestamp')
  const payload = `v1.${userId}.${issuedAt}`
  return `${payload}.${mac(secret, payload)}`
}

export function verifyUserCookie(value: string | undefined, now = Math.floor(Date.now() / 1000)): string | null {
  const secret = getSessionAuthSecret()
  if (!secret || !value) return null
  const match = /^v1\.([0-9a-f]{32})\.([0-9]{1,12})\.([0-9a-f]{64})$/.exec(value)
  if (!match) return null
  const [, userId, rawIssuedAt, received] = match
  const issuedAt = Number(rawIssuedAt)
  if (!Number.isSafeInteger(issuedAt) || issuedAt > now + 120 || now - issuedAt > COOKIE_TTL_SECONDS) return null
  const expected = Buffer.from(mac(secret, `v1.${userId}.${rawIssuedAt}`), 'hex')
  const actual = Buffer.from(received, 'hex')
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null
  return userId
}

export function getUserId(req: NextRequest): string | null {
  return verifyUserCookie(req.cookies.get(UID_COOKIE)?.value)
}
