import { discoverStandaloneSpotRoutes } from '../../src/spotRouteDiscovery';
import { JUPITER_SOL_MINT, JupiterRouteQuote } from '../../src/jupiterQuote';

const mint='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const request={inputMint:JUPITER_SOL_MINT,outputMint:mint,amountBaseUnits:'1000000'};
const quote: JupiterRouteQuote={
 source:'jupiter-v2-quote-only',inputMint:JUPITER_SOL_MINT,outputMint:mint,
 inputAmount:'1000000',outputAmount:'207163533',router:'metis',
 feeBps:10,priceImpactPct:'-0.008282',venues:['Meteora DLMM'],
 fetchedAt:'2026-12-10T19:00:00Z',canExecute:false,transaction:null,
};

describe('standalone Solana spot route discovery (never executes transactions)',()=>{
 test('previously unsupported mint gets Jupiter quote with no direct pool',async()=>{
  const findDirectPool=jest.fn(async()=>null);
  const quoteJupiter=jest.fn(async()=>quote);
  const result=await discoverStandaloneSpotRoutes(request,{findDirectPool,quoteJupiter});
  expect(findDirectPool).toHaveBeenCalledWith(mint);
  expect(result).toMatchObject({
    selection:'jupiter-only-quote',directCandidate:null,errors:[],
    executionEnabled:false,
    jupiterCandidate:{provider:'jupiter',quote:{router:'metis',venues:['Meteora DLMM']}},
  });
 });
 test('preserves a valid Raydium direct candidate alongside Jupiter, without pretending they are comparable',async()=>{
  const result=await discoverStandaloneSpotRoutes(request,{
    findDirectPool:async()=>({poolId:'GtKKKs3yaPdHbQd2aZS4SfWhy8zQ988BJGnKNndLxYsN',poolType:'CLMM',poolInfo:{}}),
    quoteJupiter:async()=>quote,
  });
  expect(result.selection).toBe('compare-after-direct-quote');
  expect(result.directCandidate).toMatchObject({
    provider:'direct',venue:'Raydium',poolType:'CLMM',
    status:'pool-discovered-quote-required'
  });
  expect(result.jupiterCandidate?.status).toBe('priced-quote-execution-not-enabled');
  expect(result.executionEnabled).toBe(false);
 });
 test('preserves original PumpSwap adapter route when it is available',async()=>{
  const result=await discoverStandaloneSpotRoutes(request,{
    findDirectPool:async()=>({poolId:'curve111',poolType:'PumpSwap',poolInfo:{},pumpStage:'bonding-curve'}),
    quoteJupiter:async()=>quote
  });
  expect(result.directCandidate).toMatchObject({
    venue:'Pump.fun/PumpSwap',poolType:'PumpSwap',pumpStage:'bonding-curve',
  });
 });
 test('reports direct candidate if Jupiter unavailable, without treating missing quote as success',async()=>{
  const result=await discoverStandaloneSpotRoutes(request,{
    findDirectPool:async()=>({poolId:'pool-123',poolType:'CPMM',poolInfo:{}}),
    quoteJupiter:async()=>{throw Error('HTTP_429');},
  });
  expect(result.selection).toBe('direct-only-candidate');
  expect(result.errors).toEqual(['JUPITER_QUOTE_UNAVAILABLE']);
 });
 test('if direct discovery fails, still exposes Jupiter option',async()=>{
  const result=await discoverStandaloneSpotRoutes(request,{
    findDirectPool:async()=>{throw Error('TOKEN_DISCOVERY_TIMEOUT');},
    quoteJupiter:async()=>quote,
  });
  expect(result.selection).toBe('jupiter-only-quote');
  expect(result.errors).toEqual(['DIRECT_DISCOVERY_UNAVAILABLE']);
 });
 test('fails closed on no eligible provider',async()=>{
  const result=await discoverStandaloneSpotRoutes(request,{
    findDirectPool:async()=>null,
    quoteJupiter:async()=>{throw Error('JUPITER_FAILURE');},
  });
  expect(result.selection).toBe('no-route-available');
  expect(result.executionEnabled).toBe(false);
 });
 test('rejects a Jupiter response for the wrong mint and never labels it eligible',async()=>{
  const result=await discoverStandaloneSpotRoutes(request,{
    findDirectPool:async()=>null,
    quoteJupiter:async()=>({...quote,outputMint:JUPITER_SOL_MINT}),
  });
  expect(result.selection).toBe('no-route-available');
  expect(result.errors).toEqual(['JUPITER_QUOTE_UNAVAILABLE']);
 });
 test('rejects response with mismatched amount',async()=>{
  const result=await discoverStandaloneSpotRoutes(request,{
    findDirectPool:async()=>null,quoteJupiter:async()=>({...quote,inputAmount:'999999'}),
  });
  expect(result.selection).toBe('no-route-available');
 });
 test('rejects invalid amounts and mints before any provider calls',async()=>{
  const findDirectPool=jest.fn(),quoteJupiter=jest.fn();
  await expect(discoverStandaloneSpotRoutes({...request,amountBaseUnits:'0'},
    {findDirectPool,quoteJupiter})).rejects.toThrow('SPOT_ROUTE_INVALID_INPUT_AMOUNT');
  await expect(discoverStandaloneSpotRoutes({...request,outputMint:'bad'},
    {findDirectPool,quoteJupiter})).rejects.toThrow('SPOT_ROUTE_INVALID_MINT_PAIR');
  expect(findDirectPool).not.toHaveBeenCalled();
  expect(quoteJupiter).not.toHaveBeenCalled();
 });
 test('reversed token-to-SOL pair discovers existing direct pools without pretending it is a priced quote',async()=>{
  const findDirectPool=jest.fn(async()=>({poolId:'verified-pool',poolType:'CPMM' as const,poolInfo:{}}));
  const quoteJupiter=jest.fn(async()=>({...quote,inputMint:mint,outputMint:JUPITER_SOL_MINT}));
  const result=await discoverStandaloneSpotRoutes({
    inputMint:mint,outputMint:JUPITER_SOL_MINT,amountBaseUnits:'1000000',
  },{findDirectPool,quoteJupiter});
  expect(findDirectPool).toHaveBeenCalledWith(mint);
  expect(result.selection).toBe('compare-after-direct-quote');
  expect(result.directCandidate).toMatchObject({venue:'Raydium',poolType:'CPMM',status:'pool-discovered-quote-required'});
  expect(result.errors).toEqual([]);
 });
 test('non-SOL token-to-token quote never calls a SOL-only direct adapter',async()=>{
  const findDirectPool=jest.fn();
  const quoteJupiter=jest.fn(async()=>({...quote,inputMint:mint,outputMint:'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'}));
  const result=await discoverStandaloneSpotRoutes({
    inputMint:mint,outputMint:'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    amountBaseUnits:'1000000',
  },{findDirectPool,quoteJupiter});
  expect(findDirectPool).not.toHaveBeenCalled();
  expect(result.selection).toBe('jupiter-only-quote');
  expect(result.errors).toEqual([]);
 });
});
