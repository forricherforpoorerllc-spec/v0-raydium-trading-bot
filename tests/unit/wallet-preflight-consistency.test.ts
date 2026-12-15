import {Keypair} from '@solana/web3.js';
import bs58 from 'bs58';

jest.mock('@/lib/auth',()=>({requireAuth:jest.fn(()=>null)}));
jest.mock('@/lib/rpc',()=>({getConnectionWithFallback:jest.fn()}));

import {getConnectionWithFallback} from '@/lib/rpc';
import {POST} from '@/app/api/wallet/preflight/route';

const rpc=getConnectionWithFallback as jest.Mock;
const req=(body:any)=>({json:async()=>body} as any);
describe('wallet preflight — dry-run and live balance semantics',()=>{
  const signer=bs58.encode(Keypair.generate().secretKey);
  const previousDry=process.env.DRY_RUN;
  const previousBalance=process.env.SIM_INITIAL_SOL;
  afterAll(()=>{
    if(previousDry===undefined)delete process.env.DRY_RUN;else process.env.DRY_RUN=previousDry;
    if(previousBalance===undefined)delete process.env.SIM_INITIAL_SOL;
    else process.env.SIM_INITIAL_SOL=previousBalance;
  });
  beforeEach(()=>{
    jest.clearAllMocks();
    process.env.DRY_RUN='true';
    process.env.SIM_INITIAL_SOL='0.25';
  });
  test('simulated wallet below required SOL is not reported sufficient',async()=>{
    const response=await POST(req({privateKey:signer,requiredSol:0.5}));
    expect(response.status).toBe(200);
    const v=(await response.json()).data;
    expect(v.balanceSol).toBe(0.25);
    expect(v.requiredSol).toBe(0.5);
    expect(v.sufficient).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
  test('simulated wallet at the required amount is sufficient',async()=>{
    const response=await POST(req({privateKey:signer,requiredSol:0.25}));
    expect((await response.json()).data.sufficient).toBe(true);
  });
  test.each([-1,Number.NaN,Number.POSITIVE_INFINITY])('rejects invalid requested SOL: %s',async requiredSol=>{
    const response=await POST(req({privateKey:signer,requiredSol}));
    expect(response.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
  test('a zero requested amount remains a valid wallet identity preflight',async()=>{
    const response=await POST(req({privateKey:signer,requiredSol:0}));
    expect((await response.json()).data.sufficient).toBe(true);
  });
  test('wallet funding preflight includes the separate 1.5% funding charge',async()=>{
    process.env.SIM_INITIAL_SOL='1.01525';
    const res=await POST(req({privateKey:signer,solToDistribute:1,walletCount:20,distributeTokens:false}));
    expect(res.status).toBe(200);
    const {data}=await res.json();
    expect(data.distributionBudget.requestedLamports).toBe(1_000_000_000);
    expect(data.distributionBudget.feeLamports).toBe(15_000_000);
    expect(data.distributionBudget.txFeeBufferLamports).toBe(210_000);
    expect(data.requiredSol).toBe(1.01521);
    expect(data.sufficient).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
  });
  test('live preflight compares actual RPC SOL, not simulated balance',async()=>{
    process.env.DRY_RUN='false';
    rpc.mockResolvedValue({getBalance:jest.fn(async()=>200_000_000)});
    const response=await POST(req({privateKey:signer,requiredSol:0.5}));
    expect((await response.json()).data).toMatchObject({balanceSol:0.2,requiredSol:0.5,sufficient:false});
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
