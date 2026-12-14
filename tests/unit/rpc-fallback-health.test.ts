/** Read-only RPC configuration: endpoint parity, public last resort, no leaked API keys. */
import {Connection} from '@solana/web3.js'
import {getConfiguredRpcEndpoints,getConnection,getConnectionWithFallback}
  from '../../lib/rpc'

describe('RPC endpoint selection and fault handling',()=>{
  const prior={
    RPC_URL:process.env.RPC_URL,
    RPC_URL_2:process.env.RPC_URL_2,
    RPC_URL_3:process.env.RPC_URL_3,
    RPC_URL_FALLBACK_1:process.env.RPC_URL_FALLBACK_1,
    RPC_URL_FALLBACK_2:process.env.RPC_URL_FALLBACK_2,
  }
  beforeEach(()=>{
    jest.restoreAllMocks()
    for(const key of Object.keys(prior))delete process.env[key]
  })
  afterAll(()=>{
    jest.restoreAllMocks()
    for(const [key,value] of Object.entries(prior)){
      if(value===undefined)delete process.env[key]
      else process.env[key]=value
    }
  })
  test('uses all configured fallback naming schemes without duplicates',()=>{
    expect(getConfiguredRpcEndpoints({
      RPC_URL:'https://primary.example',
      RPC_URL_FALLBACK_1:' https://backup-a.example ',
      RPC_URL_FALLBACK_2:'https://backup-b.example',
      RPC_URL_2:'https://backup-a.example',
      RPC_URL_3:'https://backup-c.example',
    })).toEqual([
      'https://primary.example','https://backup-a.example',
      'https://backup-b.example','https://backup-c.example',
    ])
  })
  test('routine connections do not alternate into public RPC when a private endpoint exists',()=>{
    process.env.RPC_URL='https://primary.example'
    for(let i=0;i<10;i++){
      expect(getConnection().rpcEndpoint).toBe('https://primary.example')
    }
  })
  test('critical RPC falls back after first probe fails',async()=>{
    process.env.RPC_URL='https://primary.example'
    process.env.RPC_URL_FALLBACK_1='https://backup.example'
    jest.spyOn(Connection.prototype,'getLatestBlockhash')
      .mockImplementation(async function(this:Connection){
        if(this.rpcEndpoint==='https://primary.example')
          throw Error('provider busy')
        return {blockhash:'fake-blockhash',lastValidBlockHeight:1}
      })
    const conn=await getConnectionWithFallback()
    expect(conn.rpcEndpoint).toBe('https://backup.example')
  })
  test('error messages never disclose RPC URL embedded secrets',async()=>{
    process.env.RPC_URL='https://private.example/token?api-key=SENSITIVE_RPC_KEY'
    jest.spyOn(Connection.prototype,'getLatestBlockhash')
      .mockRejectedValue(new Error(
        'HTTP 401 https://private.example/token?api-key=SENSITIVE_RPC_KEY'
      ))
    await expect(getConnectionWithFallback()).rejects.toThrow('All RPC endpoints failed')
    try{await getConnectionWithFallback()}
    catch(e:any){
      expect(e.message).not.toContain('SENSITIVE_RPC_KEY')
      expect(e.message).toContain('[RPC endpoint hidden]')
    }
  })
})
