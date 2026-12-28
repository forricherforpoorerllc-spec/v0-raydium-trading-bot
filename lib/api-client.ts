'use client'

import type { ApiResponse } from '@/lib/types'

const BASE = ''

// Transient response codes are retried for GET only. Never replay state-changing launch requests.
const RETRY_STATUS = new Set([429, 500, 502, 503, 504])

/** Translate known internal launch guard codes into usable customer guidance.
 * Keep reconciliation references and retry-blocked states unchanged. */
function customerFacingError(raw: string): string {
  if (raw.startsWith('AMMV4_EXISTING_CLASSIC_SPL_MINT_REQUIRED'))
    return 'Create your classic SPL token first, then return to Create Pool & Snipe.'
  if (raw.startsWith('AMMV4_ATOMIC_LAUNCH_REQUIRES_REAL_ONCHAIN_TEST'))
    return 'Pool & initial purchases require a real on-chain launch. A preview cannot confirm purchases.'
  if (raw.startsWith('AMMV4_UNVERIFIED_POST_LAUNCH_OPTION'))
    return 'This pool-and-buy option requires a classic SPL token and does not include LP burning or authority changes.'
  if (raw.startsWith('AMMV4_CLASSIC_SPL_BASE_MINT_REQUIRED') || raw.startsWith('CPMM_CLASSIC_SPL_MINT_REQUIRED'))
    return 'This pool creator currently supports classic SPL tokens. Token-2022 pool creation is not available in this app yet.'
  if (raw.startsWith('AMMV4_INVALID_BUY_SOL_AMOUNT') || raw.startsWith('AMMV4_INVALID_BUY_LAMPORTS'))
    return 'Enter a positive SOL amount for each initial purchase.'
  if (raw.startsWith('AMMV4_INVALID_EXISTING_MINT'))
    return 'Enter a valid existing Solana token mint address.'
  if (raw.startsWith('AMMV4_INVALID_JITO_TIP_LAMPORTS'))
    return 'The bundle fee is outside the supported range. Review your launch settings.'
  if (raw.startsWith('SNIPE_WALLET_COUNT_OUT_OF_RANGE'))
    return 'Choose between one and three initial buyer wallets.'
  if (raw.startsWith('RAYDIUM_ATOMIC_POOL_SNIPE_UNAVAILABLE_NO_SUBMISSION'))
    return 'This pool-and-buy route is not yet available. No transaction was submitted.'
  if (raw.startsWith('PUMPSWAP_INITIAL_BUY_NOT_VERIFIED_NO_SUBMISSION'))
    return 'PumpSwap pool creation does not currently include an initial purchase. No transaction was submitted.'
  if (raw.startsWith('DRY_RUN_LIVE_LAUNCH_DISABLED'))
    return 'Live launches are currently disabled on this deployment. No transaction was submitted.'
  if (raw.startsWith('AMMV4_REQUEST_REGISTRY_UNAVAILABLE'))
    return 'The service cannot safely record this launch. Nothing was submitted; try again later.'
  if (raw.startsWith('AMMV4_POOL_ALREADY_EXISTS_ABORT') || raw.startsWith('CPMM_POOL_ALREADY_EXISTS_ABORT'))
    return 'A pool already exists for these parameters. Check the existing pool before trying again.'
  if (raw.includes('PINATA_JWT') || raw.startsWith('Metadata image/JSON upload unavailable'))
    return 'Token image uploads are temporarily unavailable. No token was created. Please try again later.'
  if (raw.startsWith('Cross-origin session mutation denied'))
    return 'For security, launch the app directly in your browser instead of submitting from an external site.'
  return raw
}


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
    const json = await res.json().catch(() => {
      // An HTML or proxy error on a POST does not prove the transaction was not sent.
      throw new Error(isReadOnly
        ? 'The service returned an unexpected response. Refresh and try again.'
        : 'We could not verify the result. Check the original transaction or recovery reference before trying again.')
    })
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
          ? `${customerFacingError(json.error || 'API error')} (balance: ${Number(details.balanceSol).toFixed(4)} SOL, required: ${Number(details.requiredSol).toFixed(4)} SOL)`
          : customerFacingError(json.error || 'API error')
        throw makeError(msg + recoveryHint)
      }
      throw makeError(customerFacingError(json.error || 'API error') + recoveryHint)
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

export async function getLaunchCapabilities() {
  return apiFetch<{
    ammV4PoolAndBuysReady:boolean
    cpmmPoolOnlyReady:boolean
    token2022CpmmPoolReady:boolean
    token2022PoolAndBuysReady:boolean
  }>('/api/launch?capabilities=1')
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
