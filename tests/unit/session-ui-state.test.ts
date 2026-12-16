import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  getSessionUiView, readSessionUiState, setSessionUiClockRunning,
  updateSessionUiProgress, completeSessionUiLap,
} from '../../lib/session-ui-state'

describe('durable session activity UI state', () => {
  let dir: string
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-ui-')) })
  afterEach(() => fs.rmSync(dir,{recursive:true,force:true}))
  const session = 'qa-session'

  it('starts at zero and never counts idle time', () => {
    expect(getSessionUiView(session,dir,1000).elapsedTradingMs).toBe(0)
    setSessionUiClockRunning(session,dir,false,2000)
    expect(getSessionUiView(session,dir,3000).elapsedTradingMs).toBe(0)
  })

  it('counts live time, freezes on pause and survives read/reload and resume', () => {
    setSessionUiClockRunning(session,dir,true,1000)
    setSessionUiClockRunning(session,dir,true,2000)
    expect(getSessionUiView(session,dir,61000).elapsedTradingMs).toBe(60000)
    setSessionUiClockRunning(session,dir,false,61000)
    expect(getSessionUiView(session,dir,91000).elapsedTradingMs).toBe(60000)
    setSessionUiClockRunning(session,dir,true,100000)
    expect(getSessionUiView(session,dir,103500).elapsedTradingMs).toBe(63500)
    setSessionUiClockRunning(session,dir,false,103500)
    expect(getSessionUiView(session,dir,190000).elapsedTradingMs).toBe(63500)
    expect(getSessionUiView(session,dir,190000).clockRunning).toBe(false)
  })

  it('remembers the collecting transition and final confirmed collection', () => {
    updateSessionUiProgress(session,dir,{stage:'trading',lap:4})
    expect(getSessionUiView(session,dir).currentProgress?.stage).toBe('trading')
    updateSessionUiProgress(session,dir,{stage:'collecting',lap:4})
    expect(getSessionUiView(session,dir).currentProgress?.stage).toBe('collecting')
    completeSessionUiLap(session,dir,{
      lap:4,totalSolCollected:0.8421,totalTokensCollected:8420,ts:12345,
    })
    expect(getSessionUiView(session,dir).currentProgress).toBeNull()
    expect(getSessionUiView(session,dir).lastCompletedLap?.totalSolCollected).toBe(0.8421)
    expect(readSessionUiState(session,dir).lastLap?.lap).toBe(4)
  })
})
