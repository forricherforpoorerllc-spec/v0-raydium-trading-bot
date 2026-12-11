/**
 * Metadata uploader for new Pump.fun token launches.
 * The legacy https://pump.fun/api/ipfs endpoint is no longer supported.
 * Pinata's documented public-IPFS upload path is used with a user-supplied
 * PINATA_JWT; no credentials are hardcoded or logged.
 */
export interface TokenMetadataUpload {
  name: string
  symbol: string
  description?: string
  image: Buffer
  imageMime: string
  twitter?: string
  telegram?: string
  website?: string
}
type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>
const ENDPOINT = 'https://uploads.pinata.cloud/v3/files'
const TYPES = new Set(['image/png','image/jpeg','image/webp','image/gif'])
const MAX_BYTES = 5 * 1024 * 1024

export async function uploadPumpMetadata(
  payload: TokenMetadataUpload,
  post: FetchImpl = globalThis.fetch,
): Promise<string> {
  const jwt = process.env.PINATA_JWT
  if (!jwt) {
    throw new Error('PUMP_METADATA_UPLOAD_UNAVAILABLE: Set PINATA_JWT to upload token metadata through supported IPFS provider')
  }
  if (!TYPES.has(payload.imageMime) || payload.image.length === 0 || payload.image.length > MAX_BYTES) {
    throw new Error('PUMP_METADATA_UPLOAD_INVALID: token image must be PNG/JPEG/WebP/GIF and no larger than 5 MB')
  }
  if (!payload.name?.trim() || !payload.symbol?.trim()) {
    throw new Error('PUMP_METADATA_UPLOAD_INVALID: token name and symbol are required')
  }

  const send = async (buffer: Buffer, filename: string, mime: string): Promise<string> => {
    const multipart = new FormData()
    multipart.append('network','public')
    multipart.append('file',new Blob([new Uint8Array(buffer)],{type:mime}),filename)
    const response = await post(ENDPOINT,{
      method:'POST',
      headers:{ Authorization:'Bearer '+jwt },
      body:multipart,
      signal:AbortSignal.timeout(30_000),
    })
    if (!response.ok) {
      const description = await response.text().catch(()=> 'no error body')
      throw new Error('PUMP_METADATA_UPLOAD_FAILED: provider HTTP '+response.status+' '+description.slice(0,200))
    }
    const data = await response.json() as {data?:{cid?:string}}
    const cid = data?.data?.cid
    if (!cid || !/^[a-zA-Z0-9]{20,}$/.test(cid)) {
      throw new Error('PUMP_METADATA_UPLOAD_FAILED: IPFS provider returned an invalid CID')
    }
    // The shared ipfs.io gateway returned HTTP 429 in real integration tests.
    // Pinata's public gateway successfully served the uploaded JSON and image.
    // Allow a dedicated HTTPS gateway to be configured as usage grows.
    const gateway = (process.env.PINATA_PUBLIC_GATEWAY_BASE || 'https://gateway.pinata.cloud/ipfs/').replace(new RegExp('/+$'), '')
    const parsed = new URL(gateway)
    if (parsed.protocol !== 'https:' || !parsed.pathname.endsWith('/ipfs') || parsed.search || parsed.hash) {
      throw new Error('PINATA_GATEWAY_INVALID: expected an HTTPS /ipfs gateway base')
    }
    return gateway+'/'+cid
  }

  const extension = payload.imageMime === 'image/jpeg' ? 'jpg' : payload.imageMime.split('/')[1]
  const imageUrl = await send(payload.image,'token.'+extension,payload.imageMime)
  const metadata = Buffer.from(JSON.stringify({
    name:payload.name.trim(),
    symbol:payload.symbol.trim(),
    description:payload.description || payload.name+' on Solana',
    image:imageUrl,
    twitter:payload.twitter || '',
    telegram:payload.telegram || '',
    website:payload.website || '',
  }))
  return send(metadata,'metadata.json','application/json')
}
), '')
    const parsed = new URL(gateway)
    if (parsed.protocol !== 'https:' || !parsed.pathname.endsWith('/ipfs') || parsed.search || parsed.hash) {
      throw new Error('PINATA_GATEWAY_INVALID: expected an HTTPS /ipfs gateway base')
    }
    return gateway+'/'+cid
  }

  const extension = payload.imageMime === 'image/jpeg' ? 'jpg' : payload.imageMime.split('/')[1]
  const imageUrl = await send(payload.image,'token.'+extension,payload.imageMime)
  const metadata = Buffer.from(JSON.stringify({
    name:payload.name.trim(),
    symbol:payload.symbol.trim(),
    description:payload.description || payload.name+' on Solana',
    image:imageUrl,
    twitter:payload.twitter || '',
    telegram:payload.telegram || '',
    website:payload.website || '',
  }))
  return send(metadata,'metadata.json','application/json')
}
