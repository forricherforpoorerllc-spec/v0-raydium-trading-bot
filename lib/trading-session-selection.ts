/** Select only the requested mint's active session; no implicit fallback to another token. */
export function selectActiveTradingSession<T extends {tokenAddress:string;status:string}>(
  sessions:readonly T[],requestedMint?:string|null,
):T|undefined{
  const mint=requestedMint?.trim()||''
  return sessions.find(session=>
    (session.status==='starting'||session.status==='running'||session.status==='paused')&&
    (!mint||session.tokenAddress===mint)
  )
}
