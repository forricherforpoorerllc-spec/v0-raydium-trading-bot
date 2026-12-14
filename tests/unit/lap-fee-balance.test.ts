import {Connection,Keypair} from '@solana/web3.js'
import {
  LAP_BUY_SETTLEMENT_MARGIN_LAMPORTS,
  netLapWalletLamports,maxLapBuyLamports,lapWalletDisplaySol,
  getLapWalletSpendableSol,getLapBuyBudgetSol,
} from '../../src/lapFeeBalance'
import {sumOutstandingLapFees} from '../../src/lapTradeFeeLedger'
import {swapConfig} from '../../src/swapConfig'

jest.mock('../../src/lapTradeFeeLedger',()=>({
  sumOutstandingLapFees:jest.fn(),
}))
describe('one wallet balance + 0.5% protected lap buying budget',()=>{
  const sum=sumOutstandingLapFees as jest.Mock
  const owner=Keypair.generate().publicKey
  const rpc={getBalance:jest.fn(async()=>500_000_000)} as unknown as Connection
  const oldDry=swapConfig.DRY_RUN
  beforeEach(()=>{
    jest.clearAllMocks()
    sum.mockReturnValue(25_000_000n)
    ;(swapConfig as any).DRY_RUN=false
  })
  afterAll(()=>{;(swapConfig as any).DRY_RUN=oldDry})
  test('one displayed balance already deducts 0.5% accrued fees',async()=>{
    expect(lapWalletDisplaySol(500_000_000,25_000_000n)).toBe(0.475)
    expect(await getLapWalletSpendableSol(rpc,owner,'qa-lap')).toBe(0.475)
    expect(sum).toHaveBeenCalledWith('qa-lap',owner.toBase58())
  })
  test('buy budget protects existing accrued fees, the new fee and network margin',async()=>{
    const amount=await getLapBuyBudgetSol(rpc,owner,'qa-lap')
    expect(amount).toBeGreaterThan(0)
    const rawInput=BigInt(Math.floor(amount*1e9))
    const newFee=(rawInput*50n+9999n)/10000n
    expect(rawInput+newFee+LAP_BUY_SETTLEMENT_MARGIN_LAMPORTS+25_000_000n)
      .toBeLessThanOrEqual(500_000_000n)
    expect(maxLapBuyLamports(475_000_000n)).toBeGreaterThan(0n)
  })
  test('wallet stops opening buys as soon as owed fees approach spendable SOL',async()=>{
    sum.mockReturnValue(490_000_000n)
    expect(await getLapWalletSpendableSol(rpc,owner,'qa-lap')).toBe(0.01)
    expect(await getLapBuyBudgetSol(rpc,owner,'qa-lap')).toBe(0)
    expect(maxLapBuyLamports(16_000_000n)).toBe(0n)
  })
  test('an exhausted wallet displays zero; fees are not forgiven',async()=>{
    sum.mockReturnValue(600_000_000n)
    expect(netLapWalletLamports(500_000_000,600_000_000n)).toBe(0n)
    expect(await getLapWalletSpendableSol(rpc,owner,'qa-lap')).toBe(0)
    expect(await getLapBuyBudgetSol(rpc,owner,'qa-lap')).toBe(0)
    expect(sum).toHaveBeenCalled()
  })
  test('ledger/RPC failures cannot silently pretend the fees were zero',async()=>{
    sum.mockImplementationOnce(()=>{throw Error('LEDGER_NOT_AVAILABLE')})
    await expect(getLapWalletSpendableSol(rpc,owner,'qa-lap'))
      .rejects.toThrow('LEDGER_NOT_AVAILABLE')
    ;(rpc.getBalance as jest.Mock).mockRejectedValueOnce(Error('RPC_UNAVAILABLE'))
    await expect(getLapBuyBudgetSol(rpc,owner,'qa-lap'))
      .rejects.toThrow('RPC_UNAVAILABLE')
  })
  test('invalid or unsafe lamport balances fail without signing',()=>{
    expect(()=>netLapWalletLamports(-1,0n)).toThrow('LAP_BALANCE_INVALID')
    expect(()=>netLapWalletLamports(Number.MAX_SAFE_INTEGER+1,0n))
      .toThrow('LAP_BALANCE_INVALID')
    expect(()=>maxLapBuyLamports(0n,-1n)).toThrow('LAP_BUY_INVALID')
  })
})
