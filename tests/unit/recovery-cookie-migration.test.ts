import { NextRequest } from 'next/server'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { GET, POST } from '../../app/api/recover/route'
import { signUserCookie, getUserId } from '../../lib/user'

const uid = '0123456789abcdef0123456789abcdef'
const other = 'fedcba9876543210fedcba9876543210'

describe('identity recovery before money-moving API access', () => {
  let tempDir: string
  const oldSecret = process.env.SESSION_AUTH_SECRET
  const oldSessionDir = process.env.SESSION_DIR
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-recover-'))
    process.env.SESSION_DIR = tempDir
    process.env.SESSION_AUTH_SECRET = 'test-only-32-byte-secret-not-for-production!'
    fs.writeFileSync(path.join(tempDir, 'persisted_session.json'), JSON.stringify({ userId: uid }))
  })
  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true })
  })
  afterAll(() => {
    if (oldSecret === undefined) delete process.env.SESSION_AUTH_SECRET
    else process.env.SESSION_AUTH_SECRET = oldSecret
    if (oldSessionDir === undefined) delete process.env.SESSION_DIR
    else process.env.SESSION_DIR = oldSessionDir
  })

  const request = (recoveryUid: string, cookie?: string) => new NextRequest('https://example.com/api/recover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie: 'uid=' + cookie } : {}) },
    body: JSON.stringify({ uid: recoveryUid }),
  })

  it('upgrades a verified legacy recovery code to a signed browser session', async () => {
    const response = await POST(request(uid, uid))
    expect(response.status).toBe(200)
    const value = response.cookies.get('uid')?.value
    expect(value).toMatch(/^v1\./)
    expect(getUserId(new NextRequest('https://example.com/api/sessions', { headers: { cookie: 'uid=' + value } }))).toBe(uid)
    const identityResponse = await GET(new NextRequest('https://example.com/api/recover', { headers: { cookie: 'uid=' + value } }))
    expect(identityResponse.status).toBe(200)
    expect((await identityResponse.json()).uid).toBe(uid)
  })
  it('does not accept the raw legacy code on ordinary GET authentication', async () => {
    const response = await GET(new NextRequest('https://example.com/api/recover', { headers: { cookie: 'uid=' + uid } }))
    expect(response.status).toBe(401)
  })
  it('rejects a different persisted identity when another signed identity is active', async () => {
    const response = await POST(request(uid, signUserCookie(other)))
    expect(response.status).toBe(409)
  })
  it.each([null,[],17,true])('rejects malformed JSON recovery body %p',async payload=>{
    const req=new NextRequest('https://example.com/api/recover',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload),
    });
    const response=await POST(req);
    expect(response.status).toBe(400);
    expect((await response.json()).ok).toBe(false);
  });

  it('rejects unrecognized codes', async () => {
    const response = await POST(request(other))
    expect(response.status).toBe(404)
  })
})
