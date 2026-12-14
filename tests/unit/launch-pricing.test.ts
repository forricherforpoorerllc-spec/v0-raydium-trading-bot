import {launchPlatformFeeLamports,launchPlatformFeeSol,type LaunchFeeVenue} from '../../src/launch/launchPricing'
describe('Approved fixed launch pricing',()=>{
  const cases: Array<[LaunchFeeVenue,number,number]>=[
    ['raydium-cpmm',0,90_000_000],
    ['raydium-amm-v4',0,100_000_000],['raydium-amm-v4',1,140_000_000],
    ['raydium-amm-v4',2,180_000_000],['raydium-amm-v4',3,220_000_000],
    ...(['pumpfun','pumpswap','launchlab'] as const).flatMap(venue=>
      [45_000_000,85_000_000,125_000_000,165_000_000].map((fee,count):[LaunchFeeVenue,number,number]=>[venue,count,fee])),
  ];
  test.each(cases)('%s %i wallet(s) = %i lamports',(venue,count,fee)=>{
    expect(launchPlatformFeeLamports(venue,count)).toBe(fee)
    expect(launchPlatformFeeSol(venue,count)).toBe(fee/1e9)
  })
  test.each([-1,4,0.5,NaN,Infinity])('rejects invalid wallet count %s',count=>{
    expect(()=>launchPlatformFeeLamports('pumpfun',count)).toThrow('LAUNCH_FEE_INVALID_WALLET_COUNT')
  })
  test('CPMM cannot be quoted with additional buyer wallets',()=>{
    expect(()=>launchPlatformFeeLamports('raydium-cpmm',1)).toThrow('LAUNCH_FEE_CPMM_POOL_ONLY')
  })
  test('rejects unknown venues',()=>{
    expect(()=>launchPlatformFeeLamports('unknown' as LaunchFeeVenue)).toThrow('LAUNCH_FEE_UNKNOWN_VENUE')
  })
})
