/** Read-only wallet balances must never appear as zero after RPC outages. */
import {NextRequest} from 'next/server';
import {GET} from '../../app/api/sessions/[id]/wallets/route';
import {getSessionManager} from '../../lib/session-manager';
jest.mock('@/lib/session-manager',()=>({getSessionManager:jest.fn()}));
jest.mock('@/lib/auth',()=>({requireAuth:()=>null}));
jest.mock('@/lib/user',()=>({getUserId:()=> 'owned-user'}));

const manager=getSessionManager as jest.Mock;
const request=new NextRequest('https://example.com/api/sessions/qa-session/wallets');
const params={params:Promise.resolve({id:'qa-session'})};

describe('wallet-balance read-only API truthfulness',()=>{
  beforeEach(()=>jest.clearAllMocks());
  test('RPC outage returns JSON 503 instead of empty or zero balance',async()=>{
    manager.mockReturnValue({
      checkOwnership:()=>true,
      getWalletBalances:jest.fn(async()=>{
        throw new Error('RPC failed: https://rpc.example/?key=DO_NOT_REVEAL');
      }),
    });
    const res=await GET(request,params);
    const body=await res.json();
    expect(res.status).toBe(503);
    expect(body.ok).toBe(false);
    expect(body).not.toHaveProperty('data');
    expect(body.error).toMatch(/could not be verified/);
    expect(JSON.stringify(body)).not.toContain('DO_NOT_REVEAL');
  });
  test('verified balance is returned unchanged, including actual zero',async()=>{
    const data=[{address:'test-address',number:1,role:'trading',
      sol:0,tokens:0,tokenSymbol:'QA',txCount:0}];
    manager.mockReturnValue({
      checkOwnership:()=>true,
      getWalletBalances:jest.fn(async()=>data),
    });
    const res=await GET(request,params);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body=await res.json();
    expect(body.ok).toBe(true);
    expect(body.data).toMatchObject([{sol:0,balance:0}]);
  });
  test('unknown owner never queries another wallet balance',async()=>{
    const balance=jest.fn();
    manager.mockReturnValue({
      checkOwnership:()=>false,
      getWalletBalances:balance,
    });
    const res=await GET(request,params);
    expect(res.status).toBe(404);
    expect(balance).not.toHaveBeenCalled();
  });
});
