import { NextRequest } from 'next/server'
import { getSessionManager } from '@/lib/session-manager'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'

// GET /api/sessions/events — SSE stream for all session events
export async function GET(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  const sessionId = req.nextUrl.searchParams.get('session') || undefined
  const userId = getUserId(req)
  if (!userId) {
    return new Response('User identity required', { status: 401 })
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    start(controller) {
      const mgr = getSessionManager()

      const send = (event: any) => {
        try {
          const payload = `data: ${JSON.stringify(event)}\n\n`
          controller.enqueue(encoder.encode(payload))
        } catch {
          // stream closed
        }
      }

      // Always filter by ownership
      const filteredSend = (event: any) => {
        if (event.sessionId && !mgr.checkOwnership(event.sessionId, userId)) return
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

      // Subscribe — specific session checks ownership first
      if (sessionId && !mgr.checkOwnership(sessionId, userId)) {
        clearInterval(heartbeat)
        controller.close()
        return
      }
      const unsubscribe = sessionId
        ? mgr.events.on(sessionId, send)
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
