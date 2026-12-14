import {selectActiveTradingSession} from '../../lib/trading-session-selection'
describe('Volume dashboard mint handoffs',()=>{
  const sessions=[
    {id:'other',tokenAddress:'mint-other',status:'running'},
    {id:'target',tokenAddress:'mint-target',status:'starting'},
    {id:'finished',tokenAddress:'mint-target',status:'completed'},
  ];
  test('explicit mint chooses its own active session, not the first active one',()=>{
    expect(selectActiveTradingSession(sessions,'mint-target')?.id).toBe('target');
  });
  test('unmatched mint stays in setup instead of opening another token',()=>{
    expect(selectActiveTradingSession(sessions,'mint-absent')).toBeUndefined();
  });
  test('direct entry preserves existing active-session behavior',()=>{
    expect(selectActiveTradingSession(sessions)?.id).toBe('other');
  });
  test('never resumes a completed or error session just because the mint matches',()=>{
    expect(selectActiveTradingSession([{id:'done',tokenAddress:'mint-target',status:'completed'}],'mint-target')).toBeUndefined();
    expect(selectActiveTradingSession([{id:'failed',tokenAddress:'mint-target',status:'error'}],'mint-target')).toBeUndefined();
  });
})
