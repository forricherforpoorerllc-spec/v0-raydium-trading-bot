/** Route-level health contract: capacity is not a crash. */
import {GET} from '../../app/api/health/route';
import {getSessionManager} from '../../lib/session-manager';

jest.mock('../../lib/session-manager',()=>({
  getSessionManager:jest.fn(),
}));
const manager=getSessionManager as jest.Mock;

describe('health liveness independent of admission capacity',()=>{
  const previous=process.env.MAX_ACTIVE_SESSIONS_GLOBAL;
  beforeEach(()=>{
    process.env.MAX_ACTIVE_SESSIONS_GLOBAL='2';
    manager.mockReset();
  });
  afterAll(()=>{
    if(previous===undefined)delete process.env.MAX_ACTIVE_SESSIONS_GLOBAL;
    else process.env.MAX_ACTIVE_SESSIONS_GLOBAL=previous;
  });
  test.each([
    [0,true],
    [1,true],
    [2,false],
    [4,false],
  ])('%s active sessions return liveness 200, capacityAvailable %s',
    async(active,available)=>{
      manager.mockReturnValue({getActiveCounts:()=>({
        global:active,perUser:{},
      })});
      const response=await GET();
      const payload=await response.json();
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(payload.ok).toBe(true);
      expect(payload.capacityAvailable).toBe(available);
      expect(payload.activeSessions).toBe(active);
      expect(payload.maxSessions).toBe(2);
    },
  );
  test('actual manager failure is an unhealthy 500',async()=>{
    manager.mockImplementation(()=>{throw Error('manager unavailable')});
    const result=await GET();
    expect(result.status).toBe(500);
    expect((await result.json()).ok).toBe(false);
  });
});
