import { PublicKey } from '@solana/web3.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyStartupPreparedRoute } from '../../src/sessionStartupRouteReadiness';

const owner = new PublicKey('11111111111111111111111111111111');
const mint = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const connection = {} as any;
const now = 200_000;
const intent = {connection,owner,tokenMint:mint,sessionId:'qa-original-session',delivery:'standard' as const};

function validPlan(input: string, kind = 'executable-quote') {
  return {
    kind,
    request:{owner:owner.toBase58(),tokenMint:mint,direction:'buy',inputAmountBaseUnits:input,tokenDecimals:9},
    selectedVenue:'jupiter-build',
    checkedAt:now-10,
  } as any;
}

describe('dashboard worker startup: prepared route BEFORE running, no broadcast',()=>{
  test('quote/simulated approved candidate establishes read-only readiness for the funded wallet',async()=>{
    const prepare=jest.fn(async (req:any)=>validPlan(req.inputAmountBaseUnits));
    const readBuyBudget=jest.fn(async()=>0.04);
    const result=await verifyStartupPreparedRoute(intent,{
      readBuyBudget,prepare,now:()=>now,
    });
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare.mock.calls[0][0]).toMatchObject({
      direction:'buy',tokenMint:mint,owner:owner.toBase58(),
      inputAmountBaseUnits:'2000000',tokenDecimals:9,
    });
    expect(result).toEqual({venue:'jupiter-build',kind:'executable-quote',
      inspectedAt:now,noTransactionSubmitted:true});
    expect(readBuyBudget).toHaveBeenCalledWith(connection,owner,'qa-original-session');
  });

  test('Jito startup checks its own delivery adapter, not a standard quote',async()=>{
    const prepare=jest.fn(async (req:any)=>validPlan(req.inputAmountBaseUnits,'jito-build'));
    const adminTipPayer=new PublicKey('So11111111111111111111111111111111111111112');
    const result=await verifyStartupPreparedRoute({
      ...intent,delivery:'jito',adminTipPayer,
    },{
      readBuyBudget:async()=>0.03,
      readAdminTipBalance:async()=>100000,
      prepare,now:()=>now,
    });
    expect(prepare.mock.calls[0][3]).toBe('jito');
    expect(prepare.mock.calls[0][4].toBase58()).toBe(adminTipPayer.toBase58());
    expect(result.kind).toBe('jito-build');
  });

  test('Jito without a verified admin tip wallet refuses readiness',async()=>{
    const prepare=jest.fn();
    await expect(verifyStartupPreparedRoute({...intent,delivery:'jito'},{
      readBuyBudget:async()=>0.03,prepare,now:()=>now,
    })).rejects.toThrow('SESSION_START_JITO_ADMIN_TIP_PAYER_REQUIRED_NO_SEND');
    expect(prepare).not.toHaveBeenCalled();
  });
  test('Jito with an unfunded admin tip wallet refuses readiness',async()=>{
    const prepare=jest.fn();
    await expect(verifyStartupPreparedRoute({
      ...intent,delivery:'jito',
      adminTipPayer:new PublicKey('So11111111111111111111111111111111111111112'),
    },{
      readBuyBudget:async()=>0.03,readAdminTipBalance:async()=>1,
      prepare,now:()=>now,
    })).rejects.toThrow('SESSION_START_JITO_ADMIN_TIP_UNFUNDED_NO_SEND');
    expect(prepare).not.toHaveBeenCalled();
  });
  test('no budget refuses readiness before asking for any route',async()=>{
    const prepare=jest.fn();
    await expect(verifyStartupPreparedRoute(intent,{
      readBuyBudget:async()=>0,prepare,now:()=>now,
    })).rejects.toThrow('SESSION_START_NO_VERIFIED_BUY_BUDGET_NO_SEND');
    expect(prepare).not.toHaveBeenCalled();
  });
  test('unverified or malformed budget refuses readiness',async()=>{
    const prepare=jest.fn();
    for(const budget of [Number.NaN,-1,Number.POSITIVE_INFINITY,0.000000002]){
      await expect(verifyStartupPreparedRoute(intent,{
        readBuyBudget:async()=>budget,prepare,now:()=>now,
      })).rejects.toThrow();
    }
    expect(prepare).not.toHaveBeenCalled();
  });
  test('a quote-only candidate without an executable adapter must fail closed',async()=>{
    const prepare=jest.fn(async (req:any)=>validPlan(req.inputAmountBaseUnits,'jupiter-quote-only'));
    await expect(verifyStartupPreparedRoute(intent,{
      readBuyBudget:async()=>0.04,prepare,now:()=>now,
    })).rejects.toThrow('SESSION_START_ROUTE_PREFLIGHT_INVALID_NO_SEND');
  });
  test('wrong mint/owner/amount in returned quote fails closed',async()=>{
    for(const mismatch of [{tokenMint:owner.toBase58()},{owner:mint},
      {inputAmountBaseUnits:'1000000'}]){
      const prepare=jest.fn(async (req:any)=>({
        ...validPlan(req.inputAmountBaseUnits),
        request:{...validPlan(req.inputAmountBaseUnits).request,...mismatch},
      }));
      await expect(verifyStartupPreparedRoute(intent,{
        readBuyBudget:async()=>0.04,prepare,now:()=>now,
      })).rejects.toThrow('SESSION_START_ROUTE_PREFLIGHT_INVALID_NO_SEND');
    }
  });
  test('stale candidate is not readiness proof',async()=>{
    const prepare=jest.fn(async (req:any)=>({
      ...validPlan(req.inputAmountBaseUnits),checkedAt:now-16000,
    }));
    await expect(verifyStartupPreparedRoute(intent,{
      readBuyBudget:async()=>0.04,prepare,now:()=>now,
    })).rejects.toThrow('SESSION_START_ROUTE_PREFLIGHT_INVALID_NO_SEND');
  });
  test('worker emits running AFTER the read-only route preflight, before invoking trading',()=>{
    const worker=readFileSync(resolve(__dirname,'../../src/sessionRunner.ts'),'utf8');
    const check=worker.indexOf('routeReadiness = await verifyStartupPreparedRoute({');
    const status=worker.indexOf("emitEvent('status', {\n    status: 'running'");
    const trade=worker.indexOf('await dynamicTrade(');
    expect(check).toBeGreaterThan(0);
    expect(status).toBeGreaterThan(check);
    expect(trade).toBeGreaterThan(status);
    expect(worker).toContain("if (shutdownInProgress) {");
  });
});
