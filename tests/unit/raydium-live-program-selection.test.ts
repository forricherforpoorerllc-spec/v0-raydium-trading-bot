/**
 * Production selector regressions from live Raydium API Dec 11, 2026:
 * AMM v4 and CPMM pools BOTH use API type "Standard".
 * Their deployed program IDs are distinct and must control routing.
 * All tests use synthetic public pool addresses; no live keys or RPC.
 */
import {Keypair} from '@solana/web3.js';
process.env.RPC_URL ||= 'https://offline.invalid';
const {selectSolQuotedRaydiumPool}=require('../../src/pool-keys');
const {swapConfig}=require('../../src/swapConfig');
const WSOL='So11111111111111111111111111111111111111112';
const RAY='4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';
const USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
function fixture(programId:string,type='Standard',mintA=WSOL,mintB=RAY){
  return {id:Keypair.generate().publicKey.toBase58(),
    programId,type,mintA:{address:mintA},mintB:{address:mintB},
    tvl:100000};
}
describe('Live Raydium AMM v4 / CPMM / CLMM program identity routing',()=>{
  test('CPMM with live Standard label is correctly classified as CPMM',()=>{
    const p=fixture(swapConfig.RAYDIUM_CPMM);
    expect(selectSolQuotedRaydiumPool([p],RAY)).toMatchObject({
      poolId:p.id,poolType:'CPMM',poolInfo:p,
    });
  });
  test('AMM v4 with the same Standard label stays AMM',()=>{
    const p=fixture(swapConfig.RAYDIUM_AMM_V4);
    expect(selectSolQuotedRaydiumPool([p],RAY)).toMatchObject({poolType:'AMM',poolId:p.id});
  });
  test('Concentrated with exact CLMM program stays CLMM',()=>{
    const p=fixture(swapConfig.RAYDIUM_CLMM,'Concentrated');
    expect(selectSolQuotedRaydiumPool([p],RAY)).toMatchObject({poolType:'CLMM'});
  });
  test('CPMM legacy StandardCpmm compatibility remains valid',()=>{
    const p=fixture(swapConfig.RAYDIUM_CPMM,'StandardCpmm');
    expect(selectSolQuotedRaydiumPool([p],RAY)).toMatchObject({poolType:'CPMM'});
  });
  test('reversed WSOL/token order still resolves CPMM',()=>{
    const p=fixture(swapConfig.RAYDIUM_CPMM,'Standard',RAY,WSOL);
    expect(selectSolQuotedRaydiumPool([p],RAY)).toMatchObject({poolType:'CPMM'});
  });
  test('does not skip top-ranked CPMM just because AMM v4 is available lower',()=>{
    const cpmm=fixture(swapConfig.RAYDIUM_CPMM);
    const amm=fixture(swapConfig.RAYDIUM_AMM_V4);
    expect(selectSolQuotedRaydiumPool([cpmm,amm],RAY)).toMatchObject({
      poolType:'CPMM',poolId:cpmm.id,
    });
  });
  test('rejects mismatched CLMM program falsely labeled Standard',()=>{
    expect(selectSolQuotedRaydiumPool(
      [fixture(swapConfig.RAYDIUM_CLMM,'Standard')],RAY)).toBeNull();
  });
  test('rejects fake CPMM program, arbitrary SOL pair and invalid account IDs',()=>{
    const evil=fixture(Keypair.generate().publicKey.toBase58());
    const usdcQuote=fixture(swapConfig.RAYDIUM_CPMM,'Standard',USDC,RAY);
    const badId={...fixture(swapConfig.RAYDIUM_CPMM),id:'not-a-pubkey'};
    expect(selectSolQuotedRaydiumPool([evil,usdcQuote,badId],RAY)).toBeNull();
  });
});
