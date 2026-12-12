/**
 * PumpPortal response security and current Pump IDL regression.
 * Uses synthetic transactions and disposable keys; never sends RPC.
 */
import {
  Keypair, PublicKey, TransactionInstruction, TransactionMessage,
  VersionedTransaction, SystemProgram, ComputeBudgetProgram,
} from '@solana/web3.js'
import { createTransferInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token'
import { assertPumpPortalTradeIntent } from '../../src/pumpPortalSafety'
import { pumpPortalPoolForVenue } from '../../src/RaydiumSwap'

const PUMP = new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P')
const AMM = new PublicKey('pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA')
const WSOL = new PublicKey('So11111111111111111111111111111111111111112')
const signer = Keypair.generate()
const mint = Keypair.generate().publicKey
const pool = Keypair.generate().publicKey
const [curve] = PublicKey.findProgramAddressSync([Buffer.from('bonding-curve'), mint.toBuffer()],PUMP)
const rpc:any = { getAddressLookupTable: jest.fn(async()=>({value:null})) }
const u64=(amount:bigint)=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(amount);return b}
function trade(venue:'bonding-curve'|'pump-amm',side:'buy'|'sell',amount:bigint,override?:PublicKey){
  const program=venue==='bonding-curve'?PUMP:AMM
  const disc=side==='buy' ? (venue==='bonding-curve'?'e1f7501ed5b38488':'c2ab1c46684d5b2f') :
    (venue==='bonding-curve'?'1c92de7726c469d5':'5df6823ce7e940b2')
  const keys=[override??(venue==='bonding-curve'?curve:pool),mint,signer.publicKey].map(pubkey=>({
    pubkey, isSigner:pubkey.equals(signer.publicKey), isWritable:true
  }))
  return new TransactionInstruction({
    programId:program,keys,
    data:Buffer.concat([Buffer.from(disc,'hex'),u64(amount),u64(500n)]),
  })
}
function tx(instructions:TransactionInstruction[], payer=signer.publicKey){
  return new VersionedTransaction(new TransactionMessage({
    payerKey:payer,recentBlockhash:Keypair.generate().publicKey.toBase58(),instructions,
  }).compileToV0Message())
}
function expectIntent(venue:'bonding-curve'|'pump-amm',side:'buy'|'sell',instructions:TransactionInstruction[],payer=signer.publicKey){
  return assertPumpPortalTradeIntent(tx(instructions,payer),rpc,{
    venue,direction:side,mint:mint.toBase58(),pairAddress:pool.toBase58(),
    signer:signer.publicKey,buySol:.01,sellTokenBaseUnits:1000n,slippageFraction:.05,
  })
}

describe('PumpPortal unsigned transaction boundary',()=>{
  test('pins the verified venue instead of allowing auto-routing',()=>{
    expect(pumpPortalPoolForVenue('bonding-curve')).toBe('pump')
    expect(pumpPortalPoolForVenue('pump-amm')).toBe('pump-amm')
    expect(()=>pumpPortalPoolForVenue('unknown' as any)).toThrow(/Unsupported/)
  })

  test.each(['bonding-curve','pump-amm'] as const)('%s buy and sell signatures match current IDLs',async venue=>{
    await expect(expectIntent(venue,'buy',[trade(venue,'buy',9000000n)])).resolves.toBeUndefined()
    await expect(expectIntent(venue,'sell',[trade(venue,'sell',1000n)])).resolves.toBeUndefined()
  })

  test('rejects wrong program, unexpected venue and altered mint/pool',async()=>{
    await expect(expectIntent('pump-amm','buy',[trade('bonding-curve','buy',9000000n)])).rejects.toThrow(/unapproved|unexpected/)
    await expect(expectIntent('pump-amm','buy',[trade('pump-amm','buy',9000000n,Keypair.generate().publicKey)])).rejects.toThrow(/mint, verified pool/)
    await expect(expectIntent('bonding-curve','sell',[trade('bonding-curve','buy',100n)])).rejects.toThrow(/wrong-direction/)
  })

  test('rejects inflated buy and sell amounts before signing',async()=>{
    await expect(expectIntent('bonding-curve','buy',[trade('bonding-curve','buy',500000000n)])).rejects.toThrow(/exceeds authorized/)
    await expect(expectIntent('pump-amm','sell',[trade('pump-amm','sell',1001n)])).rejects.toThrow(/exceeds authorization/)
  })

  test('rejects extra arbitrary executable programs and multiple trades',async()=>{
    const malicious=new TransactionInstruction({
      programId:Keypair.generate().publicKey,keys:[],data:Buffer.from([1]),
    })
    await expect(expectIntent('bonding-curve','buy',[malicious,trade('bonding-curve','buy',9000000n)])).rejects.toThrow(/unapproved executable/)
    await expect(expectIntent('pump-amm','sell',[trade('pump-amm','sell',100n),trade('pump-amm','sell',100n)])).rejects.toThrow(/exactly one/)
  })

  test('direct SPL transfers and excessive extra SOL payments are rejected',async()=>{
    const tokenTransfer=createTransferInstruction(Keypair.generate().publicKey,Keypair.generate().publicKey,signer.publicKey,10)
    await expect(expectIntent('bonding-curve','buy',[tokenTransfer,trade('bonding-curve','buy',9000000n)])).rejects.toThrow(/unapproved direct SPL/)
    const drain=SystemProgram.transfer({fromPubkey:signer.publicKey,toPubkey:Keypair.generate().publicKey,lamports:100000000})
    await expect(expectIntent('pump-amm','buy',[drain,trade('pump-amm','buy',9000000n)])).rejects.toThrow(/extra SOL debits/)
  })

  test('a small extra payment and authorized WSOL-ATA funding do not block a genuine pool buy',async()=>{
    const wrap=SystemProgram.transfer({
      fromPubkey:signer.publicKey,toPubkey:getAssociatedTokenAddressSync(WSOL,signer.publicKey),
      lamports:10000000,
    })
    const fee=SystemProgram.transfer({
      fromPubkey:signer.publicKey,toPubkey:Keypair.generate().publicKey,lamports:50000,
    })
    await expect(expectIntent('pump-amm','buy',[wrap,fee,trade('pump-amm','buy',9000000n)])).resolves.toBeUndefined()
  })

  test('blocks malicious compute-budget priority fee escalation', async()=>{
    const price=SystemProgram.programId // harmless reference to ensure fixture program setup
    const highPrice=ComputeBudgetProgram.setComputeUnitPrice({microLamports:500_000_000})
    const sanePrice=ComputeBudgetProgram.setComputeUnitPrice({microLamports:10_000})
    await expect(expectIntent('bonding-curve','buy',[highPrice,trade('bonding-curve','buy',9000000n)]))
      .rejects.toThrow(/priority fee exceeds/)
    await expect(expectIntent('bonding-curve','buy',[sanePrice,trade('bonding-curve','buy',9000000n)]))
      .resolves.toBeUndefined()
  })
  
  test('rejects unrequested signer and incomplete trade',async()=>{
    await expect(expectIntent('pump-amm','buy',[trade('pump-amm','buy',9000000n)],Keypair.generate().publicKey)).rejects.toThrow(/unexpected signer/)
    await expect(expectIntent('bonding-curve','buy',[])).rejects.toThrow(/exactly one/)
  })
})
