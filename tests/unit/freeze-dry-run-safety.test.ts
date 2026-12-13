/** No freeze/thaw request may spend funds under global DRY_RUN. */
import {NextRequest} from 'next/server';
import {POST} from '../../app/api/freeze/action/route';
import {submitCustodyTransfer} from '../../src/custodySettlement';
import {getConnectionWithFallback} from '../../lib/rpc';
jest.mock('@/lib/auth',()=>({requireAuth:()=>null}));
jest.mock('@/lib/rpc',()=>({getConnectionWithFallback:jest.fn()}));
jest.mock('@/src/custodySettlement',()=>({submitCustodyTransfer:jest.fn()}));

describe('freeze/thaw no-broadcast boundary',()=>{
  const previous=process.env.DRY_RUN;
  const rpc=getConnectionWithFallback as jest.Mock;
  const send=submitCustodyTransfer as jest.Mock;
  beforeEach(()=>{jest.clearAllMocks();process.env.DRY_RUN='true'});
  afterAll(()=>{
    if(previous===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=previous;
  });
  const request=(body:unknown)=>new NextRequest(
    'https://example.com/api/freeze/action',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body),
    });
  test.each(['freeze','thaw','freeze_all','thaw_all','freeze_whales'] as const)(
    'blocks %s before acquiring RPC or signing',async action=>{
      const res=await POST(request({
        action,mint:'11111111111111111111111111111111',
        adminPrivateKey:'test-secret-never-used',
      }));
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe('DRY_RUN_FREEZE_BROADCAST_DISABLED');
      expect(rpc).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });
  test.each([null,[],17])('malformed body %p returns JSON 400',async body=>{
    const res=await POST(request(body));
    expect(res.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});
