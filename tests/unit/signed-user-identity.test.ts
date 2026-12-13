import { NextRequest } from 'next/server'
import { getUserId, signUserCookie } from '../../lib/user'

const USER = '0123456789abcdef0123456789abcdef'
const OTHER = 'fedcba9876543210fedcba9876543210'

describe('signed session identity', () => {
  const initial = process.env.SESSION_AUTH_SECRET
  beforeEach(() => { process.env.SESSION_AUTH_SECRET = 'test-only-32-byte-secret-not-for-production!' })
  afterAll(() => { if (initial === undefined) delete process.env.SESSION_AUTH_SECRET; else process.env.SESSION_AUTH_SECRET = initial })

  const request = (cookie: string) => new NextRequest('https://example.com/api/sessions', {
    headers: { cookie: 'uid=' + cookie },
  })

  it('accepts a correctly signed identity', () => {
    expect(getUserId(request(signUserCookie(USER)))).toBe(USER)
  })
  it('rejects an arbitrary, unsigned identity string', () => {
    expect(getUserId(request(USER))).toBeNull()
  })
  it('rejects tampering with another user ID', () => {
    const signed = signUserCookie(USER)
    expect(getUserId(request(signed.replace(USER, OTHER)))).toBeNull()
  })
  it('rejects missing, invalid and too-short secrets', () => {
    delete process.env.SESSION_AUTH_SECRET
    expect(getUserId(request('uid'))).toBeNull()
    expect(() => signUserCookie(USER)).toThrow('SESSION_AUTH_SECRET')
    process.env.SESSION_AUTH_SECRET = 'short'
    expect(getUserId(request('uid'))).toBeNull()
  })
  it('rejects expired and future tokens', () => {
    const old = signUserCookie(USER, Math.floor(Date.now() / 1000) - 31 * 24 * 60 * 60)
    expect(getUserId(request(old))).toBeNull()
    const future = signUserCookie(USER, Math.floor(Date.now() / 1000) + 1000)
    expect(getUserId(request(future))).toBeNull()
  })
})
