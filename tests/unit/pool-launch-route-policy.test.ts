import {selectPoolLaunchRoute} from '../../src/launch/poolRoutePolicy';

describe('pool launch route capabilities without broadcast',()=>{
  test('no initial buys preserves existing CPMM create-pool adapter',()=>{
    expect(selectPoolLaunchRoute(0)).toEqual({
      ok:true,intent:'pool-only',family:'cpmm',
      adapter:'existing-cpmm-pool-only',buyCount:0,
    });
  });
  test.each([1,2,3])('no existing CPMM sequential buy fallback for %i initial buys',(count)=>{
    const route=selectPoolLaunchRoute(count);
    expect(route).toMatchObject({
      ok:false,intent:'pool-with-purchases',
      code:'RAYDIUM_ATOMIC_POOL_SNIPE_UNAVAILABLE_NO_SUBMISSION',
      buyCount:count,
      candidateFamilies:['amm-v4','clmm'],
      noBroadcast:true,
    });
    expect(route).not.toHaveProperty('adapter');
  });
  test.each([-1,1.5,4,NaN,Infinity])('invalid buyer count %s rejects before any side effect',(n)=>{
    expect(()=>selectPoolLaunchRoute(n)).toThrow('POOL_ROUTE_INVALID_BUY_COUNT');
  });
});
