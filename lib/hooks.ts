'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import * as api from './api-client'
import type { SessionSummary, SessionDetail, SessionEvent } from './types'

/* ── Lightweight SWR cache ─────────────────────────────────────────────────
 * Module-level Map so data survives across page navigations.  When a hook
 * mounts it returns the cached value immediately (no loading flash), then
 * revalidates in the background.  Cache entries expire after `ttl` ms so
 * long-lived tabs still get fresh data.
 */
const _cache = new Map<string, { data: any; ts: number }>()
const CACHE_TTL = 8_000 // 8 s — short enough to stay fresh, long enough to stop flicker

function cacheGet<T>(key: string): T | undefined {
  const entry = _cache.get(key)
  if (!entry) return undefined
  return entry.data as T
}
function cacheSet(key: string, data: any) {
  _cache.set(key, { data, ts: Date.now() })
}
function cacheStale(key: string): boolean {
  const entry = _cache.get(key)
  if (!entry) return true
  return Date.now() - entry.ts > CACHE_TTL
}

// ─── useSessions ──────────────────────────────────────────────────────────
export function useSessions() {
  const [sessions, setSessions] = useState<SessionSummary[]>(cacheGet<SessionSummary[]>('sessions') ?? [])
  const [loading, setLoading] = useState(!_cache.has('sessions'))
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    // Only show loading spinner if we have no cached data at all
    if (!_cache.has('sessions')) setLoading(true)
    setError(null)
    try {
      const res = await api.listSessions()
      const data = res.data || []
      cacheSet('sessions', data)
      setSessions(data)
    } catch (e: any) {
      setError(e.message || 'Failed to load sessions')
    }
    setLoading(false)
  }, [])

  useEffect(() => { refresh() }, [refresh])

  // Poll every 30 s — keeps status badges current without hammering the API.
  // SSE (useEventStream) is the real-time source of truth; this is just a safety net.
  useEffect(() => {
    const interval = setInterval(refresh, 30_000)
    return () => clearInterval(interval)
  }, [refresh])

  return { sessions, loading, error, refresh }
}

// ─── useSession ───────────────────────────────────────────────────────────
export function useSession(id: string | null) {
  const cKey = `session:${id}`
  const [session, setSession] = useState<SessionDetail | null>(cacheGet<SessionDetail>(cKey) ?? null)
  const [loading, setLoading] = useState(!_cache.has(cKey))
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!id) return
    if (!_cache.has(cKey)) setLoading(true)
    setError(null)
    try {
      const res = await api.getSession(id)
      const data = res.data || null
      cacheSet(cKey, data)
      setSession(data)
    } catch (e: any) {
      setError(e.message || 'Failed to load session')
    }
    setLoading(false)
  }, [id, cKey])

  useEffect(() => { refresh() }, [refresh])

  return { session, loading, error, refresh }
}

// ─── useWalletBalances ────────────────────────────────────────────────────
export function useWalletBalances(sessionId: string | null) {
  const cKey = `wallets:${sessionId}`
  const [balances, setBalances] = useState<any[]>(cacheGet<any[]>(cKey) ?? [])
  const [balanceSession, setBalanceSession] = useState<string | null>(sessionId)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const currentSessionRef = useRef(sessionId)
  currentSessionRef.current = sessionId

  const refresh = useCallback(async () => {
    if (!sessionId) {
      setBalanceSession(null)
      setBalances([])
      setLoading(false)
      setError(null)
      return
    }
    // Clear the old session immediately, even if RPC cannot answer. Balances
    // for session A must never appear under session B's selected tab.
    const cached = cacheGet<any[]>(cKey)
    setBalanceSession(sessionId)
    setBalances(cached ?? [])
    setLoading(!cached)
    setError(null)
    try {
      const res = await api.getWalletBalances(sessionId)
      const data = res.data || []
      cacheSet(cKey, data)
      if (currentSessionRef.current === sessionId) setBalances(data)
    } catch (e: any) {
      if (currentSessionRef.current === sessionId) {
        setError(e.message || 'Failed to load wallet balances')
      }
    } finally {
      if (currentSessionRef.current === sessionId) setLoading(false)
    }
  }, [sessionId, cKey])

  useEffect(() => { void refresh() }, [refresh])

  const visibleBalances = balanceSession === sessionId
    ? balances : (sessionId ? cacheGet<any[]>(cKey) ?? [] : [])
  return {
    balances: visibleBalances,
    loading: balanceSession !== sessionId ? !!sessionId : loading,
    error: balanceSession !== sessionId ? null : error,
    refresh,
  }
}

