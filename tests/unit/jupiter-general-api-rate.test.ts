import {
  JUPITER_GENERAL_API_MIN_INTERVAL_MS,
  waitForJupiterGeneralApiBudget,
} from '../../src/jupiterApiRateGate';

describe('Jupiter free-tier quote/order budget gate',()=>{
  jest.setTimeout(12000);
  test('serializes simultaneous general endpoint requests to at most one per second',async()=>{
    const acquired=await Promise.all([0,1,2].map(async()=>{
      await waitForJupiterGeneralApiBudget();
      return Date.now();
    }));
    expect(JUPITER_GENERAL_API_MIN_INTERVAL_MS).toBeGreaterThanOrEqual(1000);
    expect(acquired[1]-acquired[0]).toBeGreaterThanOrEqual(1000);
    expect(acquired[2]-acquired[1]).toBeGreaterThanOrEqual(1000);
  });
});
