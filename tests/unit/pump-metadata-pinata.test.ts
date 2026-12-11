import { uploadPumpMetadata } from '../../src/launch/pinataMetadata'

describe('Supported Pump.fun token metadata uploads (no real API requests)',()=>{
 const orig = process.env.PINATA_JWT
 const originalGateway = process.env.PINATA_PUBLIC_GATEWAY_BASE
 beforeEach(() => { delete process.env.PINATA_PUBLIC_GATEWAY_BASE })
 const image=Buffer.from([137,80,78,71,13,10,26,10])
 const payload={name:'Test Coin',symbol:'TST',description:'test',image,imageMime:'image/png' as const}
 const cids=[
  'bafybeigdyrztauzbzl5yfrkxsbl3krlrjkewgiwdzctne6g2jwqthxdtii',
  'bafybeihz4aagwpcigab7d34pw3holcfcq3wctvvweqlpa6hh5xmq7d5nmu',
 ]
 afterEach(()=>{
   if(originalGateway===undefined)delete process.env.PINATA_PUBLIC_GATEWAY_BASE
   else process.env.PINATA_PUBLIC_GATEWAY_BASE=originalGateway
   if(orig===undefined)delete process.env.PINATA_JWT
   else process.env.PINATA_JWT=orig
 })
 test('explicitly requires an authenticated metadata provider instead of deprecated pump.fun gateway',async()=>{
   delete process.env.PINATA_JWT
   const mock=jest.fn()
   await expect(uploadPumpMetadata(payload,mock as any)).rejects.toThrow(/PINATA_JWT/)
   expect(mock).not.toHaveBeenCalled()
 })
 test('uploads image then JSON with valid links, includes authorization and user metadata',async()=>{
   process.env.PINATA_JWT='test-only-never-send'
   const calls:any[]=[]
   const mock=jest.fn(async (url:string,opts:any)=>{
     calls.push({url,authorization:opts.headers.Authorization,method:opts.method,body:opts.body})
     return {ok:true,json:async()=>({data:{cid:cids[calls.length-1]}})}
   })
   const result=await uploadPumpMetadata({...payload,website:'https://example.com'},mock as any)
   expect(result).toEqual('https://gateway.pinata.cloud/ipfs/'+cids[1])
   expect(calls).toHaveLength(2)
   expect(calls.map(x=>x.url)).toEqual(['https://uploads.pinata.cloud/v3/files','https://uploads.pinata.cloud/v3/files'])
   expect(calls.every(x=>x.authorization==='Bearer test-only-never-send')).toBe(true)
   expect(calls.every(x=>x.method==='POST')).toBe(true)
   const metadata=await (calls[1].body.get('file') as Blob).text()
   const parsed=JSON.parse(metadata)
   expect(parsed.name).toBe('Test Coin')
   expect(parsed.symbol).toBe('TST')
   expect(parsed.image).toEqual('https://gateway.pinata.cloud/ipfs/'+cids[0])
   expect(parsed.website).toBe('https://example.com')
 })
 test('supports a dedicated Pinata HTTPS gateway without changing file CIDs',async()=>{
   process.env.PINATA_JWT='test-only'
   process.env.PINATA_PUBLIC_GATEWAY_BASE='https://my-gateway.mypinata.cloud/ipfs/'
   const mock=jest.fn()
     .mockResolvedValueOnce({ok:true,json:async()=>({data:{cid:cids[0]}})})
     .mockResolvedValueOnce({ok:true,json:async()=>({data:{cid:cids[1]}})})
   const uri=await uploadPumpMetadata(payload,mock)
   expect(uri).toBe('https://my-gateway.mypinata.cloud/ipfs/'+cids[1])
   const metadata=JSON.parse(await (mock.mock.calls[1][1].body.get('file') as Blob).text())
   expect(metadata.image).toBe('https://my-gateway.mypinata.cloud/ipfs/'+cids[0])
 })
 test('invalid images rejected before any upload',async()=>{
   process.env.PINATA_JWT='test-only'
   const mock=jest.fn()
   await expect(uploadPumpMetadata({...payload,imageMime:'application/octet-stream'},mock as any)).rejects.toThrow(/image must/)
   await expect(uploadPumpMetadata({...payload,image:Buffer.alloc(5*1024*1024+1)},mock as any)).rejects.toThrow(/5 MB/)
   expect(mock).not.toHaveBeenCalled()
 })
 test('provider rejects upload or returns invalid CID: fail closed',async()=>{
   process.env.PINATA_JWT='test-only'
   await expect(uploadPumpMetadata(payload,(async()=>({ok:false,status:401,text:async()=> 'invalid JWT'})) as any)).rejects.toThrow(/provider HTTP 401/)
   await expect(uploadPumpMetadata(payload,(async()=>({ok:true,json:async()=>({data:{cid:'broken'}})})) as any)).rejects.toThrow(/invalid CID/)
 })
})
