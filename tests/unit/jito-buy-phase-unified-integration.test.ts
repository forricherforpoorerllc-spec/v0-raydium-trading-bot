/** Regression of the REAL existing Jito buy-loop orchestration.
 * External unified router is mocked: no RPC or broadcast.
 */
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'
import {swapConfig} from '../../src/swapConfig'
import {executeApprovedUnifiedJitoBuyBundle} from '../../src/unifiedSpotRouter'
import {
  loadTradingConfig,routedJitoBuyPhase,setTradingEventCallback,
} from '../../src/startTrading'
import type RaydiumSwap from '../../src/RaydiumSwap'

// This suite tests Jito group orchestration; the exact fee-net budget and
// threshold math are independently tested by lap-fee-balance.test.ts.
jest.mock('../../src/lapFeeBalance',()=>({
  getLapBuyBudgetSol:jest.fn(async()=>0.15),
}))
jest.mock('../../src/unifiedSpotRouter',()=>({
  executeApprovedUnifiedSpotOrder:jest.fn(),
  executeApprovedUnifiedJitoBuyBundle:jest.fn(),
}))
const group=executeApprovedUnifiedJitoBuyBundle as jest.Mock
const ownerKeys=Array.from({length:4},()=>Keypair.generate())
const admin=Keypair.generate()
const mint=Keypair.generate().publicKey.toBase58()
const wallets=ownerKeys.map((key,i)=>{
  const directSwap=jest.fn(async()=>{throw Error('LEGACY_DIRECT_SWAP_MUST_NOT_BE_CALLED')})
  const buildTx=jest.fn(async()=>{throw Error('LEGACY_JITO_BUILD_TX_MUST_NOT_BE_CALLED')})
  const swap={
    keypair:key,connection:{},getBalance:jest.fn(async()=>1),
    swap:directSwap,buildTx,
  } as unknown as RaydiumSwap
  return {swap,number:i+1,directSwap,buildTx}
})

