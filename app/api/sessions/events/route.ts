import { NextRequest } from 'next/server'
import { getSessionManager } from '@/lib/session-manager'

// GET /api/sessions/events — SSE stream for all session events
export async function GET(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get('session') || undefined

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

      // Send heartbeat
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': heartbeat\n\n'))
        } catch {
          clearInterval(heartbeat)
        }
      }, 15000)

      // Subscribe
      const unsubscribe = sessionId
        ? mgr.events.on(sessionId, send)
        : mgr.events.onAll(send)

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
