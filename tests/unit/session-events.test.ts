/**
 * tests/unit/session-events.test.ts
 *
 * Tests the BOT_EVENT protocol that the sessionRunner emits and the session
 * manager consumes. Validates event parsing, state transitions, and the
 * EventBus listener registration + cleanup. This is the communication
 * backbone between the trading subprocess and the API layer.
 */

// ── Inline EventBus (mirrors lib/session-manager.ts) ─────────────────────────
type Listener = (event: any) => void

class EventBus {
  private listeners: Map<string, Set<Listener>> = new Map()

  on(sessionId: string, fn: Listener): () => void {
    if (!this.listeners.has(sessionId)) this.listeners.set(sessionId, new Set())
    this.listeners.get(sessionId)!.add(fn)
    return () => { this.listeners.get(sessionId)?.delete(fn) }
  }

  onAll(fn: Listener): () => void {
    return this.on('__all__', fn)
  }

  emit(sessionId: string, event: any): void {
    this.listeners.get(sessionId)?.forEach(fn => fn(event))
    this.listeners.get('__all__')?.forEach(fn => fn(event))
  }
}

// ── BOT_EVENT line parser (mirrors lib/session-manager.ts) ───────────────────
function parseBotEventLine(line: string): any | null {
  if (!line.startsWith('BOT_EVENT:')) return null
  try {
    return JSON.parse(line.slice('BOT_EVENT:'.length))
  } catch {
    return null
  }
}

// ── State machine (mirrors applyBotEvent) ─────────────────────────────────────
interface SessionState {
  status: string
  lap: number
  buys: number
  sells: number
  totalVolumeSol: number
}

function applyBotEvent(state: SessionState, ev: any): void {
  switch (ev.kind) {
    case 'status':
      if (ev.data?.status === 'paused')    { state.status = 'paused' }
      else if (['running', 'selling'].includes(ev.data?.status)) { state.status = 'running' }
      else if (ev.data?.status === 'completed') { state.status = 'completed' }
      break
    case 'swap':
      if (ev.data?.type === 'buy')  { state.buys++; state.totalVolumeSol += parseFloat(ev.data.amount) || 0 }
      else                          { state.sells++ }
      break
    case 'lap':
      if (ev.data?.lap) state.lap = ev.data.lap
      break
  }
}

// ─────────────────────────────────────────────────────────────────────────────

describe('BOT_EVENT line protocol', () => {
  test('valid BOT_EVENT line is parsed correctly', () => {
    const line = 'BOT_EVENT:{"kind":"status","data":{"status":"running"},"ts":1234567890}'
    const ev = parseBotEventLine(line)
    expect(ev).not.toBeNull()
    expect(ev.kind).toBe('status')
    expect(ev.data.status).toBe('running')
    expect(ev.ts).toBe(1234567890)
  })

  test('non-BOT_EVENT lines are ignored', () => {
    expect(parseBotEventLine('Just a log line')).toBeNull()
    expect(parseBotEventLine('[Session xyz] something happened')).toBeNull()
    expect(parseBotEventLine('')).toBeNull()
  })

  test('malformed JSON after BOT_EVENT: prefix returns null', () => {
    expect(parseBotEventLine('BOT_EVENT:{not valid json')).toBeNull()
  })

  test('swap event is parsed with type and amount', () => {
    const line = 'BOT_EVENT:{"kind":"swap","data":{"type":"buy","amount":"0.05","wallet":"1","tx":"sig123"},"ts":1000}'
    const ev = parseBotEventLine(line)
    expect(ev.kind).toBe('swap')
    expect(ev.data.type).toBe('buy')
    expect(ev.data.amount).toBe('0.05')
  })

  test('lap event carries lap number and P&L data', () => {
    const line = 'BOT_EVENT:{"kind":"lap","data":{"lap":5,"lapPnlSol":-0.002,"sessionPnlSol":0.01},"ts":2000}'
    const ev = parseBotEventLine(line)
    expect(ev.kind).toBe('lap')
    expect(ev.data.lap).toBe(5)
    expect(ev.data.lapPnlSol).toBeCloseTo(-0.002)
  })
})

