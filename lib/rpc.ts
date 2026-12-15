/**
 * Central Solana RPC selection for read-only queries and authorized custody.
 * The public endpoint is a LAST-RESORT fallback, not a regularly selected
 * member of the rotation when operator endpoints are configured.
 */
import { Connection } from '@solana/web3.js'

const PUBLIC_RPC = 'https://api.mainnet-beta.solana.com'

/** Merge both documented fallback naming schemes without duplicate URLs. */
export function getConfiguredRpcEndpoints(
  env: Record<string,string|undefined> = process.env,
): string[] {
  const raw=[
    env.RPC_URL,env.RPC_URL_FALLBACK_1,env.RPC_URL_FALLBACK_2,
    env.RPC_URL_2,env.RPC_URL_3,
  ]
  return [...new Set(raw.filter((v):v is string=>
    typeof v==='string'&&v.trim().length>0).map(v=>v.trim()))]
}

let roundRobin=0

export function getConnection(): Connection {
  const configured=getConfiguredRpcEndpoints()
  // This fallback is for local read-only exploration. Release preflight
  // independently REQUIRES an explicitly configured RPC_URL in production.
  const endpoints=configured.length?configured:[PUBLIC_RPC]
  const url=endpoints[roundRobin%endpoints.length]
  roundRobin=(roundRobin+1)%endpoints.length
  return new Connection(url,'confirmed')
}

function redactedError(error:unknown):string{
  return String(error instanceof Error?error.message:error)
    .replace(/https?:\/\/[^\s"'<>]+/gi,'[RPC endpoint hidden]')
    .slice(0,240)
}

/**
 * Probe configured endpoints in order, ending with the public endpoint.
 * Never expose an API key embedded in an endpoint's URL to dashboard users.
 */
export async function getConnectionWithFallback():Promise<Connection>{
  // Isolated CI acceptance must NEVER fall through to public mainnet.
  const localValidatorOnly=process.env.CI==='true'&&
    process.env.NODE_ENV!=='production'&&
    process.env.TEMPORARY_RECOVERY_LOCAL_VALIDATOR==='true'
  const endpoints=localValidatorOnly
    ? ['http://127.0.0.1:8899']
    : [...new Set([...getConfiguredRpcEndpoints(),PUBLIC_RPC])]
  let lastError:unknown
  for(const url of endpoints){
    try{
      const conn=new Connection(url,'confirmed')
      // A stalled provider must not indefinitely block a custody preflight.
      let timer:ReturnType<typeof setTimeout>|undefined
      try{
        await Promise.race([
          conn.getLatestBlockhash('confirmed'),
          new Promise<never>((_,reject)=>{
            timer=setTimeout(()=>reject(new Error('RPC probe timed out')),8000)
          }),
        ])
      }finally{
        if(timer!==undefined)clearTimeout(timer)
      }
      return conn
    }catch(error){
      lastError=error
    }
  }
  throw new Error('All RPC endpoints failed: '+redactedError(lastError))
}
