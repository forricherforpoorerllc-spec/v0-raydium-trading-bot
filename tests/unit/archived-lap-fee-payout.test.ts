import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {Connection,Keypair,PublicKey,SystemInstruction} from '@solana/web3.js'
import {accrueFinalizedLapTradeFee,sumOutstandingLapFees,readLapFeePayout,prepareLapFeePayout}
  from '../../src/lapTradeFeeLedger'
import {settleArchivedLapFeeOnRecovery} from '../../src/archivedLapFeePayout'
import {planAtomicCustodySplit} from '../../src/atomicCustodySplit'
import {atomicCustodyPurpose} from '../../src/atomicCustodyReconciliation'
import {readCustodyIntent} from '../../lib/residual-custody-ledger'
import {swapConfig} from '../../src/swapConfig'
jest.mock('../../src/custodySettlement',()=>({submitCustodyTransfer:jest.fn()}))
jest.mock('../../src/custodyJournal',()=>({
  findCustodyAtomicOperation:jest.fn(()=>null),
  markCustodyJournal:jest.fn(),
}))
import {submitCustodyTransfer} from '../../src/custodySettlement'
import {findCustodyAtomicOperation,markCustodyJournal} from '../../src/custodyJournal'

describe('12-hour archived wallet: unpaid 50bps and customer residual paid atomically',()=>{
  const previous={...process.env}
  let dir:string
  const sessionId='archived-lap-fee-qa'
  const retired=Keypair.generate(),custody=Keypair.generate().publicKey
  const feeWallet=swapConfig.PLATFORM_FEE_WALLET
  const tradeSignature='1'.repeat(88),payoutSignature='2'.repeat(88)
  let submitted:any
  const rpc:any={
    getSignatureStatuses:jest.fn(async()=>({value:[{
      confirmationStatus:'finalized',err:null,slot:123,
    }]})),
    getLatestBlockhash:jest.fn(async()=>({
      blockhash:Keypair.generate().publicKey.toBase58(),lastValidBlockHeight:200,
    })),
    getFeeForMessage:jest.fn(async()=>({value:5000})),
    getParsedTransaction:jest.fn(async()=>null),
  }
  const submit=submitCustodyTransfer as jest.Mock
  const existing=findCustodyAtomicOperation as jest.Mock
  beforeEach(async()=>{
    jest.clearAllMocks()
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'archive-fee-payout-'))
    process.env.SESSION_DIR=dir
    process.env.LAP_TRADE_FEE_JOURNAL_DIR=path.join(dir,'.lap-trade-fees')
    existing.mockReturnValue(null)
    submitted=null
    submit.mockImplementation(async(_conn:any,tx:any,signer:any,_others:any,options:any)=>{
      submitted={tx,signer,options}
      return payoutSignature
    })
    rpc.getParsedTransaction.mockImplementation(async(sig:string)=>{
      if(!submitted)return null
      return {
        slot:124,meta:{err:null},transaction:{
          signatures:[sig],
          message:{
            accountKeys:[{pubkey:retired.publicKey,signer:true,writable:true},
              {pubkey:custody,signer:false,writable:true}],
            instructions:submitted.tx.instructions.map((instruction:any)=>{
              const transfer=SystemInstruction.decodeTransfer(instruction)
              return {program:'system',parsed:{type:'transfer',info:{
                source:transfer.fromPubkey.toBase58(),
                destination:transfer.toPubkey.toBase58(),
                lamports:transfer.lamports,
              }}}
            }),
          },
        },
      }
    })
    await accrueFinalizedLapTradeFee({
      owner:retired.publicKey.toBase58(),swapSignature:tradeSignature,swapSlot:123,
      direction:'buy',inputAmountBaseUnits:'200000000',
      netSolDeltaLamports:'-200005000',networkFeeLamports:5000,
    },rpc as Connection,sessionId)
  })
  afterEach(()=>{fs.rmSync(dir,{force:true,recursive:true});process.env={...previous}})
  test('one transaction from archived source pays exactly 0.5% and preserves customer custody',async()=>{
    const res=await settleArchivedLapFeeOnRecovery(
      rpc as Connection,sessionId,retired,custody,1_000_000_000)
    expect(res).toMatchObject({
      signature:payoutSignature,custodyLamports:998995000,feeLamports:1000000,
    })
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submitted.signer.publicKey.toBase58()).toBe(retired.publicKey.toBase58())
    expect(submitted.tx.instructions).toHaveLength(2)
    const [first,second]=submitted.tx.instructions.map(instruction=>SystemInstruction.decodeTransfer(instruction))
    expect(first.fromPubkey.toBase58()).toBe(retired.publicKey.toBase58())
    expect(first.toPubkey.toBase58()).toBe(custody.toBase58())
    expect(String(first.lamports)).toBe('998995000')
    expect(second.toPubkey.toBase58()).toBe(feeWallet)
    expect(String(second.lamports)).toBe('1000000')
    expect(submitted.options.purpose).toMatch(/^atomic_[0-9a-f]{40}$/)
    expect(markCustodyJournal).toHaveBeenCalledWith(
      payoutSignature,'confirmed','Archived 12h lap fee and custody verified',sessionId)
    expect(sumOutstandingLapFees(sessionId,retired.publicKey.toBase58())).toBe(0n)
    const customer=readCustodyIntent(sessionId,retired.publicKey.toBase58())
    expect(customer).toMatchObject({
      accounting:'customer_funds_held',state:'confirmed',
      custodyPayee:custody.toBase58(),signature:payoutSignature,
      lamports:998995000,
    })
  })
  test('paid original fee is not collected again on later residual dust sweep',async()=>{
    await settleArchivedLapFeeOnRecovery(rpc as Connection,sessionId,retired,custody,1_000_000_000)
    const previousCalls=submit.mock.calls.length
    expect(await settleArchivedLapFeeOnRecovery(
      rpc as Connection,sessionId,retired,custody,20_000)).toBeNull()
    expect(submit).toHaveBeenCalledTimes(previousCalls)
  })
  test('a prepared original signed claim is reconciled without a replacement broadcast',async()=>{
    // Create the durable fee intent, then emulate a process crash after the
    // original signed custody transaction was persisted but before it was
    // confirmed or marked paid.
    const intent=prepareLapFeePayout({
      sessionId,wallet:retired.publicKey.toBase58(),
      administrator:custody.toBase58(),payee:feeWallet,
      recoverableLamports:'999995000',
    })
    const plan=planAtomicCustodySplit({
      source:retired.publicKey,administrator:custody,
      platform:new PublicKey(feeWallet),
      recoverableLamports:intent.recoverableLamports,
      accruedFeeLamports:intent.feeLamports,
    })
    submitted={tx:plan.transaction,signer:retired,options:{
      purpose:atomicCustodyPurpose(sessionId,intent.operationId),
    }}
    existing.mockReturnValue({
      state:'unknown',signature:payoutSignature,
      purpose:atomicCustodyPurpose(sessionId,intent.operationId),
    })
    const result=await settleArchivedLapFeeOnRecovery(
      rpc as Connection,sessionId,retired,custody,0)
    expect(result).toMatchObject({
      signature:payoutSignature,custodyLamports:998995000,
      feeLamports:1000000,
    })
    expect(submit).not.toHaveBeenCalled()
    expect(markCustodyJournal).toHaveBeenCalledTimes(1)
    expect(readLapFeePayout(sessionId,retired.publicKey.toBase58())?.state).toBe('paid')
    expect(readCustodyIntent(sessionId,retired.publicKey.toBase58())?.signature).toBe(payoutSignature)
  })
  test('insufficient SOL does not silently waive earned fees',async()=>{
    await expect(settleArchivedLapFeeOnRecovery(
      rpc as Connection,sessionId,retired,custody,100_000))
      .rejects.toThrow('LAP_FEE_INSUFFICIENT_RECOVERABLE_SOL')
    expect(submit).not.toHaveBeenCalled()
    expect(sumOutstandingLapFees(sessionId,retired.publicKey.toBase58())).toBe(1000000n)
  })
})
