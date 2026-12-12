/** End-to-end Token-2022 owned fee-transfer API safety, using actual SDK
 * instruction builder and mocked Solana account state. NEVER broadcasts.
 */
import {Keypair,PublicKey} from '@solana/web3.js'
import {TOKEN_2022_PROGRAM_ID} from '@solana/spl-token'
import bs58 from 'bs58'

jest.mock('@/lib/auth',()=>({requireAuth:jest.fn(()=>null)}))
jest.mock('@/lib/rpc',()=>({getConnectionWithFallback:jest.fn()}))
jest.mock('@/src/custodySettlement',()=>({submitCustodyTransfer:jest.fn()}))
jest.mock('@solana/spl-token',()=>{
 const actual=jest.requireActual('@solana/spl-token')
 return {...actual,
  getMint:jest.fn(),getAccount:jest.fn(),getTransferFeeConfig:jest.fn(),
  calculateEpochFee:jest.fn(),
 }
})
const spl=require('@solana/spl-token')
const {getConnectionWithFallback}=require('@/lib/rpc')
const {submitCustodyTransfer}=require('@/src/custodySettlement')
const {POST}=require('../../app/api/token2022/transfer/route')

describe('Token-2022 fee-aware owned-account transfer — no broadcast',()=>{
 const wallet=Keypair.generate(),mint=Keypair.generate().publicKey
 const src=Keypair.generate().publicKey,dst=Keypair.generate().publicKey
 const body={
  mint:mint.toBase58(),sourceTokenAccount:src.toBase58(),
  destinationTokenAccount:dst.toBase58(),
  adminPrivateKey:bs58.encode(wallet.secretKey),amount:'0.000100',
  expectedFeeBaseUnits:'15',
 }
 const request=(value:any)=>({json:async()=>value}) as any
 const before=process.env.DRY_RUN
 const account=(address:PublicKey,after=false)=>({
  owner:wallet.publicKey,mint,isFrozen:false,tlvData:Buffer.alloc(0),
  amount:address.equals(src)?(after?900n:1000n):(after?85n:0n),
 })
 beforeEach(()=>{
  jest.clearAllMocks()
  process.env.DRY_RUN='true'
  getConnectionWithFallback.mockResolvedValue({
   getAccountInfo:jest.fn(async()=>({owner:TOKEN_2022_PROGRAM_ID})),
   getEpochInfo:jest.fn(async()=>({epoch:444})),
  })
  spl.getMint.mockResolvedValue({decimals:6,tlvData:Buffer.alloc(0)})
  spl.getTransferFeeConfig.mockReturnValue({})
  spl.calculateEpochFee.mockReturnValue(15n)
  spl.getAccount.mockImplementation(async(_conn:any,address:PublicKey)=>account(address))
 })
 afterEach(()=>{
  if(before===undefined)delete process.env.DRY_RUN
  else process.env.DRY_RUN=before
 })
 test('exact fee-aware transfer is constructed and previewed without spending',async()=>{
  const res=await POST(request(body)),payload=await res.json()
  expect(res.status).toBe(200)
  expect(payload.data).toMatchObject({
   dryRun:true,noTransactionSubmitted:true,
   amountBaseUnits:'100',expectedFeeBaseUnits:'15',
   netBaseUnits:'85',epoch:'444',
  })
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('stale fee quote blocks transaction before submission',async()=>{
  const res=await POST(request({...body,expectedFeeBaseUnits:'14'}))
  expect(res.status).toBe(409)
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('another wallet or different mint cannot send through the owned-account route',async()=>{
  spl.getAccount.mockImplementation(async(_conn:any,address:PublicKey)=>({
   ...account(address),owner:Keypair.generate().publicKey,
  }))
  const res=await POST(request(body)),payload=await res.json()
  expect(res.status).toBe(409)
  expect(payload.error).toContain('OWNED_ACCOUNT_VERIFICATION_FAILED')
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('mock-confirmed receipt validates both token balance deltas, one custody send',async()=>{
  process.env.DRY_RUN='false'
  let reads=0
  spl.getAccount.mockImplementation(async(_conn:any,address:PublicKey)=>{
   const after=reads++>=2
   return account(address,after)
  })
  submitCustodyTransfer.mockResolvedValue('NONBROADCAST_RECEIPT')
  const res=await POST(request(body)),payload=await res.json()
  expect(res.status).toBe(200)
  expect(payload.data.signature).toBe('NONBROADCAST_RECEIPT')
  expect(submitCustodyTransfer).toHaveBeenCalledTimes(1)
  const [conn,tx,signer,signers,opts]=submitCustodyTransfer.mock.calls[0]
  expect(tx.instructions).toHaveLength(1)
  expect(tx.instructions[0].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(signer.publicKey.toBase58()).toBe(wallet.publicKey.toBase58())
  expect(signers).toEqual([])
  expect(opts.sessionId).toContain('token2022_transfer_')
 })
 test('confirmed send with uncertain post-balance readback returns receipt, not a second send',async()=>{
  process.env.DRY_RUN='false'
  submitCustodyTransfer.mockResolvedValue('ORIGINAL_NONBROADCAST_RECEIPT')
  const res=await POST(request(body)),payload=await res.json()
  expect(res.status).toBe(409)
  expect(payload.signature).toBe('ORIGINAL_NONBROADCAST_RECEIPT')
  expect(payload.requiresReceiptReview).toBe(true)
  expect(submitCustodyTransfer).toHaveBeenCalledTimes(1)
 })
})
