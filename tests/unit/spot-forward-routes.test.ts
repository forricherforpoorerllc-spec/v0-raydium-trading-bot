import {chooseForwardSpotRoute,ForwardQuote} from '../../src/spotForwardRoutes';
import {prepareForwardSpotPlan} from '../../src/authorizedSpotForward';
import type {ForwardSpotIntent,ForwardJupiterCandidate} from '../../src/spotForwardAdapters';
import type {Connection} from '@solana/web3.js';
const SOL='So11111111111111111111111111111111111111112';
const RAY='4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';
const OWNER='J2jT394dEdrNyM4HWdctzwv9UMcFk1ziNqsZVteEmRdb';
const NOW=1765555500000;
const buy={inputMint:SOL,outputMint:RAY,inputAmountBaseUnits:'1000000'};
const sell={inputMint:RAY,outputMint:SOL,inputAmountBaseUnits:'25000'};
function q(venue:ForwardQuote['venue'],output:string,fee='5000',req=buy):ForwardQuote{
  return {...req,venue,router:venue==='raydium-direct'?'cpmm':
    venue==='jupiter-build'?'metis':'dflow',
    expectedOutputBaseUnits:output,estimatedNativeFeeLamports:fee,observedAtMs:NOW};
}
describe('forward spot three-way selector',()=>{
  test('Order wins when it actually offers the best fee-adjusted buy',()=>{
    const result=chooseForwardSpotRoute(buy,[
      q('raydium-direct','100000'),q('jupiter-order','110000'),
      q('jupiter-build','105000')],{nowMs:NOW});
    expect(result).toMatchObject({venue:'jupiter-order',router:'dflow',comparedCount:3});
  });
  test('Build wins with a better executable route',()=>{
    const r=chooseForwardSpotRoute(buy,[
      q('raydium-direct','101000'),q('jupiter-order','102000'),
      q('jupiter-build','104000')],{nowMs:NOW});
    expect(r.venue).toBe('jupiter-build');
  });
  test('Direct CPMM wins with better net output',()=>{
    const r=chooseForwardSpotRoute(buy,[
      q('raydium-direct','120000'),q('jupiter-order','100000'),
      q('jupiter-build','103000')],{nowMs:NOW});
    expect(r.venue).toBe('raydium-direct');
  });
  test('For SOL sell output, deduct native network costs from output',()=>{
    const r=chooseForwardSpotRoute(sell,[
      q('raydium-direct','100000','35000',sell),
      q('jupiter-order','98000','10000',sell),
      q('jupiter-build','97000','5000',sell)],{nowMs:NOW});
    expect(r.venue).toBe('jupiter-build'); // 92k vs 88k vs 65k.
  });
  test('No route fails before signing',()=>{
    expect(()=>chooseForwardSpotRoute(buy,[],{nowMs:NOW}))
      .toThrow('FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE');
  });
  test('Wrong mint, input, duplicate venue or stale quote fails closed',()=>{
    expect(()=>chooseForwardSpotRoute(buy,[q('jupiter-order','10000','5000',{...buy,outputMint:SOL})],{nowMs:NOW}))
      .toThrow('INVALID_ROUTE');
    expect(()=>chooseForwardSpotRoute(buy,[q('jupiter-order','10000'),q('jupiter-order','12000')],{nowMs:NOW}))
      .toThrow('INVALID_ROUTE');
    expect(()=>chooseForwardSpotRoute(buy,[{...q('jupiter-build','10000'),observedAtMs:NOW-30001}],{nowMs:NOW}))
      .toThrow('STALE_QUOTE');
  });
  test('Unfunded JupiterZ/OKX signer envelope cannot be marked eligible',()=>{
    expect(()=>chooseForwardSpotRoute(buy,[{...q('jupiter-order','150000'),router:'jupiterz'}],{nowMs:NOW}))
      .toThrow('UNTESTED_ROUTER');
    expect(()=>chooseForwardSpotRoute(buy,[{...q('jupiter-order','150000'),router:'okx'}],{nowMs:NOW}))
      .toThrow('UNTESTED_ROUTER');
  });
});
const request={owner:OWNER,tokenMint:RAY,direction:'buy' as const,
  inputAmountBaseUnits:'1000000'};
const intent:ForwardSpotIntent={...buy,owner:OWNER,direction:'buy'};
const bogusConn={} as Connection;
function fakeJupiter(venue:'jupiter-order'|'jupiter-build',out:string):ForwardJupiterCandidate{
  const quote=q(venue,out);
  return {venue,intent,router:venue==='jupiter-build'?'metis':'dflow',
    quote,order:{} as ForwardJupiterCandidate['order'],checkedAt:NOW};
}
describe('forward spot coordinator dispatch',()=>{
  test('when direct unavailable both funded Jupiter paths are eligible',async()=>{
    const p=await prepareForwardSpotPlan(request,bogusConn,{
      now:()=>NOW,
      direct:async()=>{throw Error('DIRECT_CPMM_NOT_AVAILABLE');},
      order:async()=>fakeJupiter('jupiter-order','100000'),
      build:async()=>fakeJupiter('jupiter-build','110000'),
    });
    expect(p.selection.venue).toBe('jupiter-build');
    expect(p.selection.comparedCount).toBe(2);
    expect(p.candidate.venue).toBe('jupiter-build');
    expect(p.unavailable.join(' ')).toMatch(/DIRECT_CPMM_NOT_AVAILABLE/);
  });
  test('unavailable Build does not silently impersonate an Order route',async()=>{
    const p=await prepareForwardSpotPlan(request,bogusConn,{
      now:()=>NOW,
      direct:async()=>{throw Error('CPMM_UNAVAILABLE');},
      order:async()=>fakeJupiter('jupiter-order','100000'),
      build:async()=>{throw Error('BUILD_RPC_UNAVAILABLE');},
    });
    expect(p.selection.venue).toBe('jupiter-order');
    expect(p.selection.comparedCount).toBe(1);
    expect(p.unavailable.join(' ')).toMatch(/BUILD_RPC_UNAVAILABLE/);
  });
  test('cross-venue candidate identity mismatch aborts the plan',async()=>{
    await expect(prepareForwardSpotPlan(request,bogusConn,{
      now:()=>NOW,
      direct:async()=>{throw Error('CPMM_UNAVAILABLE');},
      order:async()=>({...fakeJupiter('jupiter-order','100000'),
        intent:{...intent,outputMint:OWNER}}),
      build:async()=>{throw Error('BUILD_UNAVAILABLE');},
    })).rejects.toThrow('FORWARD_QUOTE_WRONG_EXECUTION_ADAPTER');
  });
});
