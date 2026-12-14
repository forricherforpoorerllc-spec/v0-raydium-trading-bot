import {NextRequest} from 'next/server';
import {POST} from '../../app/api/sessions/route';
import {getSessionManager} from '../../lib/session-manager';

jest.mock('@/lib/auth',()=>({requireAuth:()=>null}));
jest.mock('@/lib/user',()=>({getUserId:()=> 'audit-session-owner'}));
jest.mock('@/lib/session-manager',()=>({getSessionManager:jest.fn()}));
const factory=getSessionManager as jest.Mock;
const request=(body:unknown)=>new NextRequest('https://example.com/api/sessions',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify(body),
});
const valid={tokenAddress:'11111111111111111111111111111111',
  tokenName:'SessionQA',strategy:'INCREASE_MAKERS_VOLUME',
  walletCount:2,adminKeyMode:'generate',solToDistribute:0.1};

describe('session creation input validation before any wallet state',()=>{
  const create=jest.fn(async()=>({
    sessionId:'qa-session',
    adminWallet:'qa-admin-address',
    wallets:[],
  }));
  beforeEach(()=>{jest.clearAllMocks();factory.mockReturnValue({createSession:create})});
  test.each([
    null,[],42,true,
    {...valid,tokenName:123},
    {...valid,tokenAddress:null},
    {...valid,walletCount:1.5},
    {...valid,walletCount:0},
    {...valid,walletCount:101},
    {...valid,strategy:'NOT_A_STRATEGY'},
    {...valid,adminKeyMode:'unexpected'},
    {...valid,adminKeyMode:'import',adminPrivateKey:123},
    {...valid,solToDistribute:'1'},
    {...valid,solToDistribute:-1},
    {...valid,solToDistribute:Infinity},
    {...valid,tradingWallets:{}},
    {...valid,tradingWallets:[{number:1,address:'wallet-1',privateKey:'secret-1'}]},
    {...valid,tradingWallets:[
      {number:1,address:'wallet-1',privateKey:'secret-1'},
      {number:1,address:'wallet-2',privateKey:'secret-2'}]},
    {...valid,tradingWallets:[
      {number:1,address:'wallet-1',privateKey:'secret-1'},
      {number:2,address:'wallet-1',privateKey:'secret-2'}]},
    {...valid,tradingWallets:[
      {number:1,address:'wallet-1',privateKey:'secret-1'},
      {number:2,address:'wallet-2',privateKey:''}]},
  ])('malformed session request %# returns 400 with no wallet generation',async body=>{
    const r=await POST(request(body));
    expect(r.status).toBe(400);
    expect((await r.json()).ok).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });
  test('Jupiter-only discovery stores no fabricated direct pool identity',async()=>{
    const r=await POST(request({...valid,poolInfo:null}));
    expect(r.status).toBe(201);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].poolInfo).toBeNull();
  });
  test('a missing pool identity is not silently rewritten as Raydium AMM',async()=>{
    const r=await POST(request(valid));
    expect(r.status).toBe(201);
    expect(create.mock.calls[0][0].poolInfo).toBeNull();
  });
  test('valid strategy and wallet count reach existing manager unchanged',async()=>{
    const r=await POST(request(valid));
    expect(r.status).toBe(201);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({
      strategy:'INCREASE_MAKERS_VOLUME',walletCount:2,solToDistribute:0.1,
    });
    expect((await r.json()).data).not.toHaveProperty('adminPrivateKey');
  });
});
