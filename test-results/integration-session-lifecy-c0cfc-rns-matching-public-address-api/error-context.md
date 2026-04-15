# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/session-lifecycle.test.ts >> Private-key Import Mode >> create with imported admin key returns matching public address
- Location: tests/integration/session-lifecycle.test.ts:333:7

# Error details

```
Error: expect(received).toContain(expected) // indexOf

Expected value: 500
Received array: [200, 201]
```

# Test source

```ts
  245 |     const sellAllRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sell-all`, {
  246 |       headers: withCookie(cookie),
  247 |       failOnStatusCode: false,
  248 |     })
  249 |     expect([200, 400]).toContain(sellAllRes.status())
  250 |   })
  251 | 
  252 |   test('sweep endpoint accessible', async ({ request }) => {
  253 |     const cookie = uniqueCookie()
  254 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  255 |       headers: withCookie(cookie),
  256 |       data: makeCreateBody(),
  257 |     })
  258 |     const sessionId = await parseCreateResponse(createRes)
  259 | 
  260 |     const sweepRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/sweep`, {
  261 |       headers: withCookie(cookie),
  262 |       failOnStatusCode: false,
  263 |     })
  264 |     // 200 (no-op, nothing to sweep) or 400/500 (RPC unavailable)
  265 |     expect([200, 400, 500, 503]).toContain(sweepRes.status())
  266 |   })
  267 | })
  268 | 
  269 | test.describe('Checkpoint Restart', () => {
  270 |   test('start with checkpoint resumes from specified lap', async ({ request }) => {
  271 |     const cookie = uniqueCookie()
  272 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  273 |       headers: withCookie(cookie),
  274 |       data: makeCreateBody(),
  275 |     })
  276 |     const sessionId = await parseCreateResponse(createRes)
  277 | 
  278 |     const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
  279 |       headers: withCookie(cookie),
  280 |       data: { checkpoint: 5 },
  281 |     })
  282 |     expect(startRes.status()).toBe(200)
  283 |     expect((await startRes.json()).ok).toBe(true)
  284 | 
  285 |     const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  286 |       headers: withCookie(cookie),
  287 |     })
  288 |     const { data } = await detailRes.json()
  289 |     // Lap should be 5 or more (subprocess may have incremented it)
  290 |     expect(data.lap).toBeGreaterThanOrEqual(5)
  291 |   })
  292 | })
  293 | 
  294 | test.describe('Ownership Isolation', () => {
  295 |   test('start returns 404 for session owned by other user', async ({ request }) => {
  296 |     const ownerCookie = uniqueCookie()
  297 |     const attackerCookie = uniqueCookie()
  298 | 
  299 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  300 |       headers: withCookie(ownerCookie),
  301 |       data: makeCreateBody(),
  302 |     })
  303 |     const sessionId = await parseCreateResponse(createRes)
  304 | 
  305 |     const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
  306 |       headers: withCookie(attackerCookie),
  307 |       failOnStatusCode: false,
  308 |     })
  309 |     expect(startRes.status()).toBe(404)
  310 |   })
  311 | 
  312 |   test('pause/resume/stop of other user session returns 404', async ({ request }) => {
  313 |     const ownerCookie = uniqueCookie()
  314 |     const attackerCookie = uniqueCookie()
  315 | 
  316 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  317 |       headers: withCookie(ownerCookie),
  318 |       data: makeCreateBody(),
  319 |     })
  320 |     const sessionId = await parseCreateResponse(createRes)
  321 | 
  322 |     for (const endpoint of ['pause', 'resume', 'stop', 'sell-all']) {
  323 |       const res = await request.post(`${BASE_URL}/api/sessions/${sessionId}/${endpoint}`, {
  324 |         headers: withCookie(attackerCookie),
  325 |         failOnStatusCode: false,
  326 |       })
  327 |       expect(res.status()).toBe(404)
  328 |     }
  329 |   })
  330 | })
  331 | 
  332 | test.describe('Private-key Import Mode', () => {
  333 |   test('create with imported admin key returns matching public address', async ({ request }) => {
  334 |     const cookie = uniqueCookie()
  335 |     const adminKeypair = Keypair.generate()
  336 |     const adminPrivateKey = bs58.encode(adminKeypair.secretKey)
  337 | 
  338 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  339 |       headers: withCookie(cookie),
  340 |       data: makeCreateBody({
  341 |         adminKeyMode: 'import',
  342 |         adminPrivateKey,
  343 |       }),
  344 |     })
> 345 |     expect([200, 201]).toContain(createRes.status())
      |                        ^ Error: expect(received).toContain(expected) // indexOf
  346 |     const body = await createRes.json()
  347 |     const adminWallet = body.adminWallet || body.data?.adminWallet
  348 |     expect(adminWallet).toBe(adminKeypair.publicKey.toBase58())
  349 |   })
  350 | 
  351 |   test('create with invalid base58 key returns 400', async ({ request }) => {
  352 |     const cookie = uniqueCookie()
  353 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  354 |       headers: withCookie(cookie),
  355 |       data: makeCreateBody({
  356 |         adminKeyMode: 'import',
  357 |         adminPrivateKey: 'not-a-valid-key!!',
  358 |       }),
  359 |       failOnStatusCode: false,
  360 |     })
  361 |     expect(createRes.status()).toBe(400)
  362 |     const body = await createRes.json()
  363 |     expect(body.ok).toBe(false)
  364 |     expect(body.error).toMatch(/adminPrivateKey|Invalid/i)
  365 |   })
  366 | 
  367 |   test('create with import mode but missing key returns 400', async ({ request }) => {
  368 |     const cookie = uniqueCookie()
  369 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  370 |       headers: withCookie(cookie),
  371 |       data: makeCreateBody({
  372 |         adminKeyMode: 'import',
  373 |         // no adminPrivateKey
  374 |       }),
  375 |       failOnStatusCode: false,
  376 |     })
  377 |     expect(createRes.status()).toBe(400)
  378 |   })
  379 | })
  380 | 
  381 | test.describe('Full Pipeline Smoke Test', () => {
  382 |   test('create → start → stop pipeline completes without error', async ({ request }) => {
  383 |     const cookie = uniqueCookie()
  384 | 
  385 |     // 1. Create
  386 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  387 |       headers: withCookie(cookie),
  388 |       data: makeCreateBody(),
  389 |     })
  390 |     const sessionId = await parseCreateResponse(createRes)
  391 |     expect(sessionId).toBeTruthy()
  392 | 
  393 |     // 2. Verify idle
  394 |     const idleRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  395 |       headers: withCookie(cookie),
  396 |     })
  397 |     const idleData = await idleRes.json()
  398 |     expect(['idle', 'completed']).toContain(idleData.data.status)
  399 | 
  400 |     // 3. Start
  401 |     const startRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/start`, {
  402 |       headers: withCookie(cookie),
  403 |     })
  404 |     expect(startRes.status()).toBe(200)
  405 |     expect((await startRes.json()).ok).toBe(true)
  406 | 
  407 |     // 4. Verify running (or completed if subprocess exited quickly)
  408 |     const runRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  409 |       headers: withCookie(cookie),
  410 |     })
  411 |     const runData = await runRes.json()
  412 |     expect(['running', 'completed', 'idle']).toContain(runData.data.status)
  413 | 
  414 |     // 5. Stop
  415 |     const stopRes = await request.post(`${BASE_URL}/api/sessions/${sessionId}/stop`, {
  416 |       headers: withCookie(cookie),
  417 |       failOnStatusCode: false,
  418 |     })
  419 |     expect([200, 400]).toContain(stopRes.status())
  420 | 
  421 |     // 6. Session still accessible
  422 |     const finalRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  423 |       headers: withCookie(cookie),
  424 |     })
  425 |     expect(finalRes.status()).toBe(200)
  426 |     const finalData = await finalRes.json()
  427 |     expect(typeof finalData.data.status).toBe('string')
  428 |     expect(typeof finalData.data.id).toBe('string')
  429 |   })
  430 | 
  431 |   test('session appears in list after creation', async ({ request }) => {
  432 |     const cookie = uniqueCookie()
  433 |     const createRes = await request.post(`${BASE_URL}/api/sessions`, {
  434 |       headers: withCookie(cookie),
  435 |       data: makeCreateBody({ tokenName: 'ListableToken' }),
  436 |     })
  437 |     const sessionId = await parseCreateResponse(createRes)
  438 | 
  439 |     const listRes = await request.get(`${BASE_URL}/api/sessions`, {
  440 |       headers: withCookie(cookie),
  441 |     })
  442 |     expect(listRes.status()).toBe(200)
  443 |     const { data: sessions } = await listRes.json()
  444 |     const found = sessions.find((s: any) => s.id === sessionId)
  445 |     expect(found).toBeTruthy()
```