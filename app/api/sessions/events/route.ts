import { NextRequest } from 'next/server'
import { getSessionManager } from '@/lib/session-manager'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { isOwnedSessionEvent } from '@/lib/session-event-authorization'

// GET /api/sessions/events — SSE stream for all session events
export async function GET(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  const sessionId = req.nextUrl.searchParams.get('session') || undefined
  const userId = getUserId(req)
  if (!userId) {
    return new Response('User identity required', { status: 401 })
  }

  const mgr = getSessionManager()
  // Reject unauthorized scoped subscriptions with an explicit HTTP response;
  // do not open a 200 stream that simply closes after connection.
  if (sessionId && !mgr.checkOwnership(sessionId, userId)) {
    return new Response('Session not found', { status: 404 })
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    start(controller) {
      const send = (event: any) => {
        try {
          const payload = `data: ${JSON.stringify(event)}\n\n`
          controller.enqueue(encoder.encode(payload))
        } catch {
          // stream closed
        }
      }

      // The canonical worker ID is event.data.sessionId (not event.sessionId).
      // Drop every event with missing or non-owned provenance, even in GLOBAL.
      const filteredSend = (event: unknown) => {
        if (!isOwnedSessionEvent(event, userId, (id, owner) => mgr.checkOwnership(id, owner), sessionId)) return
        send(event)
      }

      // Send heartbeat
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': heartbeat\n\n'))
        } catch {
          clearInterval(heartbeat)
        }
      }, 15000)

      const unsubscribe = sessionId
        ? mgr.events.on(sessionId, filteredSend)
        : mgr.events.onAll(filteredSend)

      // Cleanup when client disconnects
      req.signal.addEventListener('abort', () => {
        clearInterval(heartbeat)
        unsubscribe()
        try { controller.close() } catch { /* already closed */ }
      })
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  })
}
