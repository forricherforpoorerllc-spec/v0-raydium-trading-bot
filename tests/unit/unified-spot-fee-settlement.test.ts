import {Connection,Keypair} from '@solana/web3.js';
import {executeApprovedUnifiedSpotPlan,executeApprovedUnifiedSpotOrder,
  UnifiedSpotRouterDeps,UnifiedSpotPlan} from '../../src/unifiedSpotRouter';
import type {ForwardSpotPlan} from '../../src/authorizedSpotForward';
import {swapConfig} from '../../src/swapConfig';
import {quoteSpotTradeFee,grossSpotSellProceedsFromReceipt} from '../../src/spotTradeFeePolicy';

const signer=Keypair.generate(),mint=Keypair.generate().publicKey.toBase58();
const SOL='So11111111111111111111111111111111111111112';
const getBalance=jest.fn(async()=>1_000_000_000);
const rpc={getBalance} as unknown as Connection;
function plan(direction:'buy'|'sell'):UnifiedSpotPlan{
  const request={owner:signer.publicKey.toBase58(),direction,tokenMint:mint,
    inputAmountBaseUnits:'1000000',tokenDecimals:6};
  const now=Date.now();
  const quote={venue:'jupiter-build' as const,router:'metis' as const,
    inputMint:direction==='buy'?SOL:mint,
    outputMint:direction==='buy'?mint:SOL,
    inputAmountBaseUnits:request.inputAmountBaseUnits,
    expectedOutputBaseUnits:'100000',estimatedNativeFeeLamports:'5000',
    observedAtMs:now};
  const forward={request,selectedQuote:quote,checkedAt:now,quotes:[quote],
    selection:{venue:'jupiter-build' as const,router:'metis' as const,
      comparedCount:1,score:'99500' as const,reason:'only-executable' as const},
    candidate:{venue:'jupiter-build'},unavailable:[],
  } as ForwardSpotPlan;
  return {kind:'executable-quote',request,forward,
    selectedVenue:'jupiter-build',comparedVenues:1,
    checkedAt:now,estimatedOutputBaseUnits:'100000',
    estimatedNetworkFeeLamports:'5000',
    estimatedPlatformFeeLamports:direction==='buy'?'5000':'500'};
}
const receipt=(direction:'buy'|'sell')=>({
  venue:'jupiter-build' as const,router:'metis',direction,
  signature:'dummy-trade-sig',slot:123,feeLamports:5000,
  tokenDeltaBaseUnits:direction==='buy'?'100000':'-1000000',
  netSolDeltaLamports:direction==='buy'?'-1005000':'100000',
  explorerUrl:'https://solscan.io/tx/dummy-trade-sig',
});
function exactFee(direction:'buy'|'sell'):string{
  const r=receipt(direction);
  const gross=direction==='buy'?'1000000':
    grossSpotSellProceedsFromReceipt(r.netSolDeltaLamports,String(r.feeLamports));
  return quoteSpotTradeFee(direction,gross).feeLamports;
}
function feeProof(direction:'buy'|'sell',sessionId:string,feeSignature:string){
  return {
    version:1 as const,state:'verified' as const,
    owner:signer.publicKey.toBase58(),direction,
    swapSignature:receipt(direction).signature,swapSlot:123,sessionId,
    recipient:swapConfig.PLATFORM_FEE_WALLET,
    feeLamports:exactFee(direction),feeSignature,
  };
}
describe('single authorized fee settlement boundary',()=>{
  test.each(['buy','sell'] as const)(
    '%s is reported complete only after verified platform transfer',async direction=>{
      const trade=plan(direction),r=receipt(direction);
      const executeForward=jest.fn(async()=>({plan:trade.forward,receipt:r}));
      const collectFee=jest.fn(async()=>feeProof(direction,'authorized','fee-signature'));
      const assertNoPendingFee=jest.fn(),reconcilePendingFee=jest.fn(async()=>undefined);
      const deps={executeForward,collectFee,assertNoPendingFee,reconcilePendingFee} as unknown as UnifiedSpotRouterDeps;
      const result=await executeApprovedUnifiedSpotPlan(
        trade,signer,rpc,{approvedFeeBps:50,sessionId:'authorized'},
        deps,'s1');
      expect(result.receipt.signature).toBe(r.signature);
      expect(result.platformFee).toEqual({rateBps:50,feeLamports:exactFee(direction),
        signature:'fee-signature',recipient:swapConfig.PLATFORM_FEE_WALLET});
      expect(executeForward).toHaveBeenCalledTimes(1);
      expect(collectFee).toHaveBeenCalledTimes(1);
      expect(reconcilePendingFee).toHaveBeenCalledWith(signer.publicKey.toBase58(),rpc);
      expect(assertNoPendingFee).toHaveBeenCalledWith(signer.publicKey.toBase58());
      expect(collectFee).toHaveBeenCalledWith({
        owner:signer.publicKey.toBase58(),direction,
        swapSignature:r.signature,swapSlot:123,
        inputAmountBaseUnits:'1000000',
        netSolDeltaLamports:r.netSolDeltaLamports,networkFeeLamports:5000,
      },signer,rpc,'authorized',50);
    },
  );
  test.each(['buy','sell'] as const)(
    '%s one-call backend selects an executable quote and verifies 50bps fee',
    async direction=>{
      const t=plan(direction);
      if(t.kind!=='executable-quote')throw Error('EXPECTED_EXECUTABLE');
      const r=receipt(direction);
      const prepareForward=jest.fn(async()=>t.forward);
      const executeForward=jest.fn(async()=>({plan:t.forward,receipt:r}));
      const collectFee=jest.fn(async()=>feeProof(direction,'manual_owner','confirmed-fee'));
      const deps={prepareForward,executeForward,collectFee,
        reconcilePendingFee:jest.fn(async()=>undefined),
        assertNoPendingFee:jest.fn(),
      } as unknown as UnifiedSpotRouterDeps;
      const result=await executeApprovedUnifiedSpotOrder(
        t.request,signer,rpc,
        {approvedFeeBps:50,sessionId:'manual_owner'},deps,'standard');
      expect(result.plan.selectedVenue).toBe('jupiter-build');
      expect(result.receipt.direction).toBe(direction);
      expect(result.platformFee).toMatchObject({
        rateBps:50,feeLamports:exactFee(direction),signature:'confirmed-fee',
      });
      expect(prepareForward).toHaveBeenCalledTimes(1);
      expect(executeForward).toHaveBeenCalledTimes(1);
      expect(collectFee).toHaveBeenCalledTimes(1);
    },
  );
  test('two approved orders for same wallet cannot overlap swap or fee settlement',async()=>{
    const trade=plan('buy'),r=receipt('buy');
    let signalFeeEntered:()=>void=()=>{};
    const feeEntered=new Promise<void>(resolve=>{signalFeeEntered=resolve;});
    let releaseFee:()=>void=()=>{};
    const feeGate=new Promise<void>(resolve=>{releaseFee=resolve;});
    const executeForward=jest.fn(async()=>({plan:trade.forward,receipt:r}));
    const collectFee=jest.fn(async()=>{
      signalFeeEntered();
      await feeGate;
      return feeProof('buy','authorized','one-fee-signature');
    });
    const deps={
      executeForward,collectFee,
      assertNoPendingFee:jest.fn(),
      reconcilePendingFee:jest.fn(async()=>undefined),
    } as unknown as UnifiedSpotRouterDeps;
    const first=executeApprovedUnifiedSpotPlan(
      trade,signer,rpc,{approvedFeeBps:50,sessionId:'authorized'},deps);
    await feeEntered;
    await expect(executeApprovedUnifiedSpotPlan(
      plan('sell'),signer,rpc,{approvedFeeBps:50,sessionId:'authorized'},deps))
      .rejects.toThrow('UNIFIED_SPOT_WALLET_SETTLEMENT_ALREADY_IN_PROGRESS');
    expect(executeForward).toHaveBeenCalledTimes(1);
    expect(collectFee).toHaveBeenCalledTimes(1);
    releaseFee();
    await expect(first).resolves.toMatchObject({
      platformFee:{signature:'one-fee-signature',rateBps:50},
    });
    // The lock is released after the original payment finishes.
    await expect(executeApprovedUnifiedSpotPlan(
      plan('buy'),signer,rpc,{approvedFeeBps:50,sessionId:'authorized'},deps))
      .resolves.toMatchObject({platformFee:{signature:'one-fee-signature'}});
    expect(executeForward).toHaveBeenCalledTimes(2);
  });

  test('underfunded approved BUY is rejected before trade or fee submission',async()=>{
    const trade=plan('buy');
    const executeForward=jest.fn(async()=>({plan:trade.forward,receipt:receipt('buy')}));
    const collectFee=jest.fn(async()=>feeProof('buy','authorized','fee-finalized'));
    const deps={executeForward,collectFee,assertNoPendingFee:jest.fn(),
      reconcilePendingFee:jest.fn(async()=>undefined),
    } as unknown as UnifiedSpotRouterDeps;
    getBalance.mockResolvedValueOnce(16_000_000);
    await expect(executeApprovedUnifiedSpotPlan(
      trade,signer,rpc,{approvedFeeBps:50,sessionId:'authorized'},deps,
    )).rejects.toThrow('UNIFIED_SPOT_APPROVED_BUY_FEE_RESERVE_INSUFFICIENT');
    expect(executeForward).not.toHaveBeenCalled();
    expect(collectFee).not.toHaveBeenCalled();
    await expect(executeApprovedUnifiedSpotPlan(
      trade,signer,rpc,{approvedFeeBps:50,sessionId:'authorized'},deps,
    )).resolves.toMatchObject({platformFee:{rateBps:50}});
  });
  test('approved SELL still settles from finalized proceeds without BUY-only reserve',async()=>{
    const trade=plan('sell');
    const executeForward=jest.fn(async()=>({plan:trade.forward,receipt:receipt('sell')}));
    const collectFee=jest.fn(async()=>feeProof('sell','authorized','fee-finalized'));
    getBalance.mockClear();
    const result=await executeApprovedUnifiedSpotPlan(
      trade,signer,rpc,{approvedFeeBps:50,sessionId:'authorized'},
      {executeForward,collectFee,assertNoPendingFee:jest.fn(),
        reconcilePendingFee:jest.fn(async()=>undefined),
      } as unknown as UnifiedSpotRouterDeps,
    );
    expect(result.platformFee.signature).toBe('fee-finalized');
    expect(getBalance).not.toHaveBeenCalled();
  });
  test.each([
    ['underpaid fee',{feeLamports:'1'}],
    ['wrong recipient',{recipient:'wrong-recipient'}],
    ['wrong trade',{swapSignature:'different-trade'}],
    ['wrong owner',{owner:'other-owner'}],
    ['wrong direction',{direction:'sell'}],
    ['wrong slot',{swapSlot:999}],
    ['wrong session',{sessionId:'other-session'}],
  ] as const)('%s cannot be reported as a collected 0.5%% fee',
    async(_caseName,altered)=>{
      const trade=plan('buy'),r=receipt('buy');
      const executeForward=jest.fn(async()=>({plan:trade.forward,receipt:r}));
      const collectFee=jest.fn(async()=>({
        ...feeProof('buy','authorized','fee-finalized'),...altered,
      }));
      await expect(executeApprovedUnifiedSpotPlan(
        trade,signer,rpc,{approvedFeeBps:50,sessionId:'authorized'},{
          executeForward,collectFee,assertNoPendingFee:jest.fn(),
          reconcilePendingFee:jest.fn(async()=>undefined),
        } as unknown as UnifiedSpotRouterDeps,
      )).rejects.toThrow('UNIFIED_SPOT_PLATFORM_FEE_PROOF_MISMATCH');
      expect(executeForward).toHaveBeenCalledTimes(1);
      expect(collectFee).toHaveBeenCalledTimes(1);
    },
  );
  test('unapproved fees prevent trade execution',async()=>{
    const executeForward=jest.fn(),collectFee=jest.fn();
    await expect(executeApprovedUnifiedSpotPlan(
      plan('buy'),signer,rpc,
      {approvedFeeBps:100 as any,sessionId:'authorized'},
({executeForward,collectFee,assertNoPendingFee:jest.fn(),
        reconcilePendingFee:jest.fn()} as unknown as UnifiedSpotRouterDeps),
    )).rejects.toThrow('UNIFIED_SPOT_EXPLICIT_PLATFORM_FEE_APPROVAL_REQUIRED');
    expect(executeForward).not.toHaveBeenCalled();
    expect(collectFee).not.toHaveBeenCalled();
  });
  test('uncertain fee stays unresolved, swap never re-sent',async()=>{
    const trade=plan('sell');
    const executeForward=jest.fn(async()=>({plan:trade.forward,receipt:receipt('sell')}));
    const collectFee=jest.fn(async()=>{
      throw Error('SPOT_FEE_UNRESOLVED_NO_RESUBMISSION_SWAP_dummy-trade-sig');
    });
    const failure=await executeApprovedUnifiedSpotPlan(
      trade,signer,rpc,{approvedFeeBps:50,sessionId:'authorized'},
({executeForward,collectFee,assertNoPendingFee:jest.fn(),
        reconcilePendingFee:jest.fn()} as unknown as UnifiedSpotRouterDeps),
    ).then(()=>null,(e:unknown)=>e);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).toMatchObject({
      message:expect.stringContaining('SPOT_FEE_UNRESOLVED_NO_RESUBMISSION'),
      feeSettlementStatus:'unresolved',
      swapReceipt:{signature:receipt('sell').signature,slot:123,direction:'sell'},
    });
    expect(executeForward).toHaveBeenCalledTimes(1);
    expect(collectFee).toHaveBeenCalledTimes(1);
  });
});