describe('legacy Jito buy phase now calls one approved group router',()=>{
  const envKeys=[
    'TOKEN_ADDRESS','BOT_SESSION_ID','ADMIN_WALLET_PRIVATE_KEY',
    ...ownerKeys.map((_,i)=>'WALLET_PRIVATE_KEY_'+(i+1)),
  ]
  const originalEnv=new Map<string,string|undefined>()
  const old={
    buyDuration:swapConfig.buyDuration,
    loopInterval:swapConfig.loopInterval,
    jitter:swapConfig.LAP_DURATION_JITTER_PERCENT,
    min:swapConfig.minPercentage,max:swapConfig.maxPercentage,
    dry:swapConfig.DRY_RUN,jito:swapConfig.JITO_ENABLED,
  }
  let events:any[]
  beforeEach(()=>{
    jest.restoreAllMocks()
    group.mockReset()
    events=[]
    for(const key of envKeys)originalEnv.set(key,process.env[key])
    process.env.TOKEN_ADDRESS=mint
    process.env.BOT_SESSION_ID='funded_jito_group_test'
    process.env.ADMIN_WALLET_PRIVATE_KEY=bs58.encode(admin.secretKey)
    for(let i=0;i<ownerKeys.length;i++){
      process.env['WALLET_PRIVATE_KEY_'+(i+1)]=bs58.encode(ownerKeys[i].secretKey)
    }
    swapConfig.buyDuration=5000
    swapConfig.loopInterval=1
    swapConfig.LAP_DURATION_JITTER_PERCENT=0
    swapConfig.minPercentage=5
    swapConfig.maxPercentage=10
    swapConfig.DRY_RUN=false
    swapConfig.JITO_ENABLED=true
    loadTradingConfig()
    setTradingEventCallback((type,data)=>events.push({type,...data}))
    jest.spyOn(Math,'random').mockReturnValue(0)
    let calls=0
    jest.spyOn(Date,'now').mockImplementation(()=>++calls===1?0:1000)
    for(const w of wallets){w.directSwap.mockClear();w.buildTx.mockClear()}
  })
  afterEach(()=>{
    jest.restoreAllMocks()
    setTradingEventCallback(()=>{})
    swapConfig.buyDuration=old.buyDuration
    swapConfig.loopInterval=old.loopInterval
    swapConfig.LAP_DURATION_JITTER_PERCENT=old.jitter
    swapConfig.minPercentage=old.min
    swapConfig.maxPercentage=old.max
    swapConfig.DRY_RUN=old.dry
    swapConfig.JITO_ENABLED=old.jito
    for(const [key,value] of originalEnv){
      if(value===undefined)delete process.env[key]
      else process.env[key]=value
    }
    originalEnv.clear()
  })

  test('four children are signed by unified router, ONE admin tip, four fee-verified events',async()=>{
    const tradingFlag={value:true}
    group.mockImplementation(async (orders:any[], _conn:any, payer:any, feeApproval:any)=>{
      expect(orders).toHaveLength(4)
      expect(payer).toBe(admin)
      expect(feeApproval).toEqual({approvedFeeBps:50,sessionId:'funded_jito_group_test',settlementMode:'lap'})
      tradingFlag.value=false
      return {bundleId:'one_group_with_one_tip',trades:orders.map((entry:any,i:number)=>({
        owner:entry.request.owner,
        receipt:{signature:'finalized_jito_buy_'+i},
        platformFee:{rateBps:50,signature:'finalized_fee_'+i},
      }))}
    })
    await routedJitoBuyPhase(
      wallets.map(w=>({swap:w.swap,number:w.number})),admin,tradingFlag,
    )
    expect(group).toHaveBeenCalledTimes(1)
    const orders=group.mock.calls[0][0] as any[]
    expect(orders.map(o=>o.request.owner)).toEqual(
      ownerKeys.map(k=>k.publicKey.toBase58()))
    expect(orders.every(o=>o.request.direction==='buy')).toBe(true)
    expect(orders.every(o=>o.request.tokenMint===mint)).toBe(true)
    expect(orders.every(o=>/^[1-9][0-9]*$/.test(o.request.inputAmountBaseUnits))).toBe(true)
    expect(events).toHaveLength(4)
    expect(events.every(e=>e.type==='buy')).toBe(true)
    for(const w of wallets){
      expect(w.directSwap).not.toHaveBeenCalled()
      expect(w.buildTx).not.toHaveBeenCalled()
    }
  })

  test('an ambiguous Jito or fee receipt stops and emits no false successful trades',async()=>{
    const tradingFlag={value:true}
    const original=Object.assign(new Error('ORIGINAL_JITO_SWAP_FEE_UNRESOLVED'),{
      feeSettlementStatus:'unresolved',swapReceipt:{signature:'actual_landed_swap',slot:101},
    })
    group.mockRejectedValue(original)
    await expect(routedJitoBuyPhase(
      wallets.map(w=>({swap:w.swap,number:w.number})),admin,tradingFlag,
    )).rejects.toBe(original)
    expect(group).toHaveBeenCalledTimes(1)
    expect(events).toHaveLength(0)
    for(const w of wallets){
      expect(w.directSwap).not.toHaveBeenCalled()
      expect(w.buildTx).not.toHaveBeenCalled()
    }
  })
  test('partial group fee failure emits only trades whose fees were actually verified',async()=>{
    const tradingFlag={value:true}
    const prior=Object.assign(new Error('CHILD_FEE_UNSETTLED'),{
      feeSettlementStatus:'unresolved',
      swapReceipt:{signature:'unsettled_original_child',slot:102},
      jitoVerifiedTrades:ownerKeys.slice(0,3).map((key,i)=>({
        owner:key.publicKey.toBase58(),
        receipt:{signature:'confirmed_child_'+i},
        platformFee:{rateBps:50,signature:'paid_fee_'+i},
      })),
    })
    group.mockRejectedValue(prior)
    await expect(routedJitoBuyPhase(
      wallets.map(w=>({swap:w.swap,number:w.number})),admin,tradingFlag,
    )).rejects.toBe(prior)
    expect(group).toHaveBeenCalledTimes(1)
    expect(events).toHaveLength(3)
    expect(events.every(e=>e.type==='buy')).toBe(true)
    expect(events.some(e=>e.tx==='unsettled_original_child')).toBe(false)
  })

})
