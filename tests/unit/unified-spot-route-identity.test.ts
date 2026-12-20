/**
 * Route-identity and finalized-receipt gate. All adapters mocked: no RPC
 * credentials, no signatures, and no transaction broadcast.
 */
import {Connection,Keypair} from '@solana/web3.js';
import {
  prepareUnifiedSpotPlan,executeUnifiedSpotOrder,
  UnifiedSpotRouterDeps,
} from '../../src/unifiedSpotRouter';
import type {ForwardSpotPlan} from '../../src/authorizedSpotForward';

const signer=Keypair.generate(),tokenMint=Keypair.generate().publicKey.toBase58();
const SOL='So11111111111111111111111111111111111111112';
const conn={} as Connection;
function request(direction:'buy'|'sell'){
  return {owner:signer.publicKey.toBase58(),tokenMint,direction,
    inputAmountBaseUnits:'1000000',tokenDecimals:6};
}
function quote(direction:'buy'|'sell'):ForwardSpotPlan{
  const r=request(direction),now=Date.now();
  return {request:r,checkedAt:now,selection:{
    venue:'jupiter-build',router:'metis',comparedCount:1,
    score:'120000',reason:'only-executable',
  },selectedQuote:{
    venue:'jupiter-build',router:'metis',
    inputMint:direction==='buy'?SOL:tokenMint,
    outputMint:direction==='buy'?tokenMint:SOL,
    inputAmountBaseUnits:r.inputAmountBaseUnits,
    expectedOutputBaseUnits:'125000',estimatedNativeFeeLamports:'5000',
    observedAtMs:now,
  },quotes:[],unavailable:[],
    candidate:{venue:'jupiter-build'} as ForwardSpotPlan['candidate'],
  };
}
function receipt(direction:'buy'|'sell'){
  return {venue:'jupiter-build' as const,router:'metis',direction,
    signature:'verified_signature',slot:123,feeLamports:5000,
    tokenDeltaBaseUnits:direction==='buy'?'120000':'-1000000',
    netSolDeltaLamports:direction==='buy'?'-1005000':'120000',
    explorerUrl:'https://solscan.io/tx/verified_signature',
  };
}
describe('unified spot intent and receipt identity',()=>{
  test.each(['buy','sell'] as const)(
    '%s passes only matching executable quotes and finalized receipts',async direction=>{
      const forward=quote(direction);
      const executeForward=jest.fn(async()=>({plan:forward,receipt:receipt(direction)}));
      const deps=({prepareForward:async()=>forward,executeForward} as unknown as UnifiedSpotRouterDeps);
      const result=await executeUnifiedSpotOrder(
        request(direction),signer,conn,undefined,deps);
      expect(result.receipt.direction).toBe(direction);
      expect(result.plan.selectedVenue).toBe('jupiter-build');
      expect(result.plan.estimatedPlatformFeeLamports).toBe(
        direction==='buy'?'5000':'625');
      expect(executeForward).toHaveBeenCalledTimes(1);
    },
  );
  test('no quote may silently point to another input mint',async()=>{
    const forward=quote('sell');
    forward.selectedQuote.inputMint=Keypair.generate().publicKey.toBase58();
    const executeForward=jest.fn();
    const deps=({prepareForward:async()=>forward,executeForward} as unknown as UnifiedSpotRouterDeps);
    await expect(executeUnifiedSpotOrder(request('sell'),signer,conn,undefined,deps))
      .rejects.toThrow('UNIFIED_SPOT_FORWARD_QUOTE_IDENTITY_MISMATCH');
    expect(executeForward).not.toHaveBeenCalled();
  });
  test('selected candidate and quote must name the same venue',async()=>{
    const forward=quote('buy');
    forward.candidate={venue:'jupiter-order'} as ForwardSpotPlan['candidate'];
    await expect(prepareUnifiedSpotPlan(request('buy'),conn,{
      prepareForward:async()=>forward,
    } as unknown as UnifiedSpotRouterDeps))
      .rejects.toThrow('UNIFIED_SPOT_FORWARD_QUOTE_IDENTITY_MISMATCH');
  });
  test('a receipt from a different venue cannot be reported as success',async()=>{
    const forward=quote('buy');
    const deps={prepareForward:async()=>forward,
      executeForward:async()=>({plan:forward,receipt:{
        ...receipt('buy'),venue:'jupiter-order',
      }}),
    } as unknown as UnifiedSpotRouterDeps;
    await expect(executeUnifiedSpotOrder(request('buy'),signer,conn,undefined,deps))
      .rejects.toThrow('UNIFIED_SPOT_RECEIPT_IDENTITY_MISMATCH');
  });
  test('sell receipt without positive SOL proceeds fails closed',async()=>{
    const forward=quote('sell');
    const deps={prepareForward:async()=>forward,
      executeForward:async()=>({plan:forward,receipt:{
        ...receipt('sell'),netSolDeltaLamports:'-5000',
      }}),
    } as unknown as UnifiedSpotRouterDeps;
    await expect(executeUnifiedSpotOrder(request('sell'),signer,conn,undefined,deps))
      .rejects.toThrow('UNIFIED_SPOT_RECEIPT_DIRECTION_OR_BALANCES_MISMATCH');
  });
  test('wrapped SOL closure credit needs a proven full native buy debit',async()=>{
    const forward=quote('buy');
    const native={...receipt('buy'),netSolDeltaLamports:'699395',
      effectiveNativeDeltaLamports:'-1005411'};
    const run=(value:typeof native)=>executeUnifiedSpotOrder(
      request('buy'),signer,conn,undefined,{
        prepareForward:async()=>forward,
        executeForward:async()=>({plan:forward,receipt:value}),
      } as unknown as UnifiedSpotRouterDeps);
    await expect(run(native)).resolves.toMatchObject({receipt:native});
    await expect(run({...native,effectiveNativeDeltaLamports:'-905411'}))
      .rejects.toThrow('UNIFIED_SPOT_RECEIPT_DIRECTION_OR_BALANCES_MISMATCH');
  });
  test('altering an estimated 0.5% charge invalidates the route',async()=>{
    const forward=quote('buy');
    const executeForward=jest.fn();
    const plan=await prepareUnifiedSpotPlan(request('buy'),conn,{
      prepareForward:async()=>forward,
    } as unknown as UnifiedSpotRouterDeps);
    (plan as {estimatedPlatformFeeLamports:string}).estimatedPlatformFeeLamports='1';
    const {executeUnifiedSpotPlan}=await import('../../src/unifiedSpotRouter');
    await expect(executeUnifiedSpotPlan(plan,signer,conn,{
      executeForward,
    } as unknown as UnifiedSpotRouterDeps)).rejects.toThrow(
      'UNIFIED_SPOT_PLATFORM_FEE_QUOTE_CHANGED');
    expect(executeForward).not.toHaveBeenCalled();
  });
  test('changing approved output, estimated network cost, or quote time aborts before signing',async()=>{
    for(const altered of ['output','network','checkedAt'] as const){
      const forward=quote('buy');
      const selected=await prepareUnifiedSpotPlan(request('buy'),conn,{
        prepareForward:async()=>forward,
      } as unknown as UnifiedSpotRouterDeps);
      if(selected.kind!=='executable-quote')throw Error('EXPECTED_QUOTED_ROUTE');
      if(altered==='output')selected.estimatedOutputBaseUnits='1';
      if(altered==='network')selected.estimatedNetworkFeeLamports='6000';
      if(altered==='checkedAt')selected.checkedAt-=100;
      const executeForward=jest.fn();
      const {executeUnifiedSpotPlan}=await import('../../src/unifiedSpotRouter');
      await expect(executeUnifiedSpotPlan(selected,signer,conn,{
        executeForward,
      } as unknown as UnifiedSpotRouterDeps)).rejects
        .toThrow('UNIFIED_SPOT_FORWARD_APPROVED_QUOTE_CHANGED');
      expect(executeForward).not.toHaveBeenCalled();
    }
  });
  test('incorrect signer never reaches route preparation',async()=>{
    const prepareForward=jest.fn();
    await expect(executeUnifiedSpotOrder(request('buy'),Keypair.generate(),conn,
      undefined,{prepareForward} as unknown as UnifiedSpotRouterDeps))
      .rejects.toThrow('UNIFIED_SPOT_SIGNER_MISMATCH');
    expect(prepareForward).not.toHaveBeenCalled();
  });
});
