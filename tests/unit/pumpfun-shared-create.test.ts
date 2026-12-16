import {
 Keypair,SystemProgram,TransactionMessage,VersionedTransaction,
} from '@solana/web3.js'
import {TOKEN_PROGRAM_ID} from '@solana/spl-token'
import {buildSharedPumpCreateTx} from '../../src/launch/pumpfunSharedCreate'

function candidate(payer:Keypair,mint:Keypair):VersionedTransaction {
 return new VersionedTransaction(new TransactionMessage({
  payerKey:payer.publicKey,
  recentBlockhash:Keypair.generate().publicKey.toBase58(),
  instructions:[SystemProgram.createAccount({
   fromPubkey:payer.publicKey,newAccountPubkey:mint.publicKey,
   lamports:2_039_280,space:82,programId:TOKEN_PROGRAM_ID,
  })],
 }).compileToV0Message())
}

describe('Shared Pump.fun token-create transaction is used by dashboard and CLI',()=>{
 const admin=Keypair.generate(),mint=Keypair.generate()
 const metadata={name:'Shared Mint QA',symbol:'SMQA',uri:'https://gateway.pinata.cloud/ipfs/bafkreif7jegtdgenkxvv4xbkk4o35ivy2rqvwuxpa6wqhkupvng6pi3aoi'}
 const config={devBuySol:0.0001,slippagePercent:5,priorityFeeSol:0.00005}
 test('forwards token data, validates exact signers, and signs returned transaction',async()=>{
  const requested:any[]=[]
  const transport=jest.fn(async(url:string,options:any)=>{
   requested.push({url,body:JSON.parse(options.body)})
   return {ok:true,status:200,arrayBuffer:async()=>candidate(admin,mint).serialize()}
  })
  const tx=await buildSharedPumpCreateTx(admin,mint,metadata,config,transport as any)
  expect(requested).toHaveLength(1)
  expect(requested[0].body.action).toBe('create')
  expect(requested[0].body.tokenMetadata).toEqual(metadata)
  expect(requested[0].body.mint).toBe(mint.publicKey.toBase58())
  expect(requested[0].body.amount).toBe('0.0001')
  expect(tx.message.header.numRequiredSignatures).toBe(2)
  expect(tx.signatures.every(s=>s.some(n=>n!==0))).toBe(true)
 })
 test('never signs a third-party transaction with unexpected signer',async()=>{
  const other=Keypair.generate()
  const transport=jest.fn(async()=>({
   ok:true,arrayBuffer:async()=>candidate(other,mint).serialize()
  }))
  await expect(buildSharedPumpCreateTx(admin,mint,metadata,config,transport as any))
   .rejects.toThrow(/UNSAFE/)
 })
 test('fails closed on bad metadata, amounts or provider error',async()=>{
  const mock=jest.fn()
  await expect(buildSharedPumpCreateTx(admin,mint,{...metadata,uri:'bad'},config,mock as any))
   .rejects.toThrow(/INVALID_METADATA/)
  await expect(buildSharedPumpCreateTx(admin,mint,metadata,{...config,devBuySol:-1},mock as any))
   .rejects.toThrow(/INVALID_AMOUNTS/)
  expect(mock).not.toHaveBeenCalled()
  const offline=jest.fn(async()=>({ok:false,status:503,text:async()=>'upstream offline'}))
  await expect(buildSharedPumpCreateTx(admin,mint,metadata,config,offline as any))
   .rejects.toThrow(/PumpPortal create API 503/)
 })
})
