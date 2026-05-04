import { NextRequest, NextResponse } from 'next/server'
import { UID_COOKIE, generateUserId } from '@/lib/user'

// ── Owner console path guard ──────────────────────────────────────────────────
// Set OWNER_CONSOLE_PATH in .env to a secret segment, e.g. "x7k2m9qr".
// Requests to /<secret> are internally rewritten to /admin-console.
// Direct requests to /admin-console return 404 — the page is only reachable
// via the secret path. If OWNER_CONSOLE_PATH is not set, the console is
// unreachable entirely (the secret path check never matches).
const ADMIN_PATH = process.env.OWNER_CONSOLE_PATH?.trim()
const CONSOLE_REAL = '/admin-console'

/**
 * Middleware — sets an anonymous uid cookie on every request if missing.
 * No login, no signup. Each browser gets a persistent random ID.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl

  // Block direct navigation to the real internal path
  if (pathname === CONSOLE_REAL || pathname.startsWith(CONSOLE_REAL + '/')) {
    // Allow if it's an internal Next.js rewrite (x-middleware-rewrite header won't be set yet,
    // but the original path header will differ). The simplest safe approach: always block
    // direct access to the real path — it's only accessible via the secret segment.
    return new NextResponse(null, { status: 404 })
  }

  // Rewrite secret path → real page
  if (ADMIN_PATH && (pathname === `/${ADMIN_PATH}` || pathname.startsWith(`/${ADMIN_PATH}/`))) {
    const url = req.nextUrl.clone()
    url.pathname = CONSOLE_REAL + pathname.slice(ADMIN_PATH.length + 1)
    return NextResponse.rewrite(url)
  }

  // ── Normal user cookie handling ───────────────────────────────────────────
  const existing = req.cookies.get(UID_COOKIE)?.value
  if (existing) return NextResponse.next()

  const res = NextResponse.next()
  res.cookies.set(UID_COOKIE, generateUserId(), {
    path: '/',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365 * 2, // 2 years
  })
  return res
}

export const config = {
  // Run on all pages and API routes
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
