import {directSlippageBps,jupiterSlippageBps,manualSlippageBps,
  recordFinalizedSlippageRejection,recordFinalizedSlippageSuccess,
  resolveSlippageMode} from '../../src/smartSlippage';
const env=(overrides:Record<string,string>={})=>({SLIPPAGE_MODE:'auto',...overrides})as NodeJS.ProcessEnv;
test('Simple mode delegates live Order and Build to Jupiter RTSE',()=>{
  expect(resolveSlippageMode(env())).toBe('auto');
  expect(jupiterSlippageBps(env())).toBe('rtse');
});
test('Manual control applies to both Jupiter and direct venues at bounded exact bps',()=>{
  const cfg=env({SLIPPAGE_MODE:'manual',SLIPPAGE_PERCENT:'3.25'});
  expect(jupiterSlippageBps(cfg)).toBe(325);
  expect(directSlippageBps('pumpswap-amm','manual-mint',cfg)).toBe(325);
  expect(manualSlippageBps(cfg)).toBe(325);
});
test('Manual input cannot exceed the direct funded purchase cushion',()=>{
  expect(()=>manualSlippageBps(env({SLIPPAGE_PERCENT:'8'}))).toThrow('SLIPPAGE_MANUAL_OUTSIDE_FUNDED_BUY_LIMIT');
  expect(()=>manualSlippageBps(env({SLIPPAGE_PERCENT:'bad'}))).toThrow('SLIPPAGE_MANUAL_VALUE_INVALID');
});
test('Verified rejection adjusts only later direct trade, bounded and expires',()=>{
  const mint='slippage-failure-regression';
  const now=Date.now();
  expect(directSlippageBps('raydium-cpmm',mint,env(),now)).toBe(200);
  recordFinalizedSlippageRejection('raydium-cpmm',mint,now);
  expect(directSlippageBps('raydium-cpmm',mint,env(),now)).toBe(250);
  recordFinalizedSlippageSuccess('raydium-cpmm',mint);
  expect(directSlippageBps('raydium-cpmm',mint,env(),now)).toBe(200);
  recordFinalizedSlippageRejection('pumpswap-amm',mint,now);
  expect(directSlippageBps('pumpswap-amm',mint,env(),now)).toBe(550);
  expect(directSlippageBps('pumpswap-amm',mint,env(),now+120001)).toBe(500);
  expect(directSlippageBps('launchlab-curve',mint,env(),now)).toBe(500);
});
