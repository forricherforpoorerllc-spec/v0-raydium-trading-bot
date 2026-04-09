'use client'

import type { ApiResponse } from '@/lib/types'

const BASE = ''

async function apiFetch<T>(
  path: string,
  opts?: RequestInit,
): Promise<ApiResponse<T>> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...opts?.headers },
    ...opts,
  })
  const json = await res.json()
  if (!json.ok) throw new Error(json.error || 'API error')
  return json
}

// ─── Token lookup ──────────────────────────────────────────────────────────
export async function lookupToken(address: string) {
  return apiFetch<any>(`/api/token/lookup?address=${encodeURIComponent(address)}`)
}

// ─── Sessions ──────────────────────────────────────────────────────────────
export async function listSessions() {
  return apiFetch<any[]>('/api/sessions')
}

export async function getSession(id: string) {
  return apiFetch<any>(`/api/sessions/${encodeURIComponent(id)}`)
}

export async function createSession(body: any) {
  return apiFetch<any>('/api/sessions', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function startSession(id: string, checkpoint?: number) {
  return apiFetch<void>(`/api/sessions/${encodeURIComponent(id)}/start`, {
    method: 'POST',
    ...(checkpoint !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ checkpoint }) } : {}),
  })
}

export async function pauseSession(id: string) {
  return apiFetch<void>(`/api/sessions/${encodeURIComponent(id)}/pause`, { method: 'POST' })
}

export async function resumeSession(id: string) {
  return apiFetch<void>(`/api/sessions/${encodeURIComponent(id)}/resume`, { method: 'POST' })
}

export async function stopSession(id: string) {
  return apiFetch<void>(`/api/sessions/${encodeURIComponent(id)}/stop`, { method: 'POST' })
}

export async function sellAllSession(id: string) {
  return apiFetch<void>(`/api/sessions/${encodeURIComponent(id)}/sell-all`, { method: 'POST' })
}

// ─── Wallets ───────────────────────────────────────────────────────────────
export async function getWalletBalances(sessionId: string) {
  return apiFetch<any[]>(`/api/sessions/${encodeURIComponent(sessionId)}/wallets`)
}

// ─── Wallet actions ────────────────────────────────────────────────────────
export async function distributeCollect(sessionId: string, action: 'distribute' | 'collect') {
  return apiFetch<any>(`/api/sessions/${encodeURIComponent(sessionId)}/wallets`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  })
}

export async function sweepSession(sessionId: string, targetAddress?: string) {
  return apiFetch<any>(`/api/sessions/${encodeURIComponent(sessionId)}/sweep`, {
    method: 'POST',
    body: JSON.stringify(targetAddress ? { target: targetAddress } : {}),
  })
}

export async function closeAndBurnSession(sessionId: string) {
  return apiFetch<any>(`/api/sessions/${encodeURIComponent(sessionId)}/close`, {
    method: 'POST',
  })
}

export async function walletPreflight(privateKey: string, requiredSol: number) {
  return apiFetch<{
    address: string
    balanceSol: number
    requiredSol: number
    sufficient: boolean
  }>('/api/wallet/preflight', {
    method: 'POST',
    body: JSON.stringify({ privateKey, requiredSol }),
  })
}

// ─── Launch ────────────────────────────────────────────────────────────────
export async function launchToken(body: Record<string, unknown>) {
  return apiFetch<any>('/api/launch', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function uploadImage(file: File) {
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch('/api/launch/upload', { method: 'POST', body: fd })
  const json = await res.json()
  if (!json.ok && !json.uri) throw new Error(json.error || 'Image upload failed')
  return json as { uri: string }
}

// ─── Freeze ────────────────────────────────────────────────────────────────
export async function getHolders(mint: string) {
  const res = await fetch(`/api/freeze/holders?mint=${encodeURIComponent(mint)}`)
  const json = await res.json()
  if (!json.ok) throw new Error(json.error || 'Failed to load holders')
  return json as { ok: true; data: any[]; isToken2022?: boolean; freezeAuthority?: string | null }
}

export async function freezeAction(body: Record<string, unknown>) {
  return apiFetch<any>('/api/freeze/action', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

// ─── Settings ──────────────────────────────────────────────────────────────
export async function getSettings() {
  return apiFetch<Record<string, string>>('/api/settings')
}

export async function updateSettings(settings: Record<string, string>) {
  return apiFetch<void>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  })
}
