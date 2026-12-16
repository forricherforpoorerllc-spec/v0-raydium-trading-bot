'use client'

import type { ApiResponse } from '@/lib/types'

const BASE = ''

// Transient response codes are retried for GET only. Never replay state-changing launch requests.
const RETRY_STATUS = new Set([429, 500, 502, 503, 504])

async function apiFetch<T>(
  path: string,
  opts?: RequestInit,
  _attempt = 1,
): Promise<ApiResponse<T>> {
  const MAX_ATTEMPTS = 3
  const method = (opts?.method || 'GET').toUpperCase()
  const isReadOnly = method === 'GET' || method === 'HEAD'
  // IPFS/Jito launch and wallet custody fan-out may legitimately take minutes.
  // In particular, funding 100 wallets cannot complete under a 20s deadline.
  // Never transparently retry POST when the server might already have sent SOL.
  const isCustodyTransfer = method === 'POST' &&
    /^\/api\/sessions\/[^/]+\/(wallets|sweep|close)$/.test(path)
  const timeoutMs = path === '/api/launch' ? 180_000 :
    isCustodyTransfer ? 305_000 :
    path.startsWith('/api/token/lookup?') ? 45_000 :
    path.startsWith('/api/launch?') ? 75_000 : 20_000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${BASE}${path}`, {
      credentials: 'include',
      ...opts,
      headers: { 'Content-Type': 'application/json', ...opts?.headers },
      signal: controller.signal,
    })
    clearTimeout(timer)
    const json = await res.json()
    // Retry transient HTTP errors on read-only requests only (POSTs modify state)
    if (!json.ok && RETRY_STATUS.has(res.status) && isReadOnly && _attempt < MAX_ATTEMPTS) {
      await new Promise(r => setTimeout(r, 1_000 * _attempt))
      return apiFetch<T>(path, opts, _attempt + 1)
    }
    // A 202 from the verified AMM v4 launch is NOT success or a reason to
    // broadcast again. Preserve its recovery ID so the UI can automatically
    // reconcile the original signed transactions via read-only GET requests.
    if (path==='/api/launch' && res.status===202 &&
        json.pending===true && json.retryBlocked===true &&
        typeof json.data?.recoveryId==='string') return json
    if (!json.ok) {
      // Attach machine-readable failure state without altering existing
      // user-visible messages. Pool recovery must distinguish a proven
      // no-send error from a possibly submitted Jito transaction.
      const makeError=(message:string)=>Object.assign(new Error(message),{
        httpStatus:res.status,
        retryBlocked:json.retryBlocked,
        recordedRecoveryId:typeof json.recoveryId==='string'?json.recoveryId:undefined,
      })
      const recoveryHint = typeof json.recoveryId === 'string'
        ? ' Recovery reference: ' + json.recoveryId + '. Do not submit a new token launch until it is reconciled.'
        : ''
      const details = json.details
      if (details && typeof details === 'object') {
        const msg = details.requiredSol && details.balanceSol
          ? `${json.error || 'API error'} (balance: ${Number(details.balanceSol).toFixed(4)} SOL, required: ${Number(details.requiredSol).toFixed(4)} SOL)`
          : (json.error || 'API error')
        throw makeError(msg + recoveryHint)
      }
      throw makeError((json.error || 'API error') + recoveryHint)
    }
    return json
  } catch (e: any) {
    clearTimeout(timer)
    // Network errors and aborted requests do not prove that a POST was not received.
    // Never automatically replay a launch, fee payment, or custody operation.
    const isNetworkErr = e instanceof TypeError || e?.name === 'AbortError'
    if (isNetworkErr && isReadOnly && _attempt < MAX_ATTEMPTS) {
      await new Promise(r => setTimeout(r, 1_000 * _attempt))
      return apiFetch<T>(path, opts, _attempt + 1)
    }
    if (isNetworkErr && !isReadOnly) {
      throw new Error('Connection lost or request timed out. This operation may have reached Solana. Check your wallet and the transaction status before attempting it again.')
    }
    throw e
  }
}

// ─── Token lookup ──────────────────────────────────────────────────────────
export async function lookupToken(address: string) {
  return apiFetch<any>(`/api/token/lookup?address=${encodeURIComponent(address)}`)
}

// Issued and signed by the backend: the platform can later prove which
// temporary wallets were generated here, rather than merely imported.
export async function generatePlatformWallets(role:'admin'|'trading',count:number,temporaryRecoveryAccepted=false) {
  return apiFetch<{wallets:Array<{
    number:number;address:string;privateKey:string;
    generationTimestamp:string;platformProof:string
  }>}>('/api/wallet/platform-generate',{
    method:'POST',body:JSON.stringify({role,count,temporaryRecoveryAccepted}),
  })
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

// Auto Top-Up is a session setting, not a new client-side funding process.
export async function updateAutoTopUp(
  sessionId: string, enabled: boolean, maxSessionSol: number,
  refillBelowSol?: number, refillToSol?: number,
) {
  return apiFetch<any>(`/api/sessions/${encodeURIComponent(sessionId)}/auto-top-up`, {
    method: 'POST',
    body: JSON.stringify({ enabled, maxSessionSol, refillBelowSol, refillToSol }),
  })
}

// ─── Wallets ───────────────────────────────────────────────────────────────
export async function getWalletBalances(sessionId: string) {
  return apiFetch<any[]>(`/api/sessions/${encodeURIComponent(sessionId)}/wallets`)
}

// ─── Wallet actions ────────────────────────────────────────────────────────
export async function distributeCollect(sessionId: string, action: 'distribute' | 'collect',
  options?:{distributeTokens?:boolean}) {
  return apiFetch<any>(`/api/sessions/${encodeURIComponent(sessionId)}/wallets`, {
    method: 'POST',
    body: JSON.stringify({ action, ...(action==='distribute' && options ? options : {}) }),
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

export async function walletPreflight(
  privateKey: string,
  funding: number | { solToDistribute: number; walletCount: number; distributeTokens?: boolean } |
    { requiredSol:number; ammV4Budget:{liquiditySol:number;buyerCount:number;buyerSol:number;separateTransferLamports:number} },
) {
  return apiFetch<{
    address: string
    balanceSol: number
    requiredSol: number
    sufficient: boolean
    ammV4Budget?: Record<string,string>
    distributionBudget?: {
      requestedLamports: number
      feeLamports: number
      txFeeBufferLamports: number
      tokenAtaReserveLamports: number
      requiredLamports: number
    }
  }>('/api/wallet/preflight', {
    method: 'POST',
    body: JSON.stringify({ privateKey, ...(typeof funding === 'number' ? { requiredSol: funding } : funding) }),
  })
}

// ─── Launch ────────────────────────────────────────────────────────────────
export async function launchToken(body: Record<string, unknown>) {
  return apiFetch<any>('/api/launch', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function getLaunchStatus(requestId: string) {
  return apiFetch<any>('/api/launch?requestId=' + encodeURIComponent(requestId) + '&refresh=1')
}

export async function uploadImage(file: File) {
  const fd = new FormData()
  fd.append('file', file)
  const res = await fetch('/api/launch/upload', {
    method: 'POST',
    credentials: 'include',
    body: fd,
  })
  const json = await res.json()
  if (!json.ok || !json.uri) throw new Error(json.error || 'Image upload failed')
  return json as { uri: string }
}

export async function getToken2022OwnedFeeSources(input:{mint:string;authority:string}) {
 const params=new URLSearchParams({mint:input.mint,authority:input.authority})
 return apiFetch<{accounts:Array<{address:string;withheldBaseUnits:string}>;
  destination:string;destinationExists:boolean}>('/api/token2022/withdraw-fees?'+params.toString())
}

export async function withdrawToken2022WithheldFees(body:{
 mint:string;adminPrivateKey:string;sourceTokenAccount:string
}) {
 return apiFetch<any>('/api/token2022/withdraw-fees',{method:'POST',body:JSON.stringify(body)})
}

export async function mutateToken2022Metadata(body:{
 mint:string;adminPrivateKey:string;action:'update'|'revoke';
 field?:'name'|'symbol'|'uri';value?:string
}) {
 return apiFetch<any>('/api/token2022/metadata',{method:'POST',body:JSON.stringify(body)})
}

export async function getToken2022OwnedTransferAccounts(input:{
 mint:string;authority:string;amount?:string
}) {
 const params=new URLSearchParams({mint:input.mint,authority:input.authority})
 if(input.amount)params.set('amount',input.amount)
 return apiFetch<{decimals:number;accounts:Array<{address:string;amountBaseUnits:string;isFrozen:boolean}>;
  quote?:{amountBaseUnits:string;feeBaseUnits:string;netBaseUnits:string}}>('/api/token2022/transfer?'+params.toString())
}
export async function transferToken2022OwnedFee(body:{
 mint:string;adminPrivateKey:string;sourceTokenAccount:string
 destinationTokenAccount:string;amount:string;expectedFeeBaseUnits:string
}) {
 return apiFetch<any>('/api/token2022/transfer',{method:'POST',body:JSON.stringify(body)})
}

// ─── Freeze ────────────────────────────────────────────────────────────────
export async function getHolders(mint: string): Promise<{
  ok: boolean
  data: { tokenAccount: string; owner: string; balance: string; isFrozen: boolean }[]
  isToken2022?: boolean
  freezeAuthority?: string | null
}> {
  return apiFetch<any>(`/api/freeze/holders?mint=${encodeURIComponent(mint)}`) as any
}

export async function freezeAction(body: Record<string, unknown>) {
  return apiFetch<any>('/api/freeze/action', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

// ─── Burn ──────────────────────────────────────────────────────────────────
export async function closeOwnedTokenAccount(body:{mint:string;adminPrivateKey:string}) {
 return apiFetch<any>('/api/token/close-account',{method:'POST',body:JSON.stringify(body)})
}

export async function burnTokens(body: { mint: string; adminPrivateKey: string; amount?: number | string; burnAll?: boolean }) {
  return apiFetch<any>('/api/burn', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

// ─── Analytics ────────────────────────────────────────────────────────────
export async function getAnalytics() {
  return apiFetch<any>('/api/analytics')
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
