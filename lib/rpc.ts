/**
 * lib/rpc.ts — centralised Solana RPC connection with round-robin rotation.
 *
 * Set one or more endpoints in .env:
 *   RPC_URL=https://mainnet.helius-rpc.com/?api-key=XXX
 *   RPC_URL_2=https://solana-mainnet.g.alchemy.com/v2/XXX
 *   RPC_URL_3=https://api.mainnet-beta.solana.com   ← free public fallback
 *
 * Calls rotate across all configured endpoints. If one returns a 429 or
 * network error, the next is tried automatically.
 *
 * No user configuration needed — this is purely operator-side infra.
 */

import { Connection } from '@solana/web3.js'

function getEndpoints(): string[] {
  const candidates = [
    process.env.RPC_URL,
    process.env.RPC_URL_2,
    process.env.RPC_URL_3,
    // Public fallback — free, rate-limited, use last
    'https://api.mainnet-beta.solana.com',
  ]
  return candidates.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
}

// Simple round-robin counter — server-side singleton, not shared across users
let _roundRobinIdx = 0

/**
 * Returns a Solana Connection.
 * Rotates through configured endpoints on each call.
 */
export function getConnection(): Connection {
  const endpoints = getEndpoints()
  if (!endpoints.length) throw new Error('No RPC endpoint configured. Set RPC_URL in .env')

  const url = endpoints[_roundRobinIdx % endpoints.length]!
  _roundRobinIdx = (_roundRobinIdx + 1) % endpoints.length

  return new Connection(url, 'confirmed')
}

/**
 * getConnectionWithFallback — tries each endpoint in order until one responds.
 * Use for critical one-shot operations (sweep, close, distribute) where you
 * can't afford a silent failure.
 */
export async function getConnectionWithFallback(): Promise<Connection> {
  const endpoints = getEndpoints()
  if (!endpoints.length) throw new Error('No RPC endpoint configured. Set RPC_URL in .env')

  let lastErr: unknown
  for (const url of endpoints) {
    try {
      const conn = new Connection(url, 'confirmed')
      await conn.getLatestBlockhash('confirmed') // live probe
      return conn
    } catch (err) {
      lastErr = err
    }
  }
  throw new Error(`All RPC endpoints failed: ${(lastErr as Error)?.message}`)
}
