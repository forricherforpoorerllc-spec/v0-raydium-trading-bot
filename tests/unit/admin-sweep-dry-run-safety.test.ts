import {NextRequest} from 'next/server';
import {POST} from '../../app/api/admin/sweep/route';
import {getConnectionWithFallback} from '../../lib/rpc';
import {submitCustodyTransfer} from '../../src/custodySettlement';
jest.mock('@/lib/admin-auth',()=>({requireAdminToken:()=>null}));
jest.mock('@/lib/rpc',()=>({getConnectionWithFallback:jest.fn()}));
jest.mock('@/src/custodySettlement',()=>({submitCustodyTransfer:jest.fn()}));

describe('administrator recovery API respects global no-broadcast mode',()=>{
  const old=process.env.DRY_RUN;
  const rpc=getConnectionWithFallback as jest.Mock;
  const send=submitCustodyTransfer as jest.Mock;
  beforeEach(()=>{jest.clearAllMocks();process.env.DRY_RUN='true'});
  afterAll(()=>{
    if(old===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=old;
  });
  const req=(data:unknown)=>new NextRequest('https://example.com/api/admin/sweep',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(data),
  });
  test('dry-run refuses custody broadcast even for authenticated operator',async()=>{
    const res=await POST(req({
      userId:'qa-owner',sessionId:'test-session',
      publicKeys:[],destination:'11111111111111111111111111111111',
    }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('DRY_RUN_CUSTODY_BROADCAST_DISABLED');
    expect(rpc).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
  test('dry-run does not access recovery state for missing payload',async()=>{
    const res=await POST(req(null));
    expect(res.status).toBe(409);
    expect(rpc).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
