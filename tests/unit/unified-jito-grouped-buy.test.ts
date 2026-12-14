/** A group of up to 4 user-authorized Jupiter Build buys, one Jito tip.
 * All on-chain signing, submission and finality adapters are mock-only.
 */
import {Connection,Keypair} from '@solana/web3.js'
import {swapConfig} from '../../src/swapConfig'
import {
  executeApprovedUnifiedJitoBuyBundle, ApprovedJitoBuyGroupDeps,
} from '../../src/unifiedSpotRouter'
import type {ForwardJupiterCandidate,ForwardSpotIntent} from '../../src/spotForwardAdapters'

jest.mock('../../src/authorizedSpotForward',()=>({
  ...jest.requireActual('../../src/authorizedSpotForward'),
  executeUnderForwardWalletLock:jest.fn(async (_owner:string,action:()=>Promise<any>)=>action()),
  executeUnderForwardWalletGroupLocks:jest.fn(async (_owners:string[],action:()=>Promise<any>)=>action()),
}))

const SOL='So11111111111111111111111111111111111111112'
const mint=Keypair.generate().publicKey.toBase58()
const admin=Keypair.generate()
const keys=Array.from({length:4},()=>Keypair.generate())
const plans=keys.map(signer=>({
  request:{
    owner:signer.publicKey.toBase58(),tokenMint:mint,direction:'buy' as const,
    inputAmountBaseUnits:'1000000',tokenDecimals:9,
  },signer,
}))
const getBalance=jest.fn(async()=>100_000_000)
const conn={getBalance} as unknown as Connection

