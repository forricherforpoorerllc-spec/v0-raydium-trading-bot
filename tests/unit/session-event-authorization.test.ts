import { isOwnedSessionEvent } from '../../lib/session-event-authorization'

const ownerBySession: Record<string, string> = {
  'session-A': 'alice',
  'session-B': 'bob',
}
const checkOwnership = (id: string, userId: string) => ownerBySession[id] === userId
const event = (id: string) => ({
  kind: 'swap',
  data: { sessionId: id, tx: 'signature', type: 'buy', amount: '1', wallet: 1, token: 'SOL', ts: 123 },
  ts: 123,
})

describe('global and session-scoped event ownership', () => {
  test('forwards only events owned by the authenticated subscriber', () => {
    expect(isOwnedSessionEvent(event('session-A'), 'alice', checkOwnership)).toBe(true)
    expect(isOwnedSessionEvent(event('session-B'), 'alice', checkOwnership)).toBe(false)
    expect(isOwnedSessionEvent(event('session-A'), 'bob', checkOwnership)).toBe(false)
    expect(isOwnedSessionEvent(event('session-B'), 'bob', checkOwnership)).toBe(true)
  })
  test('does not let an event for a second session through a session-scoped stream', () => {
    expect(isOwnedSessionEvent(event('session-B'), 'alice', checkOwnership, 'session-A')).toBe(false)
    expect(isOwnedSessionEvent(event('session-A'), 'alice', checkOwnership, 'session-A')).toBe(true)
  })
  test('rejects missing, top-level-only, malformed and unknown IDs', () => {
    expect(isOwnedSessionEvent({ ...event('session-A'), data: { message: 'error' } }, 'alice', checkOwnership)).toBe(false)
    expect(isOwnedSessionEvent({ ...event('session-A'), sessionId: 'session-A', data: {} }, 'alice', checkOwnership)).toBe(false)
    expect(isOwnedSessionEvent({ ...event('session-A'), data: { sessionId: null } }, 'alice', checkOwnership)).toBe(false)
    expect(isOwnedSessionEvent(event('unknown'), 'alice', checkOwnership)).toBe(false)
    expect(isOwnedSessionEvent(null, 'alice', checkOwnership)).toBe(false)
  })
  test('rejects an ownership lookup that throws', () => {
    expect(isOwnedSessionEvent(event('session-A'), 'alice', () => { throw Error('disk unavailable') })).toBe(false)
  })
})
