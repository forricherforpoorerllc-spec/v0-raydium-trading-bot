# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/full-capability.test.ts >> PUMP.FUN — Launch Token >> FC-3: pumpfun launch + auto-trade → tradingSession created
- Location: tests/integration/full-capability.test.ts:192:7

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 500
```

# Test source

```ts
  128 |     })
  129 |     expect(res.status()).toBe(200)
  130 |     const body = await res.json()
  131 |     expect(body.ok).toBe(true)
  132 | 
  133 |     const d = body.data
  134 |     // Response shape
  135 |     expect(d.dryRun).toBe(true)
  136 |     expect(d.adminWallet).toBeTruthy()
  137 |     expect(d.mintAddress).toBeTruthy()
  138 |     expect(d.bundleStatus).toContain('DRY RUN')
  139 |     expect(d.snipeCount).toBe(2)
  140 | 
  141 |     // Generated private key MUST be returned when no admin key provided
  142 |     expect(d.generatedPrivateKey).toBeTruthy()
  143 |     expect(typeof d.generatedPrivateKey).toBe('string')
  144 |     // Validate it's a real base58-encoded 64-byte key
  145 |     const decoded = bs58.decode(d.generatedPrivateKey)
  146 |     expect(decoded.length).toBe(64)
  147 |     // Key must correspond to the admin wallet
  148 |     const kp = Keypair.fromSecretKey(decoded)
  149 |     expect(kp.publicKey.toBase58()).toBe(d.adminWallet)
  150 | 
  151 |     console.log(`  ✓ FC-1: pumpfun generate key → generatedPrivateKey returned, matches adminWallet`)
  152 |     R.tests.FC1 = { status: 'PASS', adminWallet: d.adminWallet }
  153 |     flush()
  154 |   })
  155 | 
  156 |   test('FC-2: pumpfun launch (import key) → no generatedPrivateKey leaked', async ({ request }) => {
  157 |     const cookie = uniqueCookie()
  158 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  159 |     const expectedWallet = Keypair.fromSecretKey(bs58.decode(adminKey)).publicKey.toBase58()
  160 | 
  161 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  162 |       headers: withCookie(cookie),
  163 |       data: {
  164 |         mode: 'pumpfun',
  165 |         name: 'FC2ImportKey',
  166 |         symbol: 'FC2',
  167 |         description: 'Full capability test — import key',
  168 |         adminPrivateKey: adminKey,
  169 |         devBuySol: 0.5,
  170 |         snipeCount: 1,
  171 |         jitoTipLamports: 100_000,
  172 |         dryRun: true,
  173 |       },
  174 |     })
  175 |     expect(res.status()).toBe(200)
  176 |     const body = await res.json()
  177 |     expect(body.ok).toBe(true)
  178 | 
  179 |     const d = body.data
  180 |     // Admin wallet must match imported key
  181 |     expect(d.adminWallet).toBe(expectedWallet)
  182 |     // generatedPrivateKey must NOT be present (user already has their key)
  183 |     expect(d.generatedPrivateKey).toBeUndefined()
  184 |     // Private key must never appear anywhere in response
  185 |     expect(JSON.stringify(body)).not.toContain(adminKey)
  186 | 
  187 |     console.log(`  ✓ FC-2: pumpfun import key → no generatedPrivateKey, no key leak`)
  188 |     R.tests.FC2 = { status: 'PASS' }
  189 |     flush()
  190 |   })
  191 | 
  192 |   test('FC-3: pumpfun launch + auto-trade → tradingSession created', async ({ request }) => {
  193 |     const cookie = uniqueCookie()
  194 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  195 | 
  196 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  197 |       headers: withCookie(cookie),
  198 |       data: {
  199 |         mode: 'pumpfun',
  200 |         name: 'FC3AutoTrade',
  201 |         symbol: 'FC3',
  202 |         description: 'Pumpfun with auto-trade',
  203 |         adminPrivateKey: adminKey,
  204 |         devBuySol: 0.5,
  205 |         snipeCount: 1,
  206 |         jitoTipLamports: 100_000,
  207 |         dryRun: true,
  208 |         startTrading: true,
  209 |         tradingStrategy: 'INCREASE_MAKERS_VOLUME',
  210 |         tradingWalletCount: 10,
  211 |         tradingSolToDistribute: 0.5,
  212 |       },
  213 |     })
  214 |     expect(res.status()).toBe(200)
  215 |     const body = await res.json()
  216 |     expect(body.ok).toBe(true)
  217 | 
  218 |     const d = body.data
  219 |     // Trading session must exist
  220 |     expect(d.tradingSession).toBeTruthy()
  221 |     expect(d.tradingSession.sessionId).toBeTruthy()
  222 |     expect(typeof d.tradingSession.sessionId).toBe('string')
  223 | 
  224 |     // Verify session exists via sessions API
  225 |     const sessionsRes = await request.get(`${BASE_URL}/api/sessions`, {
  226 |       headers: withCookie(cookie),
  227 |     })
