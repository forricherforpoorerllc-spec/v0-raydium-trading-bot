import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {Keypair,Connection,SystemInstruction} from '@solana/web3.js'
import {quoteSpotTradeFee} from '../../src/spotTradeFeePolicy'
import {swapConfig} from '../../src/swapConfig'
import {
  accrueFinalizedLapTradeFee,listOutstandingLapFees,sumOutstandingLapFees,
  prepareLapFeePayout,readLapFeePayout,markLapFeePayoutPaid,
} from '../../src/lapTradeFeeLedger'
jest.mock('../../src/atomicCustodyReconciliation',()=>({
  submitOrReconcileAtomicCustodyOperation:jest.fn(),
}))
import {submitOrReconcileAtomicCustodyOperation} from '../../src/atomicCustodyReconciliation'
import {settleAccruedLapFeeOnReturn} from '../../src/lapFeeCustodyPayout'

describe('0.5% per-finalized-swap fee settled once on lap wallet return',()=>{
  const previous={...process.env}
  let dir:string
  const sessionId='fee-lap-test'
  const admin=Keypair.generate(),wallet=Keypair.generate()
  const payee=swapConfig.PLATFORM_FEE_WALLET
  const buySig='1'.repeat(88),sellSig='2'.repeat(88),payoutSig='3'.repeat(88)
  const rpc:any={
    getSignatureStatuses:jest.fn(async()=>({value:[{
      confirmationStatus:'finalized',err:null,slot:123,
    }]})),
  }
  const buy=()=>({
    owner:wallet.publicKey.toBase58(),swapSignature:buySig,swapSlot:123,
    direction:'buy' as const,inputAmountBaseUnits:'100000000',
    netSolDeltaLamports:'-100005000',networkFeeLamports:5000,
  })
  const sell=()=>({
    owner:wallet.publicKey.toBase58(),swapSignature:sellSig,swapSlot:123,
    direction:'sell' as const,inputAmountBaseUnits:'10000',
    netSolDeltaLamports:'198000000',networkFeeLamports:5000,
  })
  beforeEach(()=>{
    jest.clearAllMocks()
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'lap-fee-ledger-'))
    process.env.SESSION_DIR=dir
    process.env.LAP_TRADE_FEE_JOURNAL_DIR=path.join(dir,'.lap-trade-fees')
  })
  afterEach(()=>{fs.rmSync(dir,{force:true,recursive:true});process.env={...previous}})
  test('50bps exact on executed buy SOL and gross finalized sell SOL',()=>{
    expect(quoteSpotTradeFee('buy','100000000').feeLamports).toBe('500000')
    expect(quoteSpotTradeFee('sell','198005000').feeLamports).toBe('990025')
  })
  test('duplicates with same original swap signature do not create a second charge',async()=>{
    const first=await accrueFinalizedLapTradeFee(buy(),rpc as Connection,sessionId)
    const second=await accrueFinalizedLapTradeFee(buy(),rpc as Connection,sessionId)
    expect(first).toEqual(second)
    expect(rpc.getSignatureStatuses).toHaveBeenCalledTimes(1)
    expect(sumOutstandingLapFees(sessionId,wallet.publicKey.toBase58())).toBe(500000n)
    await expect(accrueFinalizedLapTradeFee({
      ...buy(),inputAmountBaseUnits:'200000000',
    },rpc as Connection,sessionId)).rejects.toThrow('DUPLICATE_TRADE_CONFLICT')
  })
  test('no accrual for unfinalized or failed swap signatures',async()=>{
    rpc.getSignatureStatuses.mockResolvedValueOnce({value:[null]})
    await expect(accrueFinalizedLapTradeFee(
      buy(),rpc as Connection,sessionId)).rejects.toThrow('SWAP_FINALITY_UNVERIFIED')
    expect(listOutstandingLapFees(sessionId,wallet.publicKey.toBase58())).toHaveLength(0)
  })
  test('multiple buys/sells aggregate without charging redistribution',async()=>{
    await accrueFinalizedLapTradeFee(buy(),rpc as Connection,sessionId)
    await accrueFinalizedLapTradeFee(sell(),rpc as Connection,sessionId)
    const intent=prepareLapFeePayout({
      sessionId,wallet:wallet.publicKey.toBase58(),
      administrator:admin.publicKey.toBase58(),payee,
      recoverableLamports:'500000000',
    })
    expect(intent.feeLamports).toBe('1490025')
    expect(intent.swapSignatures).toEqual([buySig,sellSig])
    expect(intent.state).toBe('prepared')
    expect(readLapFeePayout(sessionId,wallet.publicKey.toBase58())).toEqual(intent)
    expect(listOutstandingLapFees(sessionId,wallet.publicKey.toBase58())).toHaveLength(2)
  })
  test('one atomic payout sends exact admin proceeds + 50bps fees, marks both paid',async()=>{
    await accrueFinalizedLapTradeFee(buy(),rpc as Connection,sessionId)
    await accrueFinalizedLapTradeFee(sell(),rpc as Connection,sessionId)
    const submit=submitOrReconcileAtomicCustodyOperation as jest.Mock
    submit.mockImplementation(async(_conn:any,plan:any)=>{
      expect(plan.transaction.instructions).toHaveLength(2)
      const transfers=plan.transaction.instructions.map(instruction=>SystemInstruction.decodeTransfer(instruction))
      expect(transfers[0].toPubkey.toBase58()).toBe(admin.publicKey.toBase58())
      expect(transfers[1].toPubkey.toBase58()).toBe(payee)
      expect(String(transfers[0].lamports)).toBe('498509975')
      expect(String(transfers[1].lamports)).toBe('1490025')
      return {signature:payoutSig,slot:123,administratorLamports:'498509975',platformLamports:'1490025'}
    })
    const receipt=await settleAccruedLapFeeOnReturn(
      rpc as Connection,sessionId,wallet,admin,500000000)
    expect(receipt?.signature).toBe(payoutSig)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(sumOutstandingLapFees(sessionId,wallet.publicKey.toBase58())).toBe(0n)
    expect(readLapFeePayout(sessionId,wallet.publicKey.toBase58())?.state).toBe('paid')
    await settleAccruedLapFeeOnReturn(rpc as Connection,sessionId,wallet,admin,0)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(()=>markLapFeePayoutPaid(
      readLapFeePayout(sessionId,wallet.publicKey.toBase58())!,'4'.repeat(88)))
      .toThrow('SIGNATURE_CHANGED')
  })
  test('a fee exceeding recoverable SOL cannot be silently skipped',async()=>{
    await accrueFinalizedLapTradeFee(buy(),rpc as Connection,sessionId)
    await expect(settleAccruedLapFeeOnReturn(
      rpc as Connection,sessionId,wallet,admin,100000))
      .rejects.toThrow('INSUFFICIENT_RECOVERABLE_SOL')
    expect(sumOutstandingLapFees(sessionId,wallet.publicKey.toBase58())).toBe(500000n)
    expect(submitOrReconcileAtomicCustodyOperation).not.toHaveBeenCalled()
  })
})
