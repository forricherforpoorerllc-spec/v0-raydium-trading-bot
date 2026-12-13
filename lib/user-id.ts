/** Shared identity constants, safe for Edge middleware and Node API routes. */
export const UID_COOKIE = 'uid'
export const USER_ID_RE = /^[0-9a-f]{32}$/
export const COOKIE_TTL_SECONDS = 60 * 60 * 24 * 30

export function generateUserId(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes).map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** An independently provisioned secret is required for session ownership. */
export function getSessionAuthSecret(): string | null {
  const secret = process.env.SESSION_AUTH_SECRET
  return secret && new TextEncoder().encode(secret).length >= 32 ? secret : null
}
