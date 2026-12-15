/** Regression tests for optional Jito delivery inside the single spot router.
 * All external adapters are mocked; no RPC calls, signatures or broadcasts.
 */
import {Connection,Keypair} from '@solana/web3.js';
import {swapConfig} from '../../src/swapConfig';
import {
  prepareUnifiedSpotPlan,executeUnifiedSpotPlan,
  executeApprovedUnifiedSpotOrder,UnifiedSpotRouterDeps,
} from '../../src/unifiedSpotRouter';
import type {ForwardJupiterCandidate} from '../../src/spotForwardAdapters';
import type {ForwardSpotPlan} from '../../src/authorizedSpotForward';

jest.mock('../../src/authorizedSpotForward',()=>({
  ...jest.requireActual('../../src/authorizedSpotForward'),
  executeUnderForwardWalletLock:jest.fn(async (_owner:string,perform:()=>Promise<any>)=>perform()),
}));
const signer=Keypair.generate();
const mint=Keypair.generate().publicKey.toBase58();
const SOL='So11111111111111111111111111111111111111112';
const getBalance=jest.fn(async()=>100000000);
const conn={getBalance} as unknown as Connection;
const request=(direction:'buy'|'sell')=>({
  owner:signer.publicKey.toBase58(),
  tokenMint:mint,direction,inputAmountBaseUnits:'1000000',tokenDecimals:9,
});
const build=(direction:'buy'|'sell'):ForwardJupiterCandidate=>{
  const r=request(direction);
  const inputMint=direction==='buy'?SOL:mint;
  const outputMint=direction==='buy'?mint:SOL;
  const now=Date.now();
  return {
    venue:'jupiter-build',router:'metis',
    checkedAt:now,
    intent:{owner:r.owner,inputMint,outputMint,
      inputAmountBaseUnits:r.inputAmountBaseUnits,direction},
    quote:{venue:'jupiter-build',router:'metis',inputMint,outputMint,
      inputAmountBaseUnits:r.inputAmountBaseUnits,
      expectedOutputBaseUnits:'1234567',
      estimatedNativeFeeLamports:'5000',observedAtMs:now},
    order:{} as ForwardJupiterCandidate['order'],
  };
};
describe('unified backend Jito transport is opt-in and quote-bound',()=>{
  const originalTip=swapConfig.JITO_TIP_LAMPORTS;
  const originalDryRun=process.env.DRY_RUN;
  // Execution is a mocked dependency, so this checks dispatch while
  // no real transaction can be signed or sent by this test suite.
  beforeEach(()=>{
    swapConfig.JITO_TIP_LAMPORTS=10000;
    process.env.DRY_RUN='false';
    getBalance.mockReset().mockResolvedValue(100000000);
  });
  afterAll(()=>{
    swapConfig.JITO_TIP_LAMPORTS=originalTip;
    if(originalDryRun===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=originalDryRun;
  });
  test('normal routing never consults Jito Build when delivery was not requested',async()=>{
    const candidate=build('buy');
    const forward={request:request('buy'),
      selection:{venue:'jupiter-build',router:'metis',comparedCount:1,
        score:'1000000',reason:'only-executable'},
      selectedQuote:candidate.quote,checkedAt:candidate.checkedAt,
      quotes:[candidate.quote],unavailable:[],candidate,
    } as ForwardSpotPlan;
    const prepareForward=jest.fn(async()=>forward);
    const prepareJitoBuild=jest.fn(async()=>candidate);
    const plan=await prepareUnifiedSpotPlan(request('buy'),conn,{
      prepareForward,prepareJitoBuild,
    } as unknown as UnifiedSpotRouterDeps);
    expect(plan.kind).toBe('executable-quote');
    expect(prepareForward).toHaveBeenCalledTimes(1);
    expect(prepareJitoBuild).not.toHaveBeenCalled();
  });
  test.each(['buy','sell'] as const)(
    '%s opt-in Jito binds Jupiter Build quote, cost and execution transport',
    async (direction)=>{
      const candidate=build(direction);
      const prepareForward=jest.fn();
      const prepareJitoBuild=jest.fn(async()=>candidate);
      const executeJitoBuild=jest.fn(async()=>({
        venue:'jupiter-build',router:'metis',direction,
        signature:'receipt',slot:100,feeLamports:5000,
        tokenDeltaBaseUnits:direction==='buy'?'1234567':'-1000000',
        netSolDeltaLamports:direction==='buy'?'-1005000':'1234567',
        explorerUrl:'https://solscan.io/tx/receipt',
      }));
      const deps=({prepareForward,prepareJitoBuild,executeJitoBuild} as unknown as UnifiedSpotRouterDeps);
      const plan=await prepareUnifiedSpotPlan(request(direction),conn,deps,'jito');
      expect(plan.kind).toBe('jito-build');
      expect(plan.estimatedNetworkFeeLamports).toBe('20000');
      expect(prepareForward).not.toHaveBeenCalled();
      expect(prepareJitoBuild).toHaveBeenCalledWith(expect.objectContaining({direction}),conn,{forJitoBundle:true});
      const receipt=await executeUnifiedSpotPlan(plan,signer,conn,deps,'session1');
      expect(receipt.signature).toBe('receipt');
      expect(executeJitoBuild).toHaveBeenCalledTimes(1);
      expect(executeJitoBuild).toHaveBeenCalledWith(
        candidate,signer,conn,'session1','jito');
    },
  );
  test.each(['buy','sell'] as const)(
    '%s full backend Jito facade settles a validated swap and the 50bps fee',
    async direction=>{
      const candidate=build(direction);
      const prepareJitoBuild=jest.fn(async()=>candidate);
      const executeJitoBuild=jest.fn(async()=>({
        venue:'jupiter-build',router:'metis',direction,
        signature:'mock-finalized-jito',slot:100,feeLamports:5000,
        tokenDeltaBaseUnits:direction==='buy'?'1234567':'-1000000',
        netSolDeltaLamports:direction==='buy'?'-1005000':'1234567',
        explorerUrl:'https://solscan.io/tx/mock-finalized-jito',
      }));
      const collectFee=jest.fn(async()=>({
        state:'verified' as const,
        feeSignature:'mock-finalized-fee',
        owner:signer.publicKey.toBase58(),direction,
        swapSignature:'mock-finalized-jito',swapSlot:100,
        sessionId:'manual_jito',
        recipient:swapConfig.PLATFORM_FEE_WALLET,
        feeLamports:direction==='buy'?'5000':'6198',
      }));
      const deps=({
        prepareJitoBuild,executeJitoBuild,collectFee,
        reconcilePendingFee:jest.fn(async()=>undefined),
        assertNoPendingFee:jest.fn(),
      } as unknown as UnifiedSpotRouterDeps);
      const result=await executeApprovedUnifiedSpotOrder(
        request(direction),signer,conn,
        {approvedFeeBps:50,sessionId:'manual_jito'},deps,'jito');
      expect(result.plan.kind).toBe('jito-build');
      expect(result.receipt.direction).toBe(direction);
      expect(result.platformFee.signature).toBe('mock-finalized-fee');
      expect(prepareJitoBuild).toHaveBeenCalledTimes(1);
      expect(executeJitoBuild).toHaveBeenCalledTimes(1);
      expect(executeJitoBuild).toHaveBeenCalledWith(
        candidate,signer,conn,'manual_jito','jito');
      expect(collectFee).toHaveBeenCalledTimes(1);
    },
  );

  test('approved Jito buy refuses insufficient 50bps settlement reserve before any swap',async()=>{
    const candidate=build('buy');
    // Route preflight sees enough to cover the Jupiter build, but the
    // owner subsequently has less than the full fee-and-rent reserve.
    getBalance.mockResolvedValueOnce(20_000_000).mockResolvedValueOnce(16_000_000);
    const executeJitoBuild=jest.fn(),collectFee=jest.fn();
    const deps={
      prepareJitoBuild:async()=>candidate,executeJitoBuild,collectFee,
      reconcilePendingFee:jest.fn(async()=>undefined),
      assertNoPendingFee:jest.fn(),
    } as unknown as UnifiedSpotRouterDeps;
    await expect(executeApprovedUnifiedSpotOrder(
      request('buy'),signer,conn,
      {approvedFeeBps:50,sessionId:'manual_jito'},deps,'jito',
    )).rejects.toThrow('UNIFIED_SPOT_APPROVED_BUY_FEE_RESERVE_INSUFFICIENT');
    expect(executeJitoBuild).not.toHaveBeenCalled();
    expect(collectFee).not.toHaveBeenCalled();
    expect(getBalance).toHaveBeenNthCalledWith(1,signer.publicKey,'confirmed');
    expect(getBalance).toHaveBeenNthCalledWith(2,signer.publicKey,'finalized');
  });
  test.each(['buy','sell'] as const)(
    '%s refuses Jito before signing when wallet cannot fund the upfront tip',
    async direction=>{
      const candidate=build(direction);
      const prepareJitoBuild=jest.fn(async()=>candidate);
      getBalance.mockResolvedValue(10000);
      await expect(prepareUnifiedSpotPlan(request(direction),conn,{
        prepareJitoBuild,
      } as unknown as UnifiedSpotRouterDeps,'jito'))
        .rejects.toThrow('UNIFIED_SPOT_JITO_TIP_AND_TRADE_SOL_UNFUNDED');
      expect(getBalance).toHaveBeenCalledWith(signer.publicKey,'confirmed');
    },
  );
  test('Jito sell tip reserve is funded without relying on future SOL proceeds',async()=>{
    getBalance.mockResolvedValue(50000);
    const candidate=build('sell');
    const plan=await prepareUnifiedSpotPlan(request('sell'),conn,{
      prepareJitoBuild:async()=>candidate,
    } as unknown as UnifiedSpotRouterDeps,'jito');
    expect(plan.kind).toBe('jito-build');
    expect(plan.request.direction).toBe('sell');
  });
  test('Jito buy requires SOL input plus token rent, tip and 0.5% fee reserve',async()=>{
    getBalance.mockResolvedValue(8000000);
    await expect(prepareUnifiedSpotPlan(request('buy'),conn,{
      prepareJitoBuild:async()=>build('buy'),
    } as unknown as UnifiedSpotRouterDeps,'jito'))
      .rejects.toThrow('UNIFIED_SPOT_JITO_TIP_AND_TRADE_SOL_UNFUNDED');
  });
  test('candidate with wrong mint quote is rejected before execution',async()=>{
    const candidate=build('buy');
    candidate.quote.outputMint=Keypair.generate().publicKey.toBase58();
    await expect(prepareUnifiedSpotPlan(request('buy'),conn,{
      prepareJitoBuild:async()=>candidate,
    } as unknown as UnifiedSpotRouterDeps,'jito'))
      .rejects.toThrow('UNIFIED_SPOT_JITO_CANDIDATE_IDENTITY_MISMATCH');
  });
  test('Jito tip price change demands new authorization',async()=>{
    const plan=await prepareUnifiedSpotPlan(request('sell'),conn,{
      prepareJitoBuild:async()=>build('sell'),
    } as unknown as UnifiedSpotRouterDeps,'jito');
    swapConfig.JITO_TIP_LAMPORTS=20000;
    const executeJitoBuild=jest.fn();
    await expect(executeUnifiedSpotPlan(plan,signer,conn,{
      executeJitoBuild,
    } as unknown as UnifiedSpotRouterDeps))
      .rejects.toThrow('UNIFIED_SPOT_JITO_TIP_CHANGED_REAUTHORIZE');
    expect(executeJitoBuild).not.toHaveBeenCalled();
  });
  test('Jito quote alteration cannot execute a different amount',async()=>{
    const plan=await prepareUnifiedSpotPlan(request('buy'),conn,{
      prepareJitoBuild:async()=>build('buy'),
    } as unknown as UnifiedSpotRouterDeps,'jito');
    if(plan.kind!=='jito-build')throw Error('unexpected plan');
    plan.candidate.quote.inputAmountBaseUnits='1000001';
    const executeJitoBuild=jest.fn();
    await expect(executeUnifiedSpotPlan(plan,signer,conn,{
      executeJitoBuild,
    } as unknown as UnifiedSpotRouterDeps))
      .rejects.toThrow('UNIFIED_SPOT_JITO_DISPATCH_IDENTITY_MISMATCH');
    expect(executeJitoBuild).not.toHaveBeenCalled();
  });
  test('ambiguous Jito submission never triggers standard or direct fallback',async()=>{
    const plan=await prepareUnifiedSpotPlan(request('sell'),conn,{
      prepareJitoBuild:async()=>build('sell'),
    } as unknown as UnifiedSpotRouterDeps,'jito');
    const executeForward=jest.fn(),executeDirect=jest.fn();
    const executeJitoBuild=jest.fn(async()=>{throw Error('FORWARD_JITO_OUTCOME_UNRESOLVED');});
    await expect(executeUnifiedSpotPlan(plan,signer,conn,{
      executeForward,executeDirect,executeJitoBuild,
    } as unknown as UnifiedSpotRouterDeps)).rejects
      .toThrow('FORWARD_JITO_OUTCOME_UNRESOLVED');
    expect(executeJitoBuild).toHaveBeenCalledTimes(1);
    expect(executeForward).not.toHaveBeenCalled();
    expect(executeDirect).not.toHaveBeenCalled();
  });
});
