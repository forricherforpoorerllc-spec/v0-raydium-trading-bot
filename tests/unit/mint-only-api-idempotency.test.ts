import fs from 'fs'
import os from 'os'
import path from 'path'
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'

jest.mock('@/lib/auth',()=>({requireAuth:jest.fn(()=>null)}))
jest.mock('@/lib/user',()=>({getUserId:jest.fn(()=>'1234567890abcdef1234567890abcdef')}))
jest.mock('@/lib/rpc',()=>({getConnection:jest.fn()}))
jest.mock('@/lib/wallet-recovery',()=>({backupWalletsVerified:jest.fn()}))
jest.mock('@/src/custodySettlement',()=>({
 submitCustodyTransfer:jest.fn(()=>{throw Error('BROADCAST_FORBIDDEN')}),
}))
jest.mock('@/src/launch/pinataMetadata',()=>({
 uploadPumpMetadata:jest.fn(async()=> 'https://gateway.pinata.cloud/ipfs/bafkreif7jegtdgenkxvv4xbkk4o35ivy2rqvwuxpa6wqhkupvng6pi3aoi'),
}))
jest.mock('@/src/launch/splMintWithMetadata',()=>{
 const real=jest.requireActual('@/src/launch/splMintWithMetadata')
 return {...real,createSPLTokenWithMetadata:jest.fn(async()=>{throw Error('SIMULATED_UNKNOWN_SEND_OUTCOME')})}
})
jest.mock('@/src/launch/token2022Metadata',()=>{
 const real=jest.requireActual('@/src/launch/token2022Metadata')
 return {...real,createToken2022WithOnMintMetadata:jest.fn(async()=>{throw Error('SIMULATED_UNKNOWN_SEND_OUTCOME')})}
})
const {getConnection}=require('@/lib/rpc')
const {uploadPumpMetadata}=require('@/src/launch/pinataMetadata')
const {createSPLTokenWithMetadata}=require('@/src/launch/splMintWithMetadata')
const {createToken2022WithOnMintMetadata}=require('@/src/launch/token2022Metadata')
const {submitCustodyTransfer}=require('@/src/custodySettlement')
const {POST,GET}=require('../../app/api/launch/route')

describe('Real launch API mint-only UUID idempotency — mock network, no broadcasts',()=>{
 let tmp:string
 const admin=Keypair.generate()
 const id='4fc63767-a2f8-4297-9109-107ec8bb1d91'
 const previousDryRun=process.env.DRY_RUN
 const body={
  mode:'raydium',requestId:id,createPool:false,
  name:'Crash-Safe Mint QA',symbol:'CSM',totalSupply:1000,decimals:6,
  description:'No-broadcast duplicate prevention',
  imageUri:'data:image/png;base64,aGVsbG8=',
  adminPrivateKey:bs58.encode(admin.secretKey),
  dryRun:false,
 }
 const request=(data:any)=>({json:async()=>data}) as any
 beforeEach(()=>{
  jest.clearAllMocks()
  tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mint-fence-'))
  process.env.SESSION_DIR=tmp
  process.env.SESSION_ENCRYPTION_KEY='c'.repeat(64)
  process.env.PINATA_JWT='TEST_CREDENTIAL_NOT_USED'
  // All live launch providers and custody submitters are mocked in this test.
  process.env.DRY_RUN='false'
  getConnection.mockReturnValue({
   getBalance:jest.fn(async()=>10_000_000_000),
   getMinimumBalanceForRentExemption:jest.fn(async()=>1_000_000),
  })
 })
 afterEach(()=>{
  if(previousDryRun===undefined)delete process.env.DRY_RUN
  else process.env.DRY_RUN=previousDryRun
  delete process.env.PINATA_JWT
  delete process.env.SESSION_ENCRYPTION_KEY
  delete process.env.SESSION_DIR
  fs.rmSync(tmp,{force:true,recursive:true})
 })
 test.each(['spl','token2022'])(
  '%s unknown first send remains single-flight; same UUID retry cannot create another mint',
  async tokenStandard=>{
   const first=await POST(request({...body,tokenStandard}))
   expect(first.status).toBe(500)
   const initial=await first.json()
   expect(initial.recoveryId).toBe(id)
   expect(initial.retryBlocked).toBe(true)
   const target=tokenStandard==='spl'?createSPLTokenWithMetadata:createToken2022WithOnMintMetadata
   expect(target).toHaveBeenCalledTimes(1)
   const second=await POST(request({...body,tokenStandard}))
   expect(second.status).toBe(409)
   const duplicate=await second.json()
   expect(duplicate.recoveryId).toBe(id)
   expect(duplicate.retryBlocked).toBe(true)
   expect(target).toHaveBeenCalledTimes(1)
   expect(uploadPumpMetadata).toHaveBeenCalledTimes(1)
   expect(submitCustodyTransfer).not.toHaveBeenCalled()
   const getReq={nextUrl:new URL('http://localhost/api/launch?requestId='+id)}
   const response=await GET(getReq as any),status=await response.json()
   expect(response.status).toBe(200)
   expect(status.data.state).toBe('needs_review')
   expect(status.data.mintAddress).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
   expect(status.data.adminWallet).toBe(admin.publicKey.toBase58())
   expect(status.data.retryBlocked).toBe(true)
  },
 )
 test('missing stable request ID blocks mint before upload or RPC sends',async()=>{
  const r=await POST(request({...body,requestId:undefined}))
  expect(r.status).toBe(400)
  expect((await r.json()).error).toMatch(/stable UUID/i)
  expect(uploadPumpMetadata).not.toHaveBeenCalled()
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
})
