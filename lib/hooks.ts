'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import * as api from './api-client'
import type { SessionSummary, SessionDetail, SessionEvent } from './types'

// ─── useSessions ──────────────────────────────────────────────────────────
export function useSessions() {
  const [sessions, setSessions] = useState<SessionSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.listSessions()
      setSessions(res.data || [])
    } catch (e: any) {
      setError(e.message || 'Failed to load sessions')
    }
    setLoading(false)
  }, [])

  useEffect(() => { refresh() }, [refresh])

  return { sessions, loading, error, refresh }
}

// ─── useSession ───────────────────────────────────────────────────────────
export function useSession(id: string | null) {
  const [session, setSession] = useState<SessionDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      const res = await api.getSession(id)
      setSession(res.data || null)
    } catch (e: any) {
      setError(e.message || 'Failed to load session')
    }
    setLoading(false)
  }, [id])

  useEffect(() => { refresh() }, [refresh])

  return { session, loading, error, refresh }
}

// ─── useWalletBalances ────────────────────────────────────────────────────
export function useWalletBalances(sessionId: string | null) {
  const [balances, setBalances] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!sessionId) return
    setLoading(true)
    setError(null)
    try {
      const res = await api.getWalletBalances(sessionId)
      setBalances(res.data || [])
    } catch (e: any) {
      setError(e.message || 'Failed to load wallet balances')
    }
    setLoading(false)
  }, [sessionId])

  useEffect(() => { refresh() }, [refresh])

  return { balances, loading, error, refresh }
}

// ─── useSettings ──────────────────────────────────────────────────────────
export function useSettings() {
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api.getSettings().then(r => {
      setSettings(r.data || {})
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
) {
  const [connected, setConnected] = useState(false)
  const [events, setEvents] = useState<SessionEvent[]>([])
  const esRef = useRef<EventSource | null>(null)
  const onEventRef = useRef(onEvent)
  onEventRef.current = onEvent

  useEffect(() => {
    const url = sessionId
      ? `/api/sessions/events?session=${encodeURIComponent(sessionId)}`
      : '/api/sessions/events'

    const es = new EventSource(url)
    esRef.current = es

    es.onopen = () => setConnected(true)

    es.onmessage = (msg) => {
      try {
        const event: SessionEvent = JSON.parse(msg.data)
        setEvents(prev => [...prev.slice(-200), event])
        onEventRef.current?.(event)
      } catch { /* ignore parse errors */ }
    }

    es.onerror = () => setConnected(false)

    return () => {
      es.close()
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