> 228 |     expect(sessionsRes.status()).toBe(200)
      |                                  ^ Error: expect(received).toBe(expected) // Object.is equality
  229 |     const sessions = await sessionsRes.json()
  230 |     const list = Array.isArray(sessions.data) ? sessions.data : sessions.data?.sessions ?? []
  231 |     const found = list.find((s: any) => s.id === d.tradingSession.sessionId)
  232 |     expect(found).toBeTruthy()
  233 |     expect(found.tokenAddress).toBeTruthy()
  234 | 
  235 |     console.log(`  ✓ FC-3: pumpfun + auto-trade → session ${d.tradingSession.sessionId} created and found`)
  236 |     R.tests.FC3 = { status: 'PASS', sessionId: d.tradingSession.sessionId }
  237 |     flush()
  238 | 
  239 |     // Stop the subprocess so it doesn't write to the analytics file during later tests
  240 |     await request.post(`${BASE_URL}/api/sessions/${encodeURIComponent(d.tradingSession.sessionId)}/stop`, {
  241 |       headers: withCookie(cookie), failOnStatusCode: false,
  242 |     })
  243 |   })
  244 | })
  245 | 
  246 | // ══════════════════════════════════════════════════════════════════════════════
  247 | //  RAYDIUM — Create Token / Create Pool
  248 | // ══════════════════════════════════════════════════════════════════════════════
  249 | test.describe('RAYDIUM — Create Token / Create Pool', () => {
  250 | 
  251 |   test('FC-4: raydium mint-only (generate key) → generatedPrivateKey returned', async ({ request }) => {
  252 |     const cookie = uniqueCookie()
  253 | 
  254 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  255 |       headers: withCookie(cookie),
  256 |       data: {
  257 |         mode: 'raydium',
  258 |         createPool: false,
  259 |         name: 'FC4MintGen',
  260 |         symbol: 'FC4',
  261 |         description: 'Raydium mint-only generate key',
  262 |         totalSupply: 1_000_000_000,
  263 |         decimals: 9,
  264 |         revokeMint: true,
  265 |         revokeFreeze: true,
  266 |         dryRun: true,
  267 |       },
  268 |     })
  269 |     expect(res.status()).toBe(200)
  270 |     const body = await res.json()
  271 |     expect(body.ok).toBe(true)
  272 | 
  273 |     const d = body.data
  274 |     expect(d.dryRun).toBe(true)
  275 |     expect(d.mintAddress).toBeTruthy()
  276 |     expect(d.adminWallet).toBeTruthy()
  277 | 
  278 |     // Generated key must be returned
  279 |     expect(d.generatedPrivateKey).toBeTruthy()
  280 |     const kp = Keypair.fromSecretKey(bs58.decode(d.generatedPrivateKey))
  281 |     expect(kp.publicKey.toBase58()).toBe(d.adminWallet)
  282 | 
  283 |     console.log(`  ✓ FC-4: raydium mint-only generate → generatedPrivateKey matches wallet`)
  284 |     R.tests.FC4 = { status: 'PASS', mintAddress: d.mintAddress }
  285 |     flush()
  286 |   })
  287 | 
  288 |   test('FC-5: raydium mint-only (import key) → no generatedPrivateKey', async ({ request }) => {
  289 |     const cookie = uniqueCookie()
  290 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  291 | 
  292 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  293 |       headers: withCookie(cookie),
  294 |       data: {
  295 |         mode: 'raydium',
  296 |         createPool: false,
  297 |         name: 'FC5MintImp',
  298 |         symbol: 'FC5',
  299 |         description: 'Raydium mint-only import key',
  300 |         adminPrivateKey: adminKey,
  301 |         totalSupply: 1_000_000_000,
  302 |         decimals: 9,
  303 |         dryRun: true,
  304 |       },
  305 |     })
  306 |     expect(res.status()).toBe(200)
  307 |     const body = await res.json()
  308 |     expect(body.ok).toBe(true)
  309 | 
  310 |     expect(body.data.generatedPrivateKey).toBeUndefined()
  311 |     expect(JSON.stringify(body)).not.toContain(adminKey)
  312 | 
  313 |     console.log(`  ✓ FC-5: raydium mint-only import → no key leaked`)
  314 |     R.tests.FC5 = { status: 'PASS' }
  315 |     flush()
  316 |   })
  317 | 
  318 |   test('FC-6: raydium full launch (mint + pool) → poolId, bundleStatus', async ({ request }) => {
  319 |     const cookie = uniqueCookie()
  320 |     const adminKey = bs58.encode(Keypair.generate().secretKey)
  321 | 
  322 |     const res = await request.post(`${BASE_URL}/api/launch`, {
  323 |       headers: withCookie(cookie),
  324 |       data: {
  325 |         mode: 'raydium',
  326 |         createPool: true,
  327 |         name: 'FC6FullPool',
  328 |         symbol: 'FC6',
```