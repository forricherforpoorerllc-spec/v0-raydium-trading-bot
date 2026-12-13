import type { SessionEvent } from './types'

/**
 * Fail-closed authorization for the event stream.
 *
 * The worker emits sessionId under event.data.sessionId, not event.sessionId.
 * Missing or malformed IDs must NEVER be broadcast to a global subscriber.
 * This also enforces the subscribed session ID, when one was requested.
 */
export function isOwnedSessionEvent(
  event: unknown,
  userId: string,
  checkOwnership: (sessionId: string, userId: string) => boolean,
  requestedSessionId?: string,
): event is SessionEvent {
  if (!event || typeof event !== 'object' || !userId) return false
  const data = (event as { data?: unknown }).data
  if (!data || typeof data !== 'object') return false
  const sessionId = (data as { sessionId?: unknown }).sessionId
  if (typeof sessionId !== 'string' || !sessionId.trim()) return false
  if (requestedSessionId && sessionId !== requestedSessionId) return false
  try {
    return checkOwnership(sessionId, userId) === true
  } catch {
    return false
  }
}
