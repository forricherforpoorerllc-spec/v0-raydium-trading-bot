import fs from 'node:fs'
import path from 'node:path'
const source=(file:string)=>fs.readFileSync(path.resolve(__dirname,'../../',file),'utf8');
describe('Existing launch-to-trading lifecycle wiring (source contract; no broadcast)',()=>{
  const route=source('app/api/launch/route.ts')
  const pump=route.split('// ── Auto-trade after pumpfun launch')[1]?.split('// Pump.fun launch has the same Jito')[0]||''
  const cpmm=route.split('// ── Auto-trade after raydium launch')[1]?.split('// A Jito acceptance ID')[0]||''
  test.each([['Pump.fun',pump],['CPMM',cpmm]])('%s preserves created session before distribution and reports starting only after start',(name,code)=>{
    const created=code.indexOf("tradingSession = { sessionId: result.sessionId, status: 'created' }")
    const funding=code.indexOf('await distributeToTradingWallets(')
    const accepted=code.indexOf("await mgr.startSession(result.sessionId)")
    const starting=code.indexOf("tradingSession = { sessionId: result.sessionId, status: 'starting' }")
    expect(created).toBeGreaterThan(-1)
    expect(funding).toBeGreaterThan(created)
    expect(accepted).toBeGreaterThan(funding)
    expect(starting).toBeGreaterThan(accepted)
    expect(code).toContain('tradingSessionId:tradingSession?.sessionId')
  })
  test('Pump.fun trading does not invent a graduated PumpSwap pool',()=>{
    expect(pump).toContain('poolInfo: null')
    expect(pump).not.toContain("poolType: 'PumpSwap'")
  })
  test('crashed session directs to its own recovery screen, never blind restart',()=>{
    const dashboard=source('app/dashboard/page.tsx')
    expect(dashboard).toContain('/dashboard/recover?session=')
    expect(dashboard).not.toContain('onResumeCrashed')
    const recovery=source('app/dashboard/recover/page.tsx')
    expect(recovery).toContain('new URLSearchParams(window.location.search).get("session")')
  })
})