function candidate(intent:ForwardSpotIntent):ForwardJupiterCandidate{
  const now=Date.now()
  return {venue:'jupiter-build',router:'metis',intent,checkedAt:now,
    quote:{
      venue:'jupiter-build',router:'metis',
      inputMint:intent.inputMint,outputMint:intent.outputMint,
      inputAmountBaseUnits:intent.inputAmountBaseUnits,
      expectedOutputBaseUnits:'1234567',
      estimatedNativeFeeLamports:'5000',observedAtMs:now,
    },
    order:{} as ForwardJupiterCandidate['order'],
  }
}
function harness(){
  const prep=jest.fn(async (intent:ForwardSpotIntent)=>candidate(intent))
  const sign=jest.fn(async (c:ForwardJupiterCandidate, signer:Keypair)=>({
    candidate:c,signature:'signature_'+c.intent.owner,
    transaction:{} as any,signedMessage:Buffer.from('message'),
    signedTransactionBase64:'fake',
  }))
  const reserve=jest.fn()
  const unknown=jest.fn()
  const finalize=jest.fn(async (signed:{signature:string;candidate:ForwardJupiterCandidate})=>({
    venue:'jupiter-build',router:'metis',direction:'buy',
    signature:signed.signature,slot:987,feeLamports:5000,
    tokenDeltaBaseUnits:'1234567',netSolDeltaLamports:'-1005000',
    explorerUrl:'https://solscan.io/tx/'+signed.signature,
  }))
  const submit=jest.fn(async (transactions:any[])=>({
    status:'landed' as const,bundleId:'one-atomic-bundle',
    signatures:plans.slice(0,transactions.length).map(x=>'signature_'+x.request.owner),
  }))
  const collect=jest.fn(async (swap:any, _signer:Keypair, _conn:Connection,sessionId:string,_feeBps:number)=>({
    state:'verified' as const,owner:swap.owner,direction:'buy' as const,
    swapSignature:swap.swapSignature,swapSlot:swap.swapSlot,
    sessionId,feeLamports:'5000',
    recipient:swapConfig.PLATFORM_FEE_WALLET,
    feeSignature:'confirmed_fee_'+swap.swapSignature,
  }))
  const deps={
    prepareJitoBuild:prep,
    signGroupBuild:sign,
    reserveGroupBuild:reserve,
    markGroupUnknown:unknown,
    finalizeGroupBuild:finalize,
    submitGroupBundle:submit,
    reconcilePendingFee:jest.fn(async()=>undefined),
    assertNoPendingFee:jest.fn(),
    collectFee:collect,
  } as unknown as ApprovedJitoBuyGroupDeps
  return {deps,prep,sign,reserve,unknown,finalize,submit,collect}
}
describe('unified Jito grouped BUY, original admin tip and 50bps on each leg',()=>{
  const oldTip=swapConfig.JITO_TIP_LAMPORTS
  const oldDry=swapConfig.DRY_RUN
  const oldEnv=process.env.DRY_RUN
  beforeEach(()=>{
    jest.clearAllMocks()
    getBalance.mockResolvedValue(100_000_000)
    swapConfig.JITO_TIP_LAMPORTS=10_000
    swapConfig.DRY_RUN=false
    process.env.DRY_RUN='false'
  })
  afterAll(()=>{
    swapConfig.JITO_TIP_LAMPORTS=oldTip
    swapConfig.DRY_RUN=oldDry
    if(oldEnv===undefined)delete process.env.DRY_RUN
    else process.env.DRY_RUN=oldEnv
  })

  test('four approved Metis buys form one Jito bundle and four verified fee receipts',async()=>{
    const h=harness()
    const outcome=await executeApprovedUnifiedJitoBuyBundle(
      plans,conn,admin,{approvedFeeBps:50,sessionId:'test_group'},h.deps,
    )
    expect(h.prep).toHaveBeenCalledTimes(4)
    expect(h.sign).toHaveBeenCalledTimes(4)
    expect(h.reserve).toHaveBeenCalledTimes(4)
    expect(h.submit).toHaveBeenCalledTimes(1)
    expect(h.submit.mock.calls[0][0]).toHaveLength(4)
    expect(h.submit.mock.calls[0][2]).toBe(admin)
    expect(h.submit.mock.calls[0][4]).toBe('test_group')
    expect(h.finalize).toHaveBeenCalledTimes(4)
    expect(h.collect).toHaveBeenCalledTimes(4)
    expect(h.collect.mock.calls.every(x=>x[4]===50)).toBe(true)
    expect(outcome.bundleId).toBe('one-atomic-bundle')
    expect(outcome.trades).toHaveLength(4)
    expect(outcome.trades.every(x=>x.platformFee.rateBps===50)).toBe(true)
    expect(outcome.trades.map(x=>x.owner)).toEqual(plans.map(x=>x.request.owner))
  })

  test('rejects wrong fee approval before any quote or broadcast',async()=>{
    const h=harness()
    await expect(executeApprovedUnifiedJitoBuyBundle(
      plans,conn,admin,{approvedFeeBps:25 as 50,sessionId:'test_group'},h.deps,
    )).rejects.toThrow('EXPLICIT_50BPS_APPROVAL_REQUIRED')
    expect(h.prep).not.toHaveBeenCalled()
    expect(h.submit).not.toHaveBeenCalled()
  })

  test('duplicate wallet in group is blocked before quote and signing',async()=>{
    const h=harness()
    await expect(executeApprovedUnifiedJitoBuyBundle(
      [plans[0],plans[0]],conn,admin,{approvedFeeBps:50,sessionId:'test_group'},h.deps,
    )).rejects.toThrow('DUPLICATE_WALLET')
    expect(h.prep).not.toHaveBeenCalled()
    expect(h.sign).not.toHaveBeenCalled()
  })

  test('underfunded wallet prevents the WHOLE bundle before signing',async()=>{
    const h=harness()
    // Pass initial Jupiter quote check but fail the stricter 16M fee/rent gate.
    getBalance.mockResolvedValue(12_000_000)
    await expect(executeApprovedUnifiedJitoBuyBundle(
      plans,conn,admin,{approvedFeeBps:50,sessionId:'test_group'},h.deps,
    )).rejects.toThrow('UNIFIED_SPOT_APPROVED_BUY_FEE_RESERVE_INSUFFICIENT')
    expect(h.sign).not.toHaveBeenCalled()
    expect(h.submit).not.toHaveBeenCalled()
    expect(h.collect).not.toHaveBeenCalled()
  })

  test('unknown Jito submission marks every original signed wallet unresolved; never retries',async()=>{
    const h=harness()
    h.submit.mockRejectedValue(Error('JITO_SUBMISSION_OUTCOME_UNKNOWN'))
    await expect(executeApprovedUnifiedJitoBuyBundle(
      plans,conn,admin,{approvedFeeBps:50,sessionId:'test_group'},h.deps,
    )).rejects.toThrow('JITO_SUBMISSION_OUTCOME_UNKNOWN')
    expect(h.submit).toHaveBeenCalledTimes(1)
    expect(h.unknown).toHaveBeenCalledTimes(4)
    expect(h.collect).not.toHaveBeenCalled()
  })

  test('one unsettled fee preserves original signature after other fees are attempted',async()=>{
    const h=harness()
    h.collect.mockImplementation(async (swap:any,_signer:Keypair,_conn:Connection,sessionId:string)=>{
      if(swap.owner===plans[1].request.owner)throw Error('FEE_TRANSFER_UNKNOWN')
      return {
        state:'verified' as const,owner:swap.owner,direction:'buy' as const,
        swapSignature:swap.swapSignature,swapSlot:swap.swapSlot,
        sessionId,feeLamports:'5000',recipient:swapConfig.PLATFORM_FEE_WALLET,
        feeSignature:'fee_'+swap.swapSignature,
      }
    })
    let failure:any
    try{
      await executeApprovedUnifiedJitoBuyBundle(
        plans,conn,admin,{approvedFeeBps:50,sessionId:'test_group'},h.deps,
      )
    }catch(e){failure=e}
    expect(failure?.feeSettlementStatus).toBe('unresolved')
    expect(failure?.swapReceipt?.signature).toBe('signature_'+plans[1].request.owner)
    expect(failure?.jitoGroupSwapSignatures).toHaveLength(4)
    expect(h.submit).toHaveBeenCalledTimes(1)
    expect(h.collect).toHaveBeenCalledTimes(4)
  })

  test('an invalid swap signature list blocks finalization and fee collection',async()=>{
    const h=harness()
    h.submit.mockResolvedValue({
      status:'landed',bundleId:'wrong_bundle',signatures:['unexpected'],
    })
    await expect(executeApprovedUnifiedJitoBuyBundle(
      plans,conn,admin,{approvedFeeBps:50,sessionId:'test_group'},h.deps,
    )).rejects.toThrow('FINALITY_OR_SIGNATURE_MISMATCH')
    expect(h.unknown).toHaveBeenCalledTimes(4)
    expect(h.finalize).not.toHaveBeenCalled()
    expect(h.collect).not.toHaveBeenCalled()
  })
})
