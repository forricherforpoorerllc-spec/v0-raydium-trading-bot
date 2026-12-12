import {exactCpmmPoolAmounts} from '../../src/launch/cpmmLiquidityUnits';
describe('Raydium CPMM original mint and liquidity sizing uses exact Solana u64 units',()=>{
  test('preserves 9-decimal token supply and precise 0.123456789 SOL deposit',()=>{
    const input=1_000_000_000_000_000_000n;
    expect(exactCpmmPoolAmounts(input,20,0.123456789)).toEqual({
      tokenUnits:200_000_000_000_000_000n,solLamports:123456789n,
    });
  });
  test('does not lose fractional base units on existing mint above Number.MAX_SAFE_INTEGER',()=>{
    const supply=9007199254740993n;
    const expected=supply*25n/100n;
    expect(exactCpmmPoolAmounts(supply,25,1).tokenUnits).toBe(expected);
  });
  test('exact decimal percentage and floor rounding work for existing mint supply',()=>{
    const supply=1234567891234567n;
    expect(exactCpmmPoolAmounts(supply,12.5,0.01)).toEqual({
      tokenUnits:supply/8n,solLamports:10000000n,
    });
  });
  test.each([0,-1,101,NaN,Infinity])('rejects invalid percentage %s',(percentage)=>{
    expect(()=>exactCpmmPoolAmounts(1000n,percentage,1)).toThrow();
  });
  test.each([0,-1,NaN,Infinity,1e-10])('rejects nonpositive or sub-lamport SOL %s',(sol)=>{
    expect(()=>exactCpmmPoolAmounts(1000n,20,sol)).toThrow();
  });
  test('rejects 0-token allocation and token supply beyond u64',()=>{
    expect(()=>exactCpmmPoolAmounts(1n,0.01,1)).toThrow('CPMM_POOL_AMOUNT_OUTSIDE_U64');
    expect(()=>exactCpmmPoolAmounts((1n<<64n),50,1)).toThrow('CPMM_SUPPLY_OUTSIDE_U64');
  });
});
