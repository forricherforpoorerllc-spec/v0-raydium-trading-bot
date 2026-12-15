/**
 * The actual independently approved fallback to the funded direct DEX
 * executor: AMM/CLMM/CPMM and Pump curve/AMM. Venue selection and Solana
 * receipts use mocked RPC only. No funded runs or external posts.
 */
import {Connection,Keypair} from '@solana/web3.js';
import bs58 from 'bs58';
import RaydiumSwap from '../../src/RaydiumSwap';
import {getPoolInfoForToken} from '../../src/pool-keys';
import {verifySolQuotedPumpMarket} from '../../src/pumpMarketValidation';
import {executeUnderForwardWalletLock} from '../../src/authorizedSpotForward';
import {swapConfig} from '../../src/swapConfig';
import {
  prepareAuthorizedDirectFallback,executeAuthorizedDirectFallback,
} from '../../src/authorizedDirectFallback';
jest.mock('../../src/pool-keys',()=>({
  ...jest.requireActual('../../src/pool-keys'),
  getPoolInfoForToken:jest.fn(),
}));
jest.mock('../../src/pumpMarketValidation',()=>({
  verifySolQuotedPumpMarket:jest.fn(),
}));
jest.mock('../../src/authorizedSpotForward',()=>({
  executeUnderForwardWalletLock:jest.fn(async (_:string,perform:()=>Promise<any>)=>perform()),
}));
const mint=Keypair.generate().publicKey.toBase58();
const owner=Keypair.generate();
const sig=bs58.encode(Keypair.generate().secretKey.slice(0,64));
const getPool=getPoolInfoForToken as jest.Mock;
const verifyPump=verifySolQuotedPumpMarket as jest.Mock;
const lock=executeUnderForwardWalletLock as jest.Mock;
function conn(receipt?:any):Connection {
  return {
    rpcEndpoint:'https://offline.invalid',
    // No LaunchLab PDA exists for these original AMM/CPMM/Pump venues.
    // The added read-only probe must not change their existing route selection.
    getAccountInfo:jest.fn(async()=>null),
    getTransaction:jest.fn(async()=>receipt),
  } as any as Connection;
}
function pool(type:'AMM'|'CLMM'|'CPMM'|'PumpSwap'){
  return {poolType:type,poolId:Keypair.generate().publicKey.toBase58(),
    poolInfo:type==='PumpSwap'?{dexId:'pumpswap',mint,
      pairAddress:Keypair.generate().publicKey.toBase58()}:
      {id:''}};
}
function mockFinalized(direction:'buy'|'sell',amount:string,signature=sig){
  const pre=direction==='buy'?'0':amount;
  const post=direction==='buy'?'100000':'0';
  const prior=direction==='buy'?3000000:2000000;
  const after=direction==='buy'?prior-1005000:prior+1000000;
  return {slot:712345,
    transaction:{signatures:[signature],
      message:{staticAccountKeys:[owner.publicKey]}},
    meta:{err:null,fee:5000,preBalances:[prior],postBalances:[after],
      preTokenBalances:[{owner:owner.publicKey.toBase58(),mint,
        uiTokenAmount:{amount:pre}}],
      postTokenBalances:[{owner:owner.publicKey.toBase58(),mint,
        uiTokenAmount:{amount:post}}],
    },
  };
}
describe('independent direct-venue spot fallback, real bot adapter',()=>{
  let oldDry:boolean,oldEnv:string|undefined;
  beforeEach(()=>{
    oldDry=swapConfig.DRY_RUN;
    oldEnv=process.env.DRY_RUN;
    swapConfig.DRY_RUN=false;
    process.env.DRY_RUN='false';
    getPool.mockReset();verifyPump.mockReset();lock.mockClear();
    jest.spyOn(RaydiumSwap.prototype,'swap').mockResolvedValue(sig);
  });
  afterEach(()=>{
    swapConfig.DRY_RUN=oldDry;
    if(oldEnv===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=oldEnv;
    jest.restoreAllMocks();
  });
  test.each(['AMM','CLMM','CPMM'] as const)(
    '%s direct pool connects to the existing signed execution and verifies finalized receipt',
    async(type)=>{
      const p=pool(type);p.poolInfo={id:p.poolId};
      getPool.mockResolvedValue(p);
      const rpc=conn(mockFinalized('buy','1000000'));
      const request={owner:owner.publicKey.toBase58(),tokenMint:mint,
        direction:'buy' as const,inputAmountBaseUnits:'1000000',tokenDecimals:6};
      const plan=await prepareAuthorizedDirectFallback(request,rpc);
      expect(plan.venue).toBe(type==='AMM'?'raydium-amm':
        type==='CLMM'?'raydium-clmm':'raydium-cpmm');
      const result=await executeAuthorizedDirectFallback(plan,owner,rpc);
      expect(lock).toHaveBeenCalledTimes(1);
      expect((RaydiumSwap.prototype.swap as jest.Mock).mock.calls[0].slice(0,2))
        .toEqual(['buy',0.001]);
      expect(RaydiumSwap.prototype.swap).toHaveBeenCalledWith(
        'buy',0.001,mint,p.poolInfo,type,0.02);
      expect(result).toMatchObject({signature:sig,slot:712345,
        tokenDeltaBaseUnits:'100000',netSolDeltaLamports:'-1005000'});
    });
  test('PumpSwap AMM on-chain program selected, signed direct adapter and finalized sell',
    async()=>{
      const p=pool('PumpSwap');
      getPool.mockResolvedValue(p);
      verifyPump.mockResolvedValue('pump-amm');
      const rpc=conn(mockFinalized('sell','500000'));
      const request={owner:owner.publicKey.toBase58(),tokenMint:mint,
        direction:'sell' as const,inputAmountBaseUnits:'500000',tokenDecimals:6};
      const plan=await prepareAuthorizedDirectFallback(request,rpc);
      expect(plan.venue).toBe('pumpswap-amm');
      expect(verifyPump).toHaveBeenCalledTimes(1);
      const result=await executeAuthorizedDirectFallback(plan,owner,rpc);
      expect(RaydiumSwap.prototype.swap).toHaveBeenCalledWith(
        'sell',0.5,mint,p.poolInfo,'PumpSwap',swapConfig.SLIPPAGE_PERCENT/100);
      expect(result.direction).toBe('sell');
      expect(result.tokenDeltaBaseUnits).toBe('-500000');
    });
  test('automatic direct slippage remains venue-aware; manual mode is bounded and consistent',()=>{
    const oldMode=process.env.SLIPPAGE_MODE,oldPercent=process.env.SLIPPAGE_PERCENT;
    try{
      delete process.env.SLIPPAGE_MODE;
      const {approvedDirectSlippageFraction}=require('../../src/authorizedDirectFallback');
      expect(approvedDirectSlippageFraction('pumpswap-amm')).toBe(0.05);
      expect(approvedDirectSlippageFraction('launchlab-curve')).toBe(0.05);
      expect(approvedDirectSlippageFraction('pump-bonding-curve')).toBe(0.04);
      expect(approvedDirectSlippageFraction('raydium-cpmm')).toBe(0.02);
      process.env.SLIPPAGE_MODE='manual';
      process.env.SLIPPAGE_PERCENT='3';
      expect(approvedDirectSlippageFraction('pumpswap-amm')).toBe(0.03);
      expect(approvedDirectSlippageFraction('raydium-cpmm')).toBe(0.03);
      process.env.SLIPPAGE_PERCENT='7';
      expect(()=>approvedDirectSlippageFraction('pumpswap-amm'))
        .toThrow('SLIPPAGE_MANUAL_OUTSIDE_FUNDED_BUY_LIMIT');
    }finally{
      if(oldMode===undefined)delete process.env.SLIPPAGE_MODE;
      else process.env.SLIPPAGE_MODE=oldMode;
      if(oldPercent===undefined)delete process.env.SLIPPAGE_PERCENT;
      else process.env.SLIPPAGE_PERCENT=oldPercent;
    }
  });
  test('Pump.fun active bonding curve is a first-class verified direct buy market',
    async()=>{
      const p=pool('PumpSwap');p.poolInfo.dexId='pumpfun';
      getPool.mockResolvedValue(p);
      verifyPump.mockResolvedValue('bonding-curve');
      const plan=await prepareAuthorizedDirectFallback({
        owner:owner.publicKey.toBase58(),tokenMint:mint,direction:'buy',
        inputAmountBaseUnits:'1000000',tokenDecimals:6,
      },conn());
      expect(plan.venue).toBe('pump-bonding-curve');
    });
  test('Pump buy uses reduced principal so slippage never silently raises approved SOL input',
    async()=>{
      const p=pool('PumpSwap');p.poolInfo.dexId='pumpfun';
      getPool.mockResolvedValue(p);
      verifyPump.mockResolvedValue('bonding-curve');
      const rpc=conn(mockFinalized('buy','1000000'));
      const plan=await prepareAuthorizedDirectFallback({
        owner:owner.publicKey.toBase58(),tokenMint:mint,direction:'buy',
        inputAmountBaseUnits:'1000000',tokenDecimals:9,
      },rpc);
      const receipt=await executeAuthorizedDirectFallback(plan,owner,rpc);
      expect(receipt.venue).toBe('pump-bonding-curve');
      expect(RaydiumSwap.prototype.swap).toHaveBeenCalledTimes(1);
      const executedSol=(RaydiumSwap.prototype.swap as jest.Mock).mock.calls[0][1] as number;
      expect(executedSol).toBeGreaterThan(0);
      expect(executedSol).toBeLessThan(0.001);
      expect(executedSol*1.09).toBeLessThanOrEqual(0.001);
    });
  test('more than 5 SOL and imprecise large SPL amounts fail before signing',
    async()=>{
      getPool.mockResolvedValue(pool('AMM'));
      await expect(prepareAuthorizedDirectFallback({
        owner:owner.publicKey.toBase58(),tokenMint:mint,direction:'buy',
        inputAmountBaseUnits:'5000000001',tokenDecimals:9,
      },conn())).rejects.toThrow('DIRECT_SPOT_SOL_BUY_LIMIT_EXCEEDED');
      await expect(prepareAuthorizedDirectFallback({
        owner:owner.publicKey.toBase58(),tokenMint:mint,direction:'sell',
        inputAmountBaseUnits:'9007199254740992',tokenDecimals:9,
      },conn())).rejects.toThrow('DIRECT_SPOT_DECIMAL_NOT_EXACTLY_REPRESENTABLE');
      expect(getPool).not.toHaveBeenCalled();
    });
  test('delayed finalized RPC indexing retries only receipt reads, never a second order',
    async()=>{
      const p=pool('AMM');p.poolInfo={id:p.poolId};
      getPool.mockResolvedValue(p);
      const rpc=conn();
      (rpc.getTransaction as jest.Mock)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(mockFinalized('buy','1000000'));
      const plan=await prepareAuthorizedDirectFallback({
        owner:owner.publicKey.toBase58(),tokenMint:mint,direction:'buy',
        inputAmountBaseUnits:'1000000',tokenDecimals:9,
      },rpc);
      const receipt=await executeAuthorizedDirectFallback(plan,owner,rpc);
      expect(receipt.slot).toBe(712345);
      expect(rpc.getTransaction).toHaveBeenCalledTimes(2);
      expect(RaydiumSwap.prototype.swap).toHaveBeenCalledTimes(1);
    });
  test('post-submit missing finalized receipt stops and never submits a second trade',
    async()=>{
      const p=pool('CPMM');p.poolInfo={id:p.poolId};
      getPool.mockResolvedValue(p);
      const rpc=conn(null);
      const plan=await prepareAuthorizedDirectFallback({
        owner:owner.publicKey.toBase58(),tokenMint:mint,direction:'buy',
        inputAmountBaseUnits:'1000000',tokenDecimals:9,
      },rpc);
      await expect(executeAuthorizedDirectFallback(plan,owner,rpc))
        .rejects.toThrow('DIRECT_SPOT_FINALIZED_RECEIPT_UNRESOLVED');
      expect(RaydiumSwap.prototype.swap).toHaveBeenCalledTimes(1);
    });
  test('invalid signer and dry-run never sign or submit',
    async()=>{
      const p=pool('AMM');p.poolInfo={id:p.poolId};
      getPool.mockResolvedValue(p);
      const rpc=conn();
      const plan=await prepareAuthorizedDirectFallback({
        owner:owner.publicKey.toBase58(),tokenMint:mint,direction:'buy',
        inputAmountBaseUnits:'1000000',tokenDecimals:9,
      },rpc);
      await expect(executeAuthorizedDirectFallback(plan,Keypair.generate(),rpc))
        .rejects.toThrow('DIRECT_SPOT_SIGNER_OWNER_MISMATCH');
      process.env.DRY_RUN='true';
      await expect(executeAuthorizedDirectFallback(plan,owner,rpc))
        .rejects.toThrow('DIRECT_SPOT_LIVE_EXECUTION_DISABLED');
      expect(RaydiumSwap.prototype.swap).not.toHaveBeenCalled();
    });
});
