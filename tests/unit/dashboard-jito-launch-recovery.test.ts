/** Exercise the real dashboard launch API -> shared Pump create -> Jito
 * orchestration, terminal registry, and browser status readback.
 * Every network mutation is intercepted; NO on-chain or Jito broadcast.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import bs58 from 'bs58'
import {Keypair} from '@solana/web3.js'

jest.mock('@/lib/auth',()=>({requireAuth:jest.fn(()=>null)}))
jest.mock('@/lib/user',()=>({getUserId:jest.fn(()=>'47c2f7f3be6042aa92036faddddc1058')}))
jest.mock('@/lib/rpc',()=>({getConnection:jest.fn()}))
jest.mock('@/lib/wallet-recovery',()=>({backupWalletsVerified:jest.fn()}))
jest.mock('@/src/launch/pinataMetadata',()=>({
 uploadPumpMetadata:jest.fn(async()=>'https://gateway.pinata.cloud/ipfs/qa-metadata-only'),
}))
jest.mock('@/src/launch/pumpfunSharedCreate',()=>({
 buildSharedPumpCreateTx:jest.fn(async()=>({qaOnly:true})),
}))
jest.mock('@/src/jito',()=>({
  sendJitoBundle:jest.fn(),
  JitoLaunchPreSubmissionError:class extends Error{},
}))
jest.mock('@/src/custodySettlement',()=>({submitCustodyTransfer:jest.fn()}))

const {getConnection}=require('@/lib/rpc')
const {uploadPumpMetadata}=require('@/src/launch/pinataMetadata')
const {buildSharedPumpCreateTx}=require('@/src/launch/pumpfunSharedCreate')
const {sendJitoBundle}=require('@/src/jito')
const {submitCustodyTransfer}=require('@/src/custodySettlement')
const {POST,GET}=require('../../app/api/launch/route')

describe('dashboard -> Pump create -> Jito -> receipt recovery (NO BROADCAST)',()=>{
 let dir:string
 const admin=Keypair.generate()
 const id='6d3f5d13-19b8-45d6-b2ec-03413c9d3290'
 const body={
  mode:'pumpfun',requestId:id,
  name:'Jito API QA',symbol:'JAQA',
  description:'No-send dashboard orchestration',
  imageUri:'data:image/png;base64,aGVsbG8=',
  adminPrivateKey:bs58.encode(admin.secretKey),
  // This suite specifically validates the historical classic SPL/PumpPortal
  // path. The new Token-2022 CreateV2 route has separate native acceptance.
  devBuySol:0,snipeCount:0,tokenStandard:'spl',requestConfirmed:true,dryRun:false,
 }
 const req=(data:any)=>({json:async()=>data}) as any
 const statusReq=()=>({
   nextUrl:new URL('http://localhost/api/launch?requestId='+id),
 }) as any
 const oldEnv={
   SESSION_DIR:process.env.SESSION_DIR,
   SESSION_ENCRYPTION_KEY:process.env.SESSION_ENCRYPTION_KEY,
   DRY_RUN:process.env.DRY_RUN,
 }
 beforeEach(()=>{
  jest.clearAllMocks()
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'dashboard-jito-no-broadcast-'))
  process.env.SESSION_DIR=dir
  process.env.SESSION_ENCRYPTION_KEY='8'.repeat(64)
  // This suite mocks every network mutation: explicit simulated live request.
  process.env.DRY_RUN='false'
  getConnection.mockReturnValue({
   getBalance:jest.fn(async()=>10_000_000_000),
   getLatestBlockhash:jest.fn(async()=>({blockhash:Keypair.generate().publicKey.toBase58()})),
  })
 })
 afterEach(()=>{
  for(const key of Object.keys(oldEnv) as Array<keyof typeof oldEnv>){
   if(oldEnv[key]===undefined)delete process.env[key]
   else process.env[key]=oldEnv[key]
  }
  fs.rmSync(dir,{recursive:true,force:true})
 })
 test('server DRY_RUN denies a browser that tries dryRun:false without any send',async()=>{
  process.env.DRY_RUN='true'
  const response=await POST(req(body))
  expect(response.status).toBe(409)
  expect((await response.json()).error).toContain('DRY_RUN_LIVE_LAUNCH_DISABLED')
  expect(getConnection).not.toHaveBeenCalled()
  expect(sendJitoBundle).not.toHaveBeenCalled()
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })

 test('rejects an existing mint in mint-only mode before any wallet backup or broadcast',async()=>{
  const res=await POST(req({...body,mode:'raydium',
   existingMintAddress:Keypair.generate().publicKey.toBase58(),createPool:false}))
  expect(res.status).toBe(400)
  expect(uploadPumpMetadata).not.toHaveBeenCalled()
  expect(sendJitoBundle).not.toHaveBeenCalled()
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('rejects fractional snipe count before a new launch transaction',async()=>{
  const res=await POST(req({...body,snipeCount:1.5}))
  expect(res.status).toBe(400)
  expect(buildSharedPumpCreateTx).not.toHaveBeenCalled()
  expect(sendJitoBundle).not.toHaveBeenCalled()
 })
 test('AMM v4 combined route rejects previews and missing real buy budget before any transfer',async()=>{
  const combined={...body,mode:'raydium',createPool:true,
    existingMintAddress:Keypair.generate().publicKey.toBase58(),snipeCount:2};
  const liveInvalid=await POST(req({...combined,dryRun:false}))
  expect(liveInvalid.status).toBe(400)
  expect((await liveInvalid.json()).error).toContain('AMMV4_INVALID_BUY_SOL_AMOUNT')
  const preview=await POST(req({...combined,dryRun:true,snipeSolPerWallet:0.1}))
  expect(preview.status).toBe(422)
  expect((await preview.json()).error).toContain('AMMV4_ATOMIC_LAUNCH_REQUIRES_REAL_ONCHAIN_TEST')
  const extraOptions=await POST(req({...combined,dryRun:false,
    snipeSolPerWallet:0.1,burnLp:true}))
  expect(extraOptions.status).toBe(422)
  expect((await extraOptions.json()).error).toContain('AMMV4_UNVERIFIED_POST_LAUNCH_OPTION')
  const newMint=await POST(req({...combined,dryRun:false,
    existingMintAddress:undefined,snipeSolPerWallet:0.1}))
  expect(newMint.status).toBe(422)
  expect((await newMint.json()).error).toContain('AMMV4_EXISTING_CLASSIC_SPL_MINT_REQUIRED')
  expect(getConnection).not.toHaveBeenCalled()
  expect(uploadPumpMetadata).not.toHaveBeenCalled()
  expect(buildSharedPumpCreateTx).not.toHaveBeenCalled()
  expect(sendJitoBundle).not.toHaveBeenCalled()
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('Raydium pool-only preview keeps zero purchases and no live sends',async()=>{
   const response=await POST(req({...body,mode:'raydium',
     existingMintAddress:Keypair.generate().publicKey.toBase58(),
     createPool:true,snipeCount:0,dryRun:true,burnLp:false}))
   expect(response.status).toBe(200)
   const result=await response.json()
   expect(result.data.dryRun).toBe(true)
   expect(result.data.snipeCount).toBe(0)
   expect(sendJitoBundle).not.toHaveBeenCalled()
   expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('confirmed Jito creation is journal-linked to same recovery UUID; later fee and retries do not remint',async()=>{
  const stages:string[]=[]
  buildSharedPumpCreateTx.mockImplementation(async()=>{stages.push('create');return {qaOnly:true}})
  sendJitoBundle.mockImplementation(async(_txs:any[],_rpc:any,_admin:any,_tip:any,session:string)=>{
   stages.push('jito')
   expect(session).toBe(id)
   return {status:'landed',bundleId:'NO_BROADCAST_BUNDLE'}
  })
  submitCustodyTransfer.mockImplementation(async()=>{stages.push('fee');return 'NO_BROADCAST_FEE_RECEIPT'})
  const response=await POST(req(body))
  expect(response.status).toBe(200)
  const result=await response.json()
  expect(result.ok).toBe(true)
  expect(result.data.bundleStatus).toBe('landed')
  expect(result.data.recoveryId).toBe(id)
  expect(result.data.platformFeeStatus).toBe('confirmed')
  expect(stages).toEqual(['create','jito','fee'])
  expect(uploadPumpMetadata).toHaveBeenCalledTimes(1)
  expect(buildSharedPumpCreateTx).toHaveBeenCalledTimes(1)
  expect(sendJitoBundle).toHaveBeenCalledTimes(1)
  expect(submitCustodyTransfer).toHaveBeenCalledTimes(1)
  const status=await GET(statusReq()),state=await status.json()
  expect(status.status).toBe(200)
  expect(state.data.state).toBe('confirmed')
  expect(state.data.bundleId).toBe('NO_BROADCAST_BUNDLE')
  expect(state.data.platformFeeSignature).toBe('NO_BROADCAST_FEE_RECEIPT')
  expect(state.data.retryBlocked).toBe(false)
  const replay=await POST(req(body))
  expect(replay.status).toBe(409)
  expect(buildSharedPumpCreateTx).toHaveBeenCalledTimes(1)
  expect(sendJitoBundle).toHaveBeenCalledTimes(1)
 },15000)

 test('Jito HTTP ambiguity remains recoverable and forbids platform fee or second mint',async()=>{
  sendJitoBundle.mockRejectedValue(Error('JITO_SUBMISSION_OUTCOME_UNKNOWN'))
  const first=await POST(req(body))
  const error=await first.json()
  expect(first.status).toBe(500)
  expect(error.recoveryId).toBe(id)
  expect(error.retryBlocked).toBe(true)
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
  const status=await GET(statusReq()),state=await status.json()
  expect(status.status).toBe(200)
  expect(state.data.state).toBe('needs_review')
  expect(state.data.mintAddress).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
  expect(state.data.retryBlocked).toBe(true)
  const replay=await POST(req(body))
  expect(replay.status).toBe(409)
  expect(buildSharedPumpCreateTx).toHaveBeenCalledTimes(1)
  expect(sendJitoBundle).toHaveBeenCalledTimes(1)
  expect(uploadPumpMetadata).toHaveBeenCalledTimes(1)
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 },15000)
})
