import {Keypair} from '@solana/web3.js'
import {prepareForwardBuild} from '../../src/spotForwardAdapters'

const owner=Keypair.generate().publicKey.toBase58()
const output=Keypair.generate().publicKey.toBase58()
const intent={owner,
  inputMint:'So11111111111111111111111111111111111111112',
  outputMint:output,inputAmountBaseUnits:'1000000',direction:'buy' as const}

describe('Jupiter v2 Build route compatibility for explicit Jito',()=>{
  const priorFetch=globalThis.fetch
  afterAll(()=>{globalThis.fetch=priorFetch})
  it.each([
    {forJitoBundle:true,expected:'true'},
    {forJitoBundle:false,expected:null},
  ])('only explicit bundle mode requests compatibility filtering: %#',async ({forJitoBundle,expected})=>{
    const captured:string[]=[]
    globalThis.fetch=(async (url:string)=>{
      captured.push(String(url))
      return {ok:false,status:503} as any
    }) as typeof fetch
    await expect(prepareForwardBuild(intent,{} as any,{forJitoBundle}))
      .rejects.toThrow('FORWARD_BUILD_REQUEST_FAILED_FORWARD_BUILD_HTTP_503')
    expect(captured).toHaveLength(1)
    const url=new URL(captured[0])
    expect(url.origin+url.pathname).toBe('https://api.jup.ag/swap/v2/build')
    expect(url.searchParams.get('forJitoBundle')).toBe(expected)
    expect(url.searchParams.get('transactionVersion')).toBe('0')
    expect(url.searchParams.get('inputMint')).toBe(intent.inputMint)
    expect(url.searchParams.get('outputMint')).toBe(intent.outputMint)
    expect(url.searchParams.get('amount')).toBe(intent.inputAmountBaseUnits)
  })
  it('invalid compatibility flag fails before any API request',async()=>{
    const request=jest.fn();globalThis.fetch=request as any
    await expect(prepareForwardBuild(intent,{} as any,{forJitoBundle:'yes' as any}))
      .rejects.toThrow('FORWARD_BUILD_INVALID_JITO_COMPATIBILITY')
    expect(request).not.toHaveBeenCalled()
  })
})
