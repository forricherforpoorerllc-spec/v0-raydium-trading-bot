import {NextRequest} from 'next/server';
import * as fs from 'fs';
import * as path from 'path';
import {GET} from '../../app/api/token/lookup/route';
import {getJupiterRouteQuote} from '../../src/jupiterQuote';
import {getPoolInfoForToken} from '../../src/pool-keys';
import {getMint} from '@solana/spl-token';

jest.mock('@/lib/auth',()=>({requireAuth:()=>null}));
jest.mock('@/lib/rpc',()=>({getConnectionWithFallback:jest.fn(async()=>({}))}));
jest.mock('@/src/walletTokenCustody',()=>({resolveTokenProgram:jest.fn(async()=>jest.requireActual('@solana/spl-token').TOKEN_PROGRAM_ID)}));
jest.mock('@/src/pool-keys',()=>({getPoolInfoForToken:jest.fn()}));
jest.mock('@/src/jupiterQuote',()=>({getJupiterRouteQuote:jest.fn()}));
jest.mock('@solana/spl-token',()=>({...jest.requireActual('@solana/spl-token'),getMint:jest.fn()}));

const mint='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const SOL='So11111111111111111111111111111111111111112';
const quoted={
  source:'jupiter-v2-quote-only',inputMint:SOL,outputMint:mint,
  inputAmount:'1000000',outputAmount:'1340000',router:'metis',
  venues:['Meteora DLMM','Raydium CPMM'],canExecute:false,transaction:null,
};
const lookup=()=>GET(new NextRequest(
  'https://example.com/api/token/lookup?address='+mint));
const pool=getPoolInfoForToken as jest.Mock;
const quote=getJupiterRouteQuote as jest.Mock;
const getChainMint=getMint as jest.Mock;

describe('session onboarding discovers Jupiter-only markets read-only',()=>{
  const initialFetch=global.fetch;
  beforeEach(()=>{
    jest.clearAllMocks();
    global.fetch=jest.fn(async()=>({ok:true,json:async()=>({pairs:[]})})) as unknown as typeof fetch;
    pool.mockResolvedValue(null);
    quote.mockResolvedValue(quoted);
    getChainMint.mockResolvedValue({decimals:6});
  });
  afterAll(()=>{global.fetch=initialFetch});

  test('Jupiter-aggregated quote enables market discovery without a fabricated pool',async()=>{
    const response=await lookup();
    expect(response.status).toBe(200);
    const body=await response.json();
    expect(body.data.pool).toMatchObject({
      poolId:'',poolType:'UNAVAILABLE',poolEligible:false,routeEligible:true,
      jupiterRouteAvailable:true,jupiterRouter:'metis',jupiterQuoteOnly:true,
      jupiterVenues:['Meteora DLMM','Raydium CPMM'],
    });
    expect(quote).toHaveBeenCalledWith({
      inputMint:SOL,outputMint:mint,amountBaseUnits:'1000000',
    });
    expect(body.data.token.decimals).toBe(6);
  });
  test('direct Raydium/CPMM market remains eligible when Jupiter is unavailable',async()=>{
    pool.mockResolvedValue({poolId:'verified-pool-id',poolType:'CPMM',poolInfo:{}});
    quote.mockRejectedValue(Error('provider unavailable'));
    const body=await (await lookup()).json();
    expect(body.data.pool).toMatchObject({
      poolId:'verified-pool-id',poolType:'CPMM',poolEligible:true,
      routeEligible:true,jupiterRouteAvailable:false,
    });
  });
  test('no pool and no Jupiter quote leaves the market unavailable',async()=>{
    quote.mockRejectedValue(Error('no-route'));
    const body=await (await lookup()).json();
    expect(body.data.pool).toMatchObject({
      poolEligible:false,routeEligible:false,jupiterRouteAvailable:false,poolId:'',
    });
  });
  test('Jupiter response alone cannot prove a mint if chain verification fails',async()=>{
    getChainMint.mockRejectedValue(Error('RPC failed'));
    const response=await lookup();
    expect(response.status).toBe(404);
    const body=await response.json();
    expect(body.ok).toBe(false);
  });
  test('both CLI and dashboard no longer require a direct pool for read-only discovery',()=>{
    const cli=fs.readFileSync(path.resolve(__dirname,'../../src/index.ts'),'utf8');
    const ui=fs.readFileSync(path.resolve(__dirname,'../../app/dashboard/new-session/page.tsx'),'utf8');
    expect(cli).toContain('discoverStandaloneSpotRoutes({');
    expect(cli).toContain('!routes.directCandidate && !routes.jupiterCandidate');
    expect(cli).toContain('poolKeys = null;');
    expect(ui).toContain('p?.routeEligible === true');
    expect(ui).toContain('Jupiter route discovered without a direct pool ID');
  });
});
