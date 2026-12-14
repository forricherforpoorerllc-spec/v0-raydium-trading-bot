import { NextRequest } from 'next/server'
import { POST } from '../../app/api/sessions/[id]/start/route'
import { getSessionManager } from '../../lib/session-manager'

jest.mock('../../lib/session-manager', () => ({
  getSessionManager: jest.fn(),
  SessionLimitError: class SessionLimitError extends Error {},
}))
jest.mock('../../lib/auth', () => ({ requireAuth: () => null }))
jest.mock('../../lib/user', () => ({ getUserId: () => 'valid-owner' }))

const manager = getSessionManager as jest.Mock

describe('start route acknowledges only an accepted child startup', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    manager.mockReturnValue({
      checkOwnership: (id: string, userId: string) => id === 'owned-session' && userId === 'valid-owner',
      startSession: jest.fn(async () => true),
    })
  })

  const invoke = (id: string) => POST(
    new NextRequest('https://example.com/api/sessions/' + id + '/start', { method: 'POST' }),
    { params: Promise.resolve({ id }) },
  )

  test('returns 202 + starting, not 200 + running, before worker readiness', async () => {
    const response = await invoke('owned-session')
    expect(response.status).toBe(202)
    const result = await response.json()
    expect(result).toEqual({ ok: true, data: { status: 'starting', ready: false } })
  })

  test('does not disclose or start another owner\'s session', async () => {
    const response = await invoke('other-session')
    expect(response.status).toBe(404)
    expect(manager().startSession).not.toHaveBeenCalled()
  })

  test.each([
    {checkpoint:1.5},
    {checkpoint:-1},
    {checkpoint:'3'},
    {checkpoint:1e16},
    {checkpoint:1000001},
    null,
    ['unexpected'],
  ])('rejects malformed resume checkpoint %# before touching worker',async body=>{
    const request=new NextRequest('https://example.com/api/sessions/owned-session/start',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body),
    });
    const response=await POST(request,{
      params:Promise.resolve({id:'owned-session'}),
    });
    expect(response.status).toBe(400);
    expect(manager().startSession).not.toHaveBeenCalled();
  });

  test('does not acknowledge a rejected start as ready', async () => {
    manager.mockReturnValue({
      checkOwnership: () => true,
      startSession: jest.fn(async () => false),
    })
    const response = await invoke('owned-session')
    expect(response.status).toBe(400)
  })
})
