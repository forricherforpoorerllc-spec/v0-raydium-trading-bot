/**
 * Regression: starting Jito/direct sessions must not broadcast an unrequested
 * administrator seed buy merely to discover the token's venue.
 * All fixtures are offline; no RPC, funded credentials or transaction sending.
 */
import {resolveInitialTradingPool} from '../../src/tradingPoolStartup';
import type {PoolState} from '../../src/pool-keys';
import * as fs from 'fs';
import * as path from 'path';

const MINT='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const market=(poolType:PoolState['poolType']='CPMM'):PoolState=>({
  poolId:'offline-verified-pool',poolType,poolInfo:{id:'offline-verified-pool'},
  pumpStage:poolType==='PumpSwap'?'graduated':null,
});
const options=(lookup:(mint:string)=>Promise<PoolState|null>)=>({
  tokenMint:MINT,dryRun:false,maxRetries:3,retryIntervalMs:10,
  lookup,sleep:jest.fn(async()=>{}),
});

describe('read-only trading session pool startup',()=>{
  test('direct Raydium pool is accepted via lookup only, without transaction construction',async()=>{
    const lookup=jest.fn(async()=>market('CPMM'));
    const result=await resolveInitialTradingPool(options(lookup));
    expect(result.poolType).toBe('CPMM');
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith(MINT);
  });
  test('PumpSwap pool is accepted without making a startup buy',async()=>{
    const lookup=jest.fn(async()=>market('PumpSwap'));
    await expect(resolveInitialTradingPool(options(lookup))).resolves.toMatchObject({
      poolType:'PumpSwap',pumpStage:'graduated'
    });
    expect(lookup).toHaveBeenCalledTimes(1);
  });
  test('transient read failures and absent pools retry the same read only',async()=>{
    const lookup=jest.fn()
      .mockRejectedValueOnce(new Error('RPC temporarily unavailable'))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(market('AMM'));
    const cfg=options(lookup);
    await expect(resolveInitialTradingPool(cfg)).resolves.toMatchObject({poolType:'AMM'});
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(cfg.sleep).toHaveBeenCalledTimes(2);
  });
  test('unknown market blocks session startup; no fallback paid seed operation',async()=>{
    const lookup=jest.fn(async()=>null);
    const cfg=options(lookup);
    await expect(resolveInitialTradingPool(cfg)).rejects.toThrow('TRADING_POOL_NOT_VERIFIED_NO_SEND');
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(cfg.sleep).toHaveBeenCalledTimes(2);
  });
  test('invalid pool or unbounded retry configuration cannot enable trading',async()=>{
    const lookup=jest.fn(async()=>({...market(),poolType:'unsupported'} as unknown as PoolState));
    await expect(resolveInitialTradingPool(options(lookup))).rejects.toThrow('TRADING_POOL_NOT_VERIFIED_NO_SEND');
    expect(lookup).toHaveBeenCalledTimes(3);
    const cfg={...options(lookup),maxRetries:999};
    await expect(resolveInitialTradingPool(cfg)).rejects.toThrow('TRADING_POOL_DISCOVERY_CONFIG_INVALID_NO_SEND');
    expect(lookup).toHaveBeenCalledTimes(3);
  });
  test('DRY_RUN never even tries a network pool lookup',async()=>{
    const lookup=jest.fn(async()=>{throw new Error('Unexpected network call')});
    await expect(resolveInitialTradingPool({...options(lookup),dryRun:true})).resolves.toMatchObject({
      poolType:'AMM',poolId:'DRY_RUN_POOL_'+MINT.slice(0,8)
    });
    expect(lookup).not.toHaveBeenCalled();
  });
  test('real session startup is wired to discovery rather than an admin seed trade',()=>{
    const source=fs.readFileSync(path.resolve(__dirname,'../../src/startTrading.ts'),'utf8');
    expect(source).toContain('poolInfoCache = await resolveInitialTradingPool({');
    expect(source).not.toMatch(/await performSwap\(adminRaydiumSwap,\s*['"]buy['"]/);
  });
});
