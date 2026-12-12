import {Keypair,PublicKey} from '@solana/web3.js'
import {TOKEN_2022_PROGRAM_ID,getAssociatedTokenAddressSync} from '@solana/spl-token'
import bs58 from 'bs58'

jest.mock('@/lib/auth',()=>({requireAuth:jest.fn(()=>null)}))
jest.mock('@/lib/rpc',()=>({getConnectionWithFallback:jest.fn()}))
jest.mock('@/src/custodySettlement',()=>({submitCustodyTransfer:jest.fn()}))
jest.mock('@solana/spl-token',()=>{
 const real=jest.requireActual('@solana/spl-token')
 return {...real,
  getMint:jest.fn(),getAccount:jest.fn(),getTransferFeeConfig:jest.fn(),
  getTransferFeeAmount:jest.fn(),
 }
})
const spl=require('@solana/spl-token')
const {getConnectionWithFallback}=require('@/lib/rpc')
const {submitCustodyTransfer}=require('@/src/custodySettlement')
const {POST}=require('../../app/api/token2022/withdraw-fees/route')

describe('Token-2022 withheld-fee authority API — reject unsafe sends, no broadcast',()=>{
 const owner=Keypair.generate(),mint=Keypair.generate().publicKey
 const src=Keypair.generate().publicKey
 const dest=getAssociatedTokenAddressSync(mint,owner.publicKey,false,TOKEN_2022_PROGRAM_ID)
 const body={mint:mint.toBase58(),sourceTokenAccount:src.toBase58(),
  adminPrivateKey:bs58.encode(owner.secretKey)}
 const request=(data:any)=>({json:async()=>data}) as any
 beforeEach(()=>{
  jest.clearAllMocks()
  process.env.DRY_RUN='true'
  getConnectionWithFallback.mockResolvedValue({
   getAccountInfo:jest.fn(async()=>({owner:TOKEN_2022_PROGRAM_ID})),
  })
  spl.getMint.mockResolvedValue({} as any)
  spl.getTransferFeeConfig.mockReturnValue({
   withdrawWithheldAuthority:owner.publicKey,
   transferFeeConfigAuthority:owner.publicKey,
  })
  spl.getAccount.mockImplementation(async(_conn:any,addr:PublicKey)=>({
   mint,owner:owner.publicKey,
   amount:0n,isFrozen:false,
  }))
  spl.getTransferFeeAmount.mockReturnValue({withheldAmount:100n})
 })
 afterEach(()=>{delete process.env.DRY_RUN})

 test('signed operation is not attempted during a valid read-only dry run',async()=>{
  const res=await POST(request(body)),json=await res.json()
  expect(res.status).toBe(200)
  expect(json.data.noTransactionSubmitted).toBe(true)
  expect(json.data.withheldBaseUnits).toBe('100')
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('wrong withdrawal authority blocks before any construction',async()=>{
  spl.getTransferFeeConfig.mockReturnValue({withdrawWithheldAuthority:Keypair.generate().publicKey})
  const res=await POST(request(body))
  expect(res.status).toBe(403)
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('refuses fee withdrawal from a third-party token account even when mint authority matches',async()=>{
  spl.getAccount.mockImplementation(async(_conn:any,addr:PublicKey)=>({
   mint,owner:addr.equals(dest)?owner.publicKey:Keypair.generate().publicKey,
   amount:0n,isFrozen:false,
  }))
  const res=await POST(request(body))
  expect(res.status).toBe(403)
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('permits read-only withdrawal when both mint and source owner match',async()=>{
  spl.getAccount.mockImplementation(async()=>({
   mint,owner:owner.publicKey,amount:0n,isFrozen:false,
  }))
  const res=await POST(request(body)),json=await res.json()
  expect(res.status).toBe(200)
  expect(json.data.noTransactionSubmitted).toBe(true)
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('no pending withheld fees blocks sending',async()=>{
  spl.getTransferFeeAmount.mockReturnValue({withheldAmount:0n})
  const res=await POST(request(body))
  expect(res.status).toBe(409)
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('confirmed mocked withdrawal uses custody journal and one Token-2022 instruction',async()=>{
  process.env.DRY_RUN='false'
  spl.getTransferFeeAmount
   .mockReturnValueOnce({withheldAmount:100n})
   .mockReturnValueOnce({withheldAmount:0n})
  submitCustodyTransfer.mockResolvedValue('QA_NON_BROADCAST_WITHDRAWAL')
  const res=await POST(request(body)),payload=await res.json()
  expect(res.status).toBe(200)
  expect(payload.data).toMatchObject({
   recoveredBaseUnits:'100',signature:'QA_NON_BROADCAST_WITHDRAWAL',
   destinationCreated:false,
  })
  expect(submitCustodyTransfer).toHaveBeenCalledTimes(1)
  const [conn,tx,signer,signers,options]=submitCustodyTransfer.mock.calls[0]
  expect(tx.instructions).toHaveLength(1)
  expect(tx.instructions[0].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true)
  expect(signer.publicKey.toBase58()).toBe(owner.publicKey.toBase58())
  expect(signers).toEqual([])
  expect(options.sessionId).toContain('token2022_withheld_')
 })
 test('uncertain readback after one send returns a review warning and never replays',async()=>{
  process.env.DRY_RUN='false'
  spl.getTransferFeeAmount.mockReturnValue({withheldAmount:100n})
  submitCustodyTransfer.mockResolvedValue('QA_UNCERTAIN_RECEIPT')
  const res=await POST(request(body)),payload=await res.json()
  expect(res.status).toBe(500)
  expect(payload.requiresReceiptReview).toBe(true)
  expect(payload.error).toContain('WITHHELD_WITHDRAW_RECEIPT_UNCERTAIN_QA_UNCERTAIN_RECEIPT')
  expect(submitCustodyTransfer).toHaveBeenCalledTimes(1)
 })
 test('owner destination cannot be source of the same withdrawal',async()=>{
  const res=await POST(request({...body,sourceTokenAccount:dest.toBase58()}))
  expect(res.status).toBe(400)
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
})
