import {Connection,Keypair} from '@solana/web3.js'
jest.mock('../../src/lapTradeFeeLedger',()=>({
  accrueFinalizedLapTradeFee:jest.fn(),
  sumOutstandingLapFees:jest.fn(()=>0n),
}))
import {executeApprovedUnifiedSpotPlan,UnifiedSpotPlan,UnifiedSpotRouterDeps} from '../../src/unifiedSpotRouter'
import {accrueFinalizedLapTradeFee,sumOutstandingLapFees} from '../../src/lapTradeFeeLedger'
import {swapConfig} from '../../src/swapConfig'
const owner=Keypair.generate(),mint=Keypair.generate().publicKey.toBase58()
const SOL='So11111111111111111111111111111111111111112'
function order(direction:'buy'|'sell'):UnifiedSpotPlan {
  const request={owner:owner.publicKey.toBase58(),direction,tokenMint:mint,
    inputAmountBaseUnits:'100000000',tokenDecimals:9}
  const now=Date.now()
  const quote={venue:'jupiter-build' as const,router:'metis' as const,
    inputMint:direction==='buy'?SOL:mint,outputMint:direction==='buy'?mint:SOL,
    inputAmountBaseUnits:'100000000',expectedOutputBaseUnits:'200000000',
    estimatedNativeFeeLamports:'5000',observedAtMs:now}
  const forward={request,selectedQuote:quote,checkedAt:now,quotes:[quote],
    selection:{venue:'jupiter-build' as const,router:'metis' as const,
      comparedCount:1,score:'99500',reason:'only-executable'},
    candidate:{venue:'jupiter-build'},unavailable:[],
  } as any
  return {kind:'executable-quote',request,forward,
    selectedVenue:'jupiter-build',comparedVenues:1,checkedAt:now,
    estimatedOutputBaseUnits:'200000000',estimatedNetworkFeeLamports:'5000',
    estimatedPlatformFeeLamports:direction==='buy'?'500000':'1000000'}
}
const receipt=(direction:'buy'|'sell')=>({
  venue:'jupiter-build' as const,router:'metis',direction,
  signature:'1'.repeat(88),slot:2345,feeLamports:5000,
  tokenDeltaBaseUnits:direction==='buy'?'200000000':'-100000000',
  netSolDeltaLamports:direction==='buy'?'-100005000':'199995000',
  explorerUrl:'https://solscan.io/tx/'+ '1'.repeat(88),
})
describe('unified router accrues 50bps in laps, never sends a separate fee transaction',()=>{
  const accrue=accrueFinalizedLapTradeFee as jest.Mock
  const outstanding=sumOutstandingLapFees as jest.Mock
  const rpc={getBalance:jest.fn(async()=>1_000_000_000)} as unknown as Connection
  beforeEach(()=>{
    jest.clearAllMocks()
    outstanding.mockReturnValue(0n)
    accrue.mockImplementation(async(item:any,_conn:any,sessionId:string)=>({
      version:1,sessionId,owner:item.owner,swapSignature:item.swapSignature,
      swapSlot:item.swapSlot,direction:item.direction,notionalLamports:'100000000',
      feeLamports:item.direction==='buy'?'500000':'1000000',
      payee:swapConfig.PLATFORM_FEE_WALLET,state:'accrued',
    }))
  })
  test.each(['buy','sell'] as const)('%s is accrued after verified receipt, no separate fee payment',async direction=>{
    const plan=order(direction),r=receipt(direction)
    const executeForward=jest.fn(async()=>({plan:(plan as any).forward,receipt:r}))
    const collectFee=jest.fn()
    const deps={executeForward,collectFee,
      assertNoPendingFee:jest.fn(),reconcilePendingFee:jest.fn(async()=>undefined),
    } as unknown as UnifiedSpotRouterDeps
    const result=await executeApprovedUnifiedSpotPlan(plan,owner,rpc,{
      approvedFeeBps:50,sessionId:'lap-1',settlementMode:'lap',
    },deps,'lap-1')
    expect(result.receipt.signature).toBe(r.signature)
    expect(result.platformFee).toMatchObject({
      state:'accrued',signature:'',swapSignature:r.signature,
      feeLamports:direction==='buy'?'500000':'1000000',
    })
    expect(collectFee).not.toHaveBeenCalled()
    expect(accrue).toHaveBeenCalledWith({
      owner:owner.publicKey.toBase58(),direction,
      swapSignature:r.signature,swapSlot:2345,
      inputAmountBaseUnits:'100000000',
      netSolDeltaLamports:r.netSolDeltaLamports,networkFeeLamports:5000,
    },rpc,'lap-1')
  })
  test('existing unpaid fees must remain reserved from next buy budget',async()=>{
    outstanding.mockReturnValue(990_000_000n)
    const plan=order('buy')
    const executeForward=jest.fn()
    const deps={executeForward,collectFee:jest.fn(),
      assertNoPendingFee:jest.fn(),reconcilePendingFee:jest.fn(async()=>undefined),
    } as unknown as UnifiedSpotRouterDeps
    await expect(executeApprovedUnifiedSpotPlan(plan,owner,rpc,{
      approvedFeeBps:50,sessionId:'lap-1',settlementMode:'lap',
    },deps,'lap-1')).rejects.toThrow('FEE_RESERVE_INSUFFICIENT')
    expect(executeForward).not.toHaveBeenCalled()
  })
})
