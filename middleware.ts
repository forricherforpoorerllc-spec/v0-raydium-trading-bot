import { NextRequest, NextResponse } from 'next/server'
import {
  UID_COOKIE, USER_ID_RE, COOKIE_TTL_SECONDS, generateUserId, getSessionAuthSecret,
} from '@/lib/user-id'

const ADMIN_PATH = process.env.OWNER_CONSOLE_PATH?.trim()
const CONSOLE_REAL = '/admin-console'
const encoder = new TextEncoder()

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'],
  )
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function signEdgeCookie(uid: string, secret: string): Promise<string> {
  const payload = `v1.${uid}.${Math.floor(Date.now() / 1000)}`
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode('volume-session-cookie:' + payload))
  return `${payload}.${toHex(signature)}`
}

async function verifyEdgeCookie(value: string, secret: string): Promise<{ uid: string; age: number } | null> {
  const match = /^v1\.([0-9a-f]{32})\.([0-9]{1,12})\.([0-9a-f]{64})$/.exec(value)
  if (!match) return null
  const [, uid, rawIssued, macHex] = match
  const issued = Number(rawIssued)
  const age = Math.floor(Date.now() / 1000) - issued
  if (!Number.isSafeInteger(issued) || age < -120 || age > COOKIE_TTL_SECONDS) return null
  const signature = Uint8Array.from(macHex.match(/.{2}/g)!, byte => parseInt(byte, 16))
  const valid = await crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret),
    signature,
    encoder.encode('volume-session-cookie:v1.' + uid + '.' + rawIssued),
  )
  return valid ? { uid, age } : null
}

function withSessionCookie(res: NextResponse, signedValue: string): NextResponse {
  res.cookies.set(UID_COOKIE, signedValue, {
    path: '/', httpOnly: true, secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax', maxAge: COOKIE_TTL_SECONDS,
  })
  return res
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl

  // Protect every state-changing API endpoint, not only the session routes.
  // Token, mint, freeze, metadata and account-recovery mutations have the same
  // cross-origin requirements as the custody endpoints. Internal server-to-
  // server jobs have no browser Origin/Sec-Fetch-Site header and remain valid.
  const sensitive = pathname.startsWith('/api/')
  if (sensitive && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.headers.get('origin')
    const fetchSite = req.headers.get('sec-fetch-site')
    // Next dev/reverse proxies may report an internal nextUrl.origin. Trust
    // only the browser-facing request Host when checking same-origin mutations.
    let sameOrigin = true
    if (origin) {
      try {
        const parsed = new URL(origin)
        const publicHost = req.headers.get('host')
        sameOrigin = (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
          parsed.host.toLowerCase() === (publicHost || req.nextUrl.host).toLowerCase()
      } catch { sameOrigin = false }
    }
    if (fetchSite === 'cross-site' || !sameOrigin) {
      return NextResponse.json({ ok: false, error: 'Cross-origin session mutation denied' }, { status: 403 })
    }
  }

  if (pathname === CONSOLE_REAL || pathname.startsWith(CONSOLE_REAL + '/')) {
    return new NextResponse(null, { status: 404 })
  }

  if (ADMIN_PATH && (pathname === `/${ADMIN_PATH}` || pathname.startsWith(`/${ADMIN_PATH}/`))) {
    const url = req.nextUrl.clone()
    url.pathname = CONSOLE_REAL + pathname.slice(ADMIN_PATH.length + 1)
    return NextResponse.rewrite(url)
  }

  const secret = getSessionAuthSecret()
  if (!secret) {
    // Do not silently mint unsigned session credentials.
    // Session APIs will reject requests until the server secret is provisioned.
    return NextResponse.next()
  }

  const existing = req.cookies.get(UID_COOKIE)?.value || ''
  const verified = existing ? await verifyEdgeCookie(existing, secret) : null
  if (verified) {
    // Renew the browser session only after proving ownership of its signature.
    if (verified.age < COOKIE_TTL_SECONDS * 2 / 3) return NextResponse.next()
    return withSessionCookie(NextResponse.next(), await signEdgeCookie(verified.uid, secret))
  }

  // Existing unsigned identities are NOT promoted automatically. Their owner
  // must use explicit recovery with the original high-entropy recovery code.
  if (USER_ID_RE.test(existing)) return NextResponse.next()

  return withSessionCookie(NextResponse.next(), await signEdgeCookie(generateUserId(), secret))
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
