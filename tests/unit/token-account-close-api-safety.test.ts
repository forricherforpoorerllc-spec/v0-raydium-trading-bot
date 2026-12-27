import {Keypair,PublicKey} from '@solana/web3.js'
import {TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,getAssociatedTokenAddressSync}
 from '@solana/spl-token'
import bs58 from 'bs58'

jest.mock('@/lib/auth',()=>({requireAuth:jest.fn(()=>null)}))
jest.mock('@/lib/rpc',()=>({getConnectionWithFallback:jest.fn()}))
jest.mock('@/src/custodySettlement',()=>({submitCustodyTransfer:jest.fn()}))
jest.mock('@solana/spl-token',()=>{
 const real=jest.requireActual('@solana/spl-token')
 return {...real,getAccount:jest.fn(),getTransferFeeAmount:jest.fn()}
})
const spl=require('@solana/spl-token')
const {getConnectionWithFallback}=require('@/lib/rpc')
const {submitCustodyTransfer}=require('@/src/custodySettlement')
const {POST}=require('../../app/api/token/close-account/route')

describe('Token account closure API — exact ownership and fee safety, NO BROADCAST',()=>{
 const wallet=Keypair.generate(),mint=Keypair.generate().publicKey
 const data={mint:mint.toBase58(),adminPrivateKey:bs58.encode(wallet.secretKey)}
 const req=(value:any)=>({json:async()=>value}) as any
 beforeEach(()=>{
  jest.clearAllMocks()
  process.env.DRY_RUN='true'
  getConnectionWithFallback.mockResolvedValue({
   getAccountInfo:jest.fn(async()=>({owner:TOKEN_2022_PROGRAM_ID})),
  })
  spl.getAccount.mockResolvedValue({
   owner:wallet.publicKey,mint,amount:0n,isFrozen:false,closeAuthority:null,
  })
  spl.getTransferFeeAmount.mockReturnValue({withheldAmount:0n})
 })
 afterEach(()=>{delete process.env.DRY_RUN})

 test.each([TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID])(
  'correct program %p and empty owned ATA returns safe preview, no send',async program=>{
    getConnectionWithFallback.mockResolvedValue({
      getAccountInfo:jest.fn(async()=>({owner:program})),
    })
    const response=await POST(req(data)),json=await response.json()
    const derived=getAssociatedTokenAddressSync(mint,wallet.publicKey,false,program)
    expect(response.status).toBe(200)
    expect(json.data.ata).toBe(derived.toBase58())
    expect(json.data.programId).toBe(program.toBase58())
    expect(json.data.noTransactionSubmitted).toBe(true)
    expect(submitCustodyTransfer).not.toHaveBeenCalled()
  },
 )
 test('rejects active token balance without sending or burning',async()=>{
  spl.getAccount.mockResolvedValue({
   owner:wallet.publicKey,mint,amount:10n,isFrozen:false,closeAuthority:null,
  })
  const response=await POST(req(data)),json=await response.json()
  expect(response.status).toBe(409)
  expect(json.error).toMatch(/TOKENS_REMAIN/)
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('Token-2022 with protocol-withheld fee prepares atomic harvest and close without preview broadcast',async()=>{
  spl.getTransferFeeAmount.mockReturnValue({withheldAmount:101n})
  const response=await POST(req(data)),json=await response.json()
  expect(response.status).toBe(200)
  expect(json.data.protocolWithheldFeesToHarvest).toBe('101')
  expect(json.data.noTransactionSubmitted).toBe(true)
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('foreign account owner, mismatched mint and frozen state all fail closed',async()=>{
  for(const override of [
   {owner:Keypair.generate().publicKey},{mint:Keypair.generate().publicKey},
   {isFrozen:true},{closeAuthority:Keypair.generate().publicKey},
  ]){
   spl.getAccount.mockResolvedValueOnce({
    owner:wallet.publicKey,mint,amount:0n,isFrozen:false,closeAuthority:null,
    ...override,
   })
   const response=await POST(req(data))
   expect(response.status).toBe(409)
   expect(submitCustodyTransfer).not.toHaveBeenCalled()
  }
 })
 test('unsupported mint program cannot be closed',async()=>{
  getConnectionWithFallback.mockResolvedValue({
   getAccountInfo:jest.fn(async()=>({owner:Keypair.generate().publicKey})),
  })
  const response=await POST(req(data))
  expect(response.status).toBe(400)
  expect(spl.getAccount).not.toHaveBeenCalled()
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
 test('never returns private key on valid dry-run',async()=>{
  const response=await POST(req(data))
  const body=JSON.stringify(await response.json())
  expect(body).not.toContain(data.adminPrivateKey)
  expect(submitCustodyTransfer).not.toHaveBeenCalled()
 })
})
