import { NextRequest } from 'next/server'
import { middleware } from '../../middleware'
import { getUserId } from '../../lib/user'

const uid = '0123456789abcdef0123456789abcdef'

describe('Edge middleware and Node route owner identity agree', () => {
  const previous = process.env.SESSION_AUTH_SECRET
  beforeEach(() => { process.env.SESSION_AUTH_SECRET = 'test-only-32-byte-secret-not-for-production!' })
  afterAll(() => {
    if (previous === undefined) delete process.env.SESSION_AUTH_SECRET
    else process.env.SESSION_AUTH_SECRET = previous
  })

  test('a newly issued Edge HMAC is accepted by the Node API guard', async () => {
    const response = await middleware(new NextRequest('https://example.com/dashboard'))
    const cookie = response.cookies.get('uid')?.value
    expect(cookie).toMatch(/^v1\./)
    const request = new NextRequest('https://example.com/api/sessions', { headers: { cookie: 'uid=' + cookie } })
    expect(getUserId(request)).toMatch(/^[a-f0-9]{32}$/)
  })

  test('an arbitrary old-style uid is not silently promoted into a valid account', async () => {
    const response = await middleware(new NextRequest('https://example.com/api/sessions', {
      headers: { cookie: 'uid=' + uid },
    }))
    const newlyIssued = response.cookies.get('uid')?.value
    // An old unsigned user ID never authorizes its original sessions.
    // The browser may receive a fresh signed visitor identity instead.
    expect(newlyIssued).toMatch(/^v1[.]/)
    const request = new NextRequest('https://example.com/api/sessions', {
      headers: {cookie: 'uid=' + newlyIssued},
    })
    const newId = getUserId(request)
    expect(newId).toMatch(/^[a-f0-9]{32}$/)
    expect(newId).not.toBe(uid)
    expect(getUserId(new NextRequest('https://example.com/api/sessions', {
      headers: { cookie: 'uid=' + uid },
    }))).toBeNull()
  })

  test('a cross-site request cannot mutate a session', async () => {
    const response = await middleware(new NextRequest('https://example.com/api/sessions', {
      method: 'POST',
      headers: { origin: 'https://attacker.example', 'Content-Type': 'application/json' },
      body: '{}',
    }))
    expect(response.status).toBe(403)
  })

  test.each([
    '/api/launch',
    '/api/launch/upload',
    '/api/freeze/action',
    '/api/token2022/withdraw-fees',
    '/api/token/close-account',
    '/api/admin/sweep',
    '/api/spot/order',
  ])('rejects cross-site mutations to %s',async endpoint=>{
    const response=await middleware(new NextRequest('https://example.com'+endpoint,{
      method:'POST',
      headers:{origin:'https://evil.example', 'content-type':'application/json'},
      body:'{}',
    }));
    expect(response.status).toBe(403);
  });
  test('keeps same-origin and token-authenticated server jobs reachable',async()=>{
    const browser=await middleware(new NextRequest('https://example.com/api/launch',{
      method:'POST',headers:{origin:'https://example.com',
        'content-type':'application/json'},body:'{}',
    }));
    expect(browser.status).not.toBe(403);
    const cron=await middleware(new NextRequest('https://example.com/api/internal/auto-sweep',{
      method:'POST',headers:{'content-type':'application/json'},body:'{}',
    }));
    expect(cron.status).not.toBe(403);
  });

  test('live browser POST/PUT with a matching Host is not rejected when Next reports an internal origin',async()=>{
    for(const method of ['POST','PUT']){
      const response=await middleware(new NextRequest('http://localhost:3000/api/settings',{
        method,headers:{
          host:'127.0.0.1:3100',
          origin:'http://127.0.0.1:3100',
          'sec-fetch-site':'same-origin',
          'content-type':'application/json',
        },
        body:'{}',
      }))
      expect(response.status).not.toBe(403)
    }
  })
  test('a different Origin cannot mutate even with matching Sec-Fetch-Site',async()=>{
    const response=await middleware(new NextRequest('http://localhost:3000/api/sessions',{
      method:'POST',headers:{
        host:'127.0.0.1:3100',
        origin:'http://attacker.local:3100',
        'sec-fetch-site':'same-origin',
      },body:'{}',
    }))
    expect(response.status).toBe(403)
  })

  test('without a stable auth secret, no unverified cookie is issued', async () => {
    delete process.env.SESSION_AUTH_SECRET
    const response = await middleware(new NextRequest('https://example.com/dashboard'))
    expect(response.cookies.get('uid')).toBeUndefined()
  })
})