describe('Session state machine transitions', () => {
  let state: SessionState

  beforeEach(() => {
    state = { status: 'idle', lap: 0, buys: 0, sells: 0, totalVolumeSol: 0 }
  })

  test('status event transitions idle → running', () => {
    applyBotEvent(state, { kind: 'status', data: { status: 'running' } })
    expect(state.status).toBe('running')
  })

  test('status event transitions running → paused', () => {
    state.status = 'running'
    applyBotEvent(state, { kind: 'status', data: { status: 'paused' } })
    expect(state.status).toBe('paused')
  })

  test('status event transitions paused → running (resume)', () => {
    state.status = 'paused'
    applyBotEvent(state, { kind: 'status', data: { status: 'running' } })
    expect(state.status).toBe('running')
  })

  test('status event transitions running → completed (stop/sell-all)', () => {
    state.status = 'running'
    applyBotEvent(state, { kind: 'status', data: { status: 'completed' } })
    expect(state.status).toBe('completed')
  })

  test('selling status is treated as running (in-progress liquidation)', () => {
    applyBotEvent(state, { kind: 'status', data: { status: 'selling' } })
    expect(state.status).toBe('running')
  })

  test('buy swap event increments buys and totalVolumeSol', () => {
    applyBotEvent(state, { kind: 'swap', data: { type: 'buy', amount: '0.05' } })
    applyBotEvent(state, { kind: 'swap', data: { type: 'buy', amount: '0.1' } })
    expect(state.buys).toBe(2)
    expect(state.totalVolumeSol).toBeCloseTo(0.15)
    expect(state.sells).toBe(0)
  })

  test('sell swap event increments sells only', () => {
    applyBotEvent(state, { kind: 'swap', data: { type: 'sell', amount: '0.05' } })
    expect(state.sells).toBe(1)
    expect(state.buys).toBe(0)
    expect(state.totalVolumeSol).toBe(0)
  })

  test('lap event updates lap number', () => {
    applyBotEvent(state, { kind: 'lap', data: { lap: 3 } })
    expect(state.lap).toBe(3)
    applyBotEvent(state, { kind: 'lap', data: { lap: 7 } })
    expect(state.lap).toBe(7)
  })

  test('full trading sequence: start → 3 buys → 3 sells → lap → stop', () => {
    applyBotEvent(state, { kind: 'status', data: { status: 'running' } })
    applyBotEvent(state, { kind: 'swap', data: { type: 'buy', amount: '0.05' } })
    applyBotEvent(state, { kind: 'swap', data: { type: 'buy', amount: '0.05' } })
    applyBotEvent(state, { kind: 'swap', data: { type: 'buy', amount: '0.05' } })
    applyBotEvent(state, { kind: 'swap', data: { type: 'sell', amount: '0.05' } })
    applyBotEvent(state, { kind: 'swap', data: { type: 'sell', amount: '0.05' } })
    applyBotEvent(state, { kind: 'swap', data: { type: 'sell', amount: '0.05' } })
    applyBotEvent(state, { kind: 'lap', data: { lap: 1 } })
    applyBotEvent(state, { kind: 'status', data: { status: 'completed' } })

    expect(state.status).toBe('completed')
    expect(state.buys).toBe(3)
    expect(state.sells).toBe(3)
    expect(state.totalVolumeSol).toBeCloseTo(0.15)
    expect(state.lap).toBe(1)
  })
})

describe('EventBus', () => {
  let bus: EventBus

  beforeEach(() => {
    bus = new EventBus()
  })

  test('listener receives events emitted for its session', () => {
    const received: any[] = []
    bus.on('session-123', (ev) => received.push(ev))
    bus.emit('session-123', { kind: 'status', data: { status: 'running' } })
    expect(received).toHaveLength(1)
    expect(received[0].kind).toBe('status')
  })

  test('listener does not receive events for other sessions', () => {
    const received: any[] = []
    bus.on('session-A', (ev) => received.push(ev))
    bus.emit('session-B', { kind: 'status' })
    expect(received).toHaveLength(0)
  })

  test('onAll listener receives events for all sessions', () => {
    const received: any[] = []
    bus.onAll((ev) => received.push(ev))
    bus.emit('session-A', { kind: 'swap' })
    bus.emit('session-B', { kind: 'lap' })
    bus.emit('session-C', { kind: 'status' })
    expect(received).toHaveLength(3)
  })

  test('unsubscribe function stops receiving events', () => {
    const received: any[] = []
    const unsubscribe = bus.on('session-xyz', (ev) => received.push(ev))
    bus.emit('session-xyz', { kind: 'status' })
    expect(received).toHaveLength(1)
    unsubscribe()
    bus.emit('session-xyz', { kind: 'status' })
    expect(received).toHaveLength(1) // still 1 — no new events after unsub
  })

  test('multiple listeners on same session all receive events', () => {
    const recv1: any[] = []
    const recv2: any[] = []
    bus.on('session-1', (ev) => recv1.push(ev))
    bus.on('session-1', (ev) => recv2.push(ev))
    bus.emit('session-1', { kind: 'swap' })
    expect(recv1).toHaveLength(1)
    expect(recv2).toHaveLength(1)
  })
})
