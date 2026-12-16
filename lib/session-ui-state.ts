/** Durable presentation-only snapshot for the temporary session dashboard.
 * Never changes trade execution, custody or wallet records.
 */
import * as fs from 'fs'
import * as path from 'path'

export interface UiLapSummary {
  lap: number
  totalSolCollected: number
  totalTokensCollected: number
  ts: number
}
export type UiProgressStage = 'trading' | 'collecting'
export interface UiSessionState {
  elapsedMs: number
  runningSinceMs: number | null
  progress: { stage: UiProgressStage; lap: number } | null
  lastLap: UiLapSummary | null
}
const EMPTY: UiSessionState = {
  elapsedMs: 0, runningSinceMs: null, progress: null, lastLap: null,
}
function statePath(sessionId: string, dir: string): string {
  if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(sessionId)) throw Error('Invalid session ID')
  return path.join(dir, sessionId + '.ui-state.json')
}
export function readSessionUiState(sessionId: string, dir: string): UiSessionState {
  const file = statePath(sessionId, dir)
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<UiSessionState>
    return {
      elapsedMs: Number.isFinite(v.elapsedMs) && Number(v.elapsedMs) >= 0 ? Number(v.elapsedMs) : 0,
      runningSinceMs: typeof v.runningSinceMs === 'number' && Number.isFinite(v.runningSinceMs)
        ? v.runningSinceMs : null,
      progress: v.progress && ['trading', 'collecting'].includes(v.progress.stage) &&
        Number.isSafeInteger(v.progress.lap) && v.progress.lap > 0 ? v.progress : null,
      lastLap: v.lastLap && Number.isSafeInteger(v.lastLap.lap) &&
        Number.isFinite(v.lastLap.totalSolCollected) &&
        Number.isFinite(v.lastLap.totalTokensCollected) &&
        Number.isFinite(v.lastLap.ts) ? v.lastLap : null,
    }
  } catch (error: any) {
    if (error?.code === 'ENOENT') return { ...EMPTY }
    throw error
  }
}
function writeState(sessionId: string, dir: string, state: UiSessionState): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const dest = statePath(sessionId, dir)
  const temp = dest + '.' + process.pid + '.tmp'
  try {
    fs.writeFileSync(temp, JSON.stringify(state), { mode: 0o600 })
    fs.renameSync(temp, dest)
  } finally {
    try { fs.unlinkSync(temp) } catch { /* renamed */ }
  }
}
/** Idempotent transitions: re-emitted running/paused cannot reset the clock. */
export function setSessionUiClockRunning(sessionId: string, dir: string, running: boolean, now = Date.now()): void {
  const state = readSessionUiState(sessionId, dir)
  if (running === (state.runningSinceMs !== null)) return
  if (running) state.runningSinceMs = now
  else {
    state.elapsedMs += Math.max(0, now - state.runningSinceMs!)
    state.runningSinceMs = null
  }
  writeState(sessionId, dir, state)
}
export function updateSessionUiProgress(sessionId: string, dir: string,
  progress: { stage: UiProgressStage; lap: number }): void {
  const state = readSessionUiState(sessionId, dir)
  if (state.progress?.stage === progress.stage && state.progress.lap === progress.lap) return
  state.progress = progress
  writeState(sessionId, dir, state)
}
export function completeSessionUiLap(sessionId: string, dir: string,
  completed: UiLapSummary): void {
  const state = readSessionUiState(sessionId, dir)
  state.progress = null
  state.lastLap = completed
  writeState(sessionId, dir, state)
}
export function getSessionUiView(sessionId: string, dir: string, now = Date.now()) {
  const state = readSessionUiState(sessionId, dir)
  return {
    elapsedTradingMs: Math.max(0, state.elapsedMs + (
      state.runningSinceMs !== null ? Math.max(0, now - state.runningSinceMs) : 0)),
    clockAsOfMs: now,
    clockRunning: state.runningSinceMs !== null,
    currentProgress: state.progress,
    lastCompletedLap: state.lastLap,
  }
}