// ─── useSettings ──────────────────────────────────────────────────────────
export function useSettings() {
  const [settings, setSettings] = useState<Record<string, string>>(cacheGet<Record<string, string>>('settings') ?? {})
  const [loading, setLoading] = useState(!_cache.has('settings'))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    // Serve cache immediately; only revalidate if stale
    if (_cache.has('settings') && !cacheStale('settings')) {
      setLoading(false)
      return
    }
    api.getSettings().then(r => {
      const data = r.data || {}
      cacheSet('settings', data)
      setSettings(data)
      setLoading(false)
    }).catch((e: any) => {
      setError(e.message || 'Failed to load settings')
      setLoading(false)
    })
  }, [])

  const save = useCallback(async (updated: Record<string, string>) => {
    setSaving(true)
    try {
      await api.updateSettings(updated)
      cacheSet('settings', updated)
      setSettings(updated)
      setError(null)
    } finally {
      setSaving(false)
    }
  }, [])

  return { settings, loading, error, saving, save, setSettings }
}

// ─── useEventStream ───────────────────────────────────────────────────────
export function useEventStream(
  sessionId?: string | null,
  onEvent?: (event: SessionEvent) => void,
  storeEvents = true,
) {
  const [connected, setConnected] = useState(false)
  const [events, setEvents] = useState<SessionEvent[]>([])
  const esRef = useRef<EventSource | null>(null)
  const onEventRef = useRef(onEvent)
  onEventRef.current = onEvent

  // Clear stale events when switching to a different session
  useEffect(() => {
    setEvents([])
  }, [sessionId])

  useEffect(() => {
    // null disables the stream; undefined subscribes to the owner-scoped feed.
    // Collapsed cards must not hold an SSE connection.
    if (sessionId === null) {
      setConnected(false)
      esRef.current = null
      return
    }
    const params = new URLSearchParams()
    if (sessionId) params.set('session', sessionId)
    const qs = params.toString()
    const url = qs ? `/api/sessions/events?${qs}` : '/api/sessions/events'

    let es: EventSource | null = null
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let reconnectDelay = 2_000
    let destroyed = false

    function connect() {
      if (destroyed) return
      es = new EventSource(url)
      esRef.current = es

      es.onopen = () => {
        setConnected(true)
        reconnectDelay = 2_000 // reset backoff on successful connect
      }

      es.onmessage = (msg) => {
        try {
          const event: SessionEvent = JSON.parse(msg.data)
          if (storeEvents) setEvents(prev => [...prev.slice(-200), event])
          onEventRef.current?.(event)
        } catch { /* ignore parse errors */ }
      }

      es.onerror = () => {
        setConnected(false)
        es?.close()
        es = null
        if (!destroyed) {
          reconnectTimer = setTimeout(() => {
            reconnectDelay = Math.min(reconnectDelay * 2, 30_000)
            connect()
          }, reconnectDelay)
        }
      }
    }

    connect()

    return () => {
      destroyed = true
      if (reconnectTimer) clearTimeout(reconnectTimer)
      es?.close()
      esRef.current = null
      setConnected(false)
    }
  }, [sessionId])

  const clearEvents = useCallback(() => setEvents([]), [])

  return { connected, events, clearEvents }
}

// ─── useTokenLookup ───────────────────────────────────────────────────────
export function useTokenLookup() {
  const [result, setResult] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const lookup = useCallback(async (address: string) => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.lookupToken(address)
      setResult(res.data)
    } catch (e: any) {
      setError(e.message)
      setResult(null)
    }
    setLoading(false)
  }, [])

  return { result, loading, error, lookup }
}

// ─── useAnalytics ──────────────────────────────────────────────────────────
export function useAnalytics() {
  const [data, setData] = useState<any>(cacheGet<any>('analytics') ?? null)
  const [loading, setLoading] = useState(!_cache.has('analytics'))

  useEffect(() => {
    if (_cache.has('analytics') && !cacheStale('analytics')) {
      setLoading(false)
      return
    }
    api.getAnalytics().then(r => {
      cacheSet('analytics', r.data)
      setData(r.data)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [])

  return { data, loading }
}
