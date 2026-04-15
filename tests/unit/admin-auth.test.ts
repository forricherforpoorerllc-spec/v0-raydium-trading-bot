/**
 * tests/unit/admin-auth.test.ts
 *
 * Unit tests for lib/admin-auth.ts — the token gate that protects every
 * admin API route.  Tests are self-contained: they inline the core logic
 * (same pattern as crypto.test.ts) to avoid importing Next.js types into Jest.
 *
 * Covers:
 *  - checkAdminToken: truthy / falsy / missing env cases
 *  - safeCompare: timing-safe equality, length mismatch, empty strings
 *  - requireAdminToken: 503 when env not set, 401 on wrong token, null on valid
 */

import * as crypto from 'crypto'

// ── Inline reimplementation — mirrors lib/admin-auth.ts exactly ─────────────

function safeCompare(a: string, b: string): boolean {
  try {
    const ab = Buffer.from(a, 'utf8')
    const bb = Buffer.from(b, 'utf8')
    if (ab.length !== bb.length) {
      crypto.timingSafeEqual(ab, ab) // still run to prevent timing leaks
      return false
    }
    return crypto.timingSafeEqual(ab, bb)
  } catch {
    return false
  }
}

function checkAdminToken(token: string, envToken: string | undefined): boolean {
  const expected = envToken?.trim() || null
  if (!expected) return false
  return safeCompare(token, expected)
}

type MockResult = { status: number; body: Record<string, unknown> }

function requireAdminToken(
  headerToken: string | null,
  envToken: string | undefined,
): MockResult | null {
  const expected = envToken?.trim() || null
  if (!expected) {
    return { status: 503, body: { ok: false, error: 'Admin console not configured' } }
  }
  if (!safeCompare(headerToken ?? '', expected)) {
    return { status: 401, body: { ok: false, error: 'Unauthorized' } }
  }
  return null
}

// ── safeCompare ──────────────────────────────────────────────────────────────

describe('safeCompare', () => {
  test('returns true for identical strings', () => {
    expect(safeCompare('abc123', 'abc123')).toBe(true)
  })

  test('returns false for different strings of equal length', () => {
    expect(safeCompare('abc123', 'xyz999')).toBe(false)
  })

  test('returns false when strings differ in length', () => {
    expect(safeCompare('short', 'muchlonger')).toBe(false)
  })

  test('returns false for empty vs non-empty', () => {
    expect(safeCompare('', 'token')).toBe(false)
  })

  test('returns true for two empty strings', () => {
    expect(safeCompare('', '')).toBe(true)
  })

  test('returns false for case mismatch', () => {
    expect(safeCompare('AdminToken', 'admintoken')).toBe(false)
  })

  test('does not throw for very long strings', () => {
    const long = crypto.randomBytes(1024).toString('hex')
    expect(() => safeCompare(long, long + 'x')).not.toThrow()
  })

  test('returns true for a 64-char hex token matching itself', () => {
    const tok = crypto.randomBytes(32).toString('hex')
    expect(safeCompare(tok, tok)).toBe(true)
  })
})

// ── checkAdminToken ──────────────────────────────────────────────────────────

describe('checkAdminToken', () => {
  test('returns false when ADMIN_TOKEN env var is not set', () => {
    expect(checkAdminToken('any-token', undefined)).toBe(false)
  })

  test('returns false when ADMIN_TOKEN env var is empty string', () => {
    expect(checkAdminToken('any-token', '')).toBe(false)
  })

  test('returns false when ADMIN_TOKEN is only whitespace', () => {
    expect(checkAdminToken('any-token', '   ')).toBe(false)
  })

  test('returns true when provided token exactly matches env', () => {
    const secret = 'super-secret-token-abc123'
    expect(checkAdminToken(secret, secret)).toBe(true)
  })

  test('returns false for an empty token against a real env value', () => {
    expect(checkAdminToken('', 'real-token')).toBe(false)
  })

  test('returns false when token is a prefix of the env value', () => {
    expect(checkAdminToken('real', 'real-token')).toBe(false)
  })

  test('returns false when token has extra trailing chars', () => {
    const secret = 'real-token'
    expect(checkAdminToken(secret + '-extra', secret)).toBe(false)
  })

  test('trims whitespace from the env value before comparing', () => {
    // env value has surrounding spaces — still must match the clean token
    expect(checkAdminToken('clean-token', '  clean-token  ')).toBe(true)
  })

  test('is case-sensitive', () => {
    expect(checkAdminToken('TOKEN', 'token')).toBe(false)
    expect(checkAdminToken('token', 'token')).toBe(true)
  })
})

// ── requireAdminToken ────────────────────────────────────────────────────────

describe('requireAdminToken', () => {
  const VALID_TOKEN = 'test-admin-token-xyz-987654'

  test('returns 503 when ADMIN_TOKEN env not set', () => {
    const result = requireAdminToken('any-token', undefined)
    expect(result).not.toBeNull()
    expect(result!.status).toBe(503)
    expect(result!.body.ok).toBe(false)
  })

  test('returns 503 when ADMIN_TOKEN env is empty string', () => {
    const result = requireAdminToken('any-token', '')
    expect(result).not.toBeNull()
    expect(result!.status).toBe(503)
  })

  test('returns 401 when no X-Admin-Token header provided', () => {
    const result = requireAdminToken(null, VALID_TOKEN)
    expect(result).not.toBeNull()
    expect(result!.status).toBe(401)
    expect(result!.body.ok).toBe(false)
  })

  test('returns 401 when wrong token provided', () => {
    const result = requireAdminToken('wrong-token', VALID_TOKEN)
    expect(result).not.toBeNull()
    expect(result!.status).toBe(401)
  })

  test('returns 401 when token is empty string', () => {
    const result = requireAdminToken('', VALID_TOKEN)
    expect(result).not.toBeNull()
    expect(result!.status).toBe(401)
  })

  test('returns null (authorised) when correct token provided', () => {
    const result = requireAdminToken(VALID_TOKEN, VALID_TOKEN)
    expect(result).toBeNull()
  })

  test('401 body does not leak the expected token value', () => {
    const result = requireAdminToken('bad', VALID_TOKEN)
    const bodyStr = JSON.stringify(result!.body)
    expect(bodyStr).not.toContain(VALID_TOKEN)
  })

  test('503 body does not leak internal state', () => {
    const result = requireAdminToken('any', undefined)
    const bodyStr = JSON.stringify(result!.body)
    // Should contain a user-friendly message, not a stack trace
    expect(bodyStr).not.toContain('Error:')
    expect(bodyStr).not.toContain('undefined')
  })
})
