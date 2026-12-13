import {Connection,Keypair} from '@solana/web3.js';
import {
  prepareUnifiedSpotPlan,executeUnifiedSpotPlan,UnifiedSpotRouterDeps,
} from '../../src/unifiedSpotRouter';
import type {ForwardSpotPlan} from '../../src/authorizedSpotForward';
import type {DirectFallbackPlan,DirectFallbackReceipt} from '../../src/authorizedDirectFallback';

const owner=Keypair.generate();
const mint=Keypair.generate().publicKey.toBase58();
const SOL='So11111111111111111111111111111111111111112';
const rpc={} as Connection;
const request=(direction:'buy'|'sell')=>({
  owner:owner.publicKey.toBase58(),tokenMint:mint,direction,
  inputAmountBaseUnits:'1000000',tokenDecimals:6,
});
function quoted(direction:'buy'|'sell'):ForwardSpotPlan {
  const r=request(direction);
  const inputMint=direction==='buy'?SOL:mint;
  const outputMint=direction==='buy'?mint:SOL;
  const quote={
    venue:'jupiter-build' as const,router:'metis' as const,
    inputMint,outputMint,inputAmountBaseUnits:r.inputAmountBaseUnits,
    expectedOutputBaseUnits:'250000',estimatedNativeFeeLamports:'5000',
    observedAtMs:Date.now(),
  };
  return {
    request:r,checkedAt:Date.now(),
    selection:{venue:'jupiter-build',router:'metis',comparedCount:2,
      score:'250000',reason:'highest-net-output'},
    selectedQuote:quote,quotes:[quote],unavailable:[],
    candidate:{venue:'jupiter-build'} as ForwardSpotPlan['candidate'],
  };
}
function direct(direction:'buy'|'sell'):DirectFallbackPlan{
  const r=request(direction);
  return {...r,checkedAt:Date.now(),
    pool:{poolType:'AMM',poolId:mint,poolInfo:{id:mint},pumpStage:null} as any,
    venue:'raydium-amm',slippageFraction:0.02,
  };
}
const result:DirectFallbackReceipt={
  venue:'raydium-amm',direction:'buy',signature:'someSignature',
  slot:42,tokenDeltaBaseUnits:'250000',netSolDeltaLamports:'-1005000',
  feeLamports:5000,explorerUrl:'https://solscan.io/tx/someSignature',
};
describe('unified router: both authorized spot directions',()=>{
  test.each(['buy','sell'] as const)(
    '%s chooses executable Jupiter candidate and executes exactly that route',
    async(direction)=>{
      const quote=quoted(direction);
      const prepareForward=jest.fn(async()=>quote);
      const prepareDirect=jest.fn(async()=>direct(direction));
      const executeForward=jest.fn(async()=>({
        plan:quote,receipt:{...result,direction,venue:'jupiter-build',
          tokenDeltaBaseUnits:direction==='buy'?'250000':'-1000000',
          netSolDeltaLamports:direction==='buy'?'-1005000':'125000'},
      }));
      const plan=await prepareUnifiedSpotPlan(request(direction),rpc,{
        prepareForward,prepareDirect,
      } as unknown as UnifiedSpotRouterDeps);
      expect(plan.kind).toBe('executable-quote');
      expect(plan.selectedVenue).toBe('jupiter-build');
      expect(prepareDirect).not.toHaveBeenCalled();
      const receipt=await executeUnifiedSpotPlan(plan,owner,rpc,{
        executeForward,
      } as unknown as UnifiedSpotRouterDeps);
      expect(receipt.direction).toBe(direction);
      expect(executeForward).toHaveBeenCalledTimes(1);
      expect(executeForward).toHaveBeenCalledWith(quote,owner,rpc,undefined);
    },
  );
  test.each(['buy','sell'] as const)(
    '%s considers direct AMM/Pump fallback only if no executable route exists',
    async(direction)=>{
      const prepareForward=jest.fn(async()=>{throw Error('FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE');});
      const prepareDirect=jest.fn(async()=>direct(direction));
      const executeDirect=jest.fn(async()=>({...result,direction,
        tokenDeltaBaseUnits:direction==='buy'?'250000':'-1000000',
        netSolDeltaLamports:direction==='buy'?'-1005000':'125000'}));
      const plan=await prepareUnifiedSpotPlan(request(direction),rpc,{
        prepareForward,prepareDirect,
      } as unknown as UnifiedSpotRouterDeps);
      expect(plan.kind).toBe('direct-fallback');
      expect(plan.selectedVenue).toBe('raydium-amm');
      expect(plan.estimatedOutputBaseUnits).toBeNull();
      expect(prepareDirect).toHaveBeenCalledTimes(1);
      await executeUnifiedSpotPlan(plan,owner,rpc,{
        executeDirect,
      } as unknown as UnifiedSpotRouterDeps);
      expect(executeDirect).toHaveBeenCalledTimes(1);
      expect(executeDirect).toHaveBeenCalledWith(
        expect.objectContaining({direction}),owner,rpc,
      );
    },
  );
  test('policy or quote errors never trigger direct fallback',async()=>{
    const prepareDirect=jest.fn();
    await expect(prepareUnifiedSpotPlan(request('buy'),rpc,{
      prepareForward:async()=>{throw Error('JUPITER_ORDER_INVALID_SIGNER');},
      prepareDirect,
    } as unknown as UnifiedSpotRouterDeps)).rejects.toThrow('JUPITER_ORDER_INVALID_SIGNER');
    expect(prepareDirect).not.toHaveBeenCalled();
  });
  test('direct candidate identity mismatch refuses route before signing',async()=>{
    const r=request('sell');
    const incorrect={...direct('sell'),owner:Keypair.generate().publicKey.toBase58()};
    await expect(prepareUnifiedSpotPlan(r,rpc,{
      prepareForward:async()=>{throw Error('FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE');},
      prepareDirect:async()=>incorrect,
    } as unknown as UnifiedSpotRouterDeps)).rejects.toThrow('UNIFIED_SPOT_DIRECT_IDENTITY_MISMATCH');
  });
  test('tampering route identity after preparation refuses dispatch',async()=>{
    const forward=quoted('buy');
    const plan=await prepareUnifiedSpotPlan(request('buy'),rpc,{
      prepareForward:async()=>forward,
    } as unknown as UnifiedSpotRouterDeps);
    const executeForward=jest.fn();
    await expect(executeUnifiedSpotPlan({...plan,selectedVenue:'jupiter-order' as any},
      owner,rpc,{executeForward} as unknown as UnifiedSpotRouterDeps))
      .rejects.toThrow('UNIFIED_SPOT_FORWARD_IDENTITY_MISMATCH');
    expect(executeForward).not.toHaveBeenCalled();
  });
  test('a different wallet cannot execute an approved route',async()=>{
    const plan=await prepareUnifiedSpotPlan(request('sell'),rpc,{
      prepareForward:async()=>quoted('sell'),
    } as unknown as UnifiedSpotRouterDeps);
    const executeForward=jest.fn();
    await expect(executeUnifiedSpotPlan(plan,Keypair.generate(),rpc,{
      executeForward,
    } as unknown as UnifiedSpotRouterDeps)).rejects.toThrow('UNIFIED_SPOT_SIGNER_MISMATCH');
    expect(executeForward).not.toHaveBeenCalled();
  });
});
