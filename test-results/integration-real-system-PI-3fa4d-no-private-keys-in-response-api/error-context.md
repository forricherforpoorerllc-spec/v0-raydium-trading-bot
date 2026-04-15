# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: integration/real-system.test.ts >> PIPELINE 1 — Session creation: keypair, file, ownership >> creates session with valid admin wallet + N trading wallets, no private keys in response
- Location: tests/integration/real-system.test.ts:242:7

# Error details

```
Error: expect(received).toContain(expected) // indexOf

Expected value: 500
Received array: [200, 201]
```

# Test source

```ts
  160 |   writeAnalyticsStore(store)
  161 | }
  162 | 
  163 | function clearAnalyticsStore() {
  164 |   writeAnalyticsStore({ events: [], lastUpdated: Date.now() })
  165 | }
  166 | 
  167 | // ── Simulated trading helpers ────────────────────────────────────────────────
  168 | interface SimWallet {
  169 |   number: number
  170 |   solBalance: number
  171 |   tokenBalance: number
  172 |   buys: number
  173 |   sells: number
  174 |   buyVolume: number
  175 | }
  176 | 
  177 | // Mirrors RaydiumSwap.swap() DRY_RUN intercept + real bot percentages
  178 | function simBuy(w: SimWallet, feePerSwap = 0.0002): { sol: number; tokens: number } {
  179 |   const available = w.solBalance - 0.002  // RENT_EXEMPT_SWAP_FEE
  180 |   if (available <= feePerSwap) return { sol: 0, tokens: 0 }
  181 |   const pct      = 0.05 + Math.random() * 0.10  // 5-15% per buy (mirrors swapConfig)
  182 |   const solSpent = available * pct
  183 |   const tokens   = solSpent / 0.000001 * 0.995  // token price + 0.5% impact
  184 |   w.solBalance   -= solSpent + feePerSwap
  185 |   w.tokenBalance += tokens
  186 |   w.buys++
  187 |   w.buyVolume += solSpent
  188 |   return { sol: solSpent, tokens }
  189 | }
  190 | 
  191 | function simSell(w: SimWallet, feePerSwap = 0.0002): { tokens: number; sol: number } {
  192 |   if (w.tokenBalance <= 0) return { tokens: 0, sol: 0 }
  193 |   const pct       = 0.50 + Math.random() * 0.50  // 50-100% of tokens
  194 |   const tokenSold = w.tokenBalance * pct
  195 |   const solBack   = tokenSold * 0.000001 * 0.995
  196 |   if (solBack <= feePerSwap) return { tokens: 0, sol: 0 }
  197 |   w.tokenBalance -= tokenSold
  198 |   w.solBalance   += solBack - feePerSwap
  199 |   w.sells++
  200 |   return { tokens: tokenSold, sol: solBack }
  201 | }
  202 | 
  203 | function simDistribute(adminSol: number, walletCount: number): {
  204 |   feeLamports: number; feeSol: number; perWalletSol: number; distributableSol: number
  205 | } {
  206 |   const adminLamports  = Math.floor(adminSol * LAMPORTS_PER_SOL)
  207 |   const feeLamports    = Math.floor(adminLamports * PLATFORM_FEE_BPS / 10_000)
  208 |   const bufferLamports = TX_FEE_BUFFER * (walletCount + 1)
  209 |   const distLamports   = adminLamports - feeLamports - bufferLamports
  210 |   return {
  211 |     feeLamports,
  212 |     feeSol: feeLamports / LAMPORTS_PER_SOL,
  213 |     perWalletSol: Math.max(0, distLamports) / LAMPORTS_PER_SOL / walletCount,
  214 |     distributableSol: Math.max(0, distLamports) / LAMPORTS_PER_SOL,
  215 |   }
  216 | }
  217 | 
  218 | function simCollect(admin: { sol: number }, wallets: SimWallet[]): { collectedSol: number; collectedTokens: number } {
  219 |   const keepSol = (50_000 + 900_000) / LAMPORTS_PER_SOL  // MAX_LAMPORTS_KEPT + RENT_EXEMPT_FEE_LAMPORTS
  220 |   let collectedSol = 0
  221 |   let collectedTokens = 0
  222 |   for (const w of wallets) {
  223 |     const sendable = w.solBalance - keepSol
  224 |     if (sendable > 0) {
  225 |       admin.sol += sendable
  226 |       collectedSol += sendable
  227 |       w.solBalance -= sendable
  228 |     }
  229 |     if (w.tokenBalance > 0) {
  230 |       admin.sol += w.tokenBalance * 0.000001 * 0.995  // tokens worth in SOL
  231 |       collectedTokens += w.tokenBalance
  232 |       w.tokenBalance = 0
  233 |     }
  234 |   }
  235 |   return { collectedSol, collectedTokens }
  236 | }
  237 | 
  238 | // ══════════════════════════════════════════════════════════════════════════════
  239 | // PIPELINE 1 — SESSION CREATION
  240 | // ══════════════════════════════════════════════════════════════════════════════
  241 | test.describe('PIPELINE 1 — Session creation: keypair, file, ownership', () => {
  242 |   test('creates session with valid admin wallet + N trading wallets, no private keys in response', async ({ request }) => {
  243 |     const t0 = Date.now()
  244 |     let assertions = 0
  245 |     try {
  246 |       const cookie = uniqueCookie()
  247 |       const res = await request.post(`${BASE_URL}/api/sessions`, {
  248 |         headers: withCookie(cookie),
  249 |         data: {
  250 |           tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  251 |           tokenName: 'RealSystemTest',
  252 |           tokenSymbol: 'RST',
  253 |           strategy: 'INCREASE_MAKERS_VOLUME',
  254 |           walletCount: 10,
  255 |           adminKeyMode: 'generate',
  256 |           solToDistribute: 1.0,
  257 |           poolInfo: { poolId: 'SIM_POOL', poolType: 'AMM', baseMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', quoteMint: 'So11111111111111111111111111111111111111112' },
  258 |         },
  259 |       })
> 260 |       expect([200, 201]).toContain(res.status()); assertions++
      |                          ^ Error: expect(received).toContain(expected) // indexOf
  261 |       const body = await res.json()
  262 |       expect(body.ok).toBe(true); assertions++
  263 | 
  264 |       const sessionId  = body.data?.sessionId || body.sessionId
  265 |       const adminWallet = body.data?.adminWallet || body.adminWallet
  266 |       const wallets    = body.data?.wallets || body.wallets
  267 | 
  268 |       expect(typeof sessionId).toBe('string'); assertions++
  269 |       expect(sessionId.length).toBeGreaterThan(5); assertions++
  270 |       expect(SOLANA_ADDR_RE.test(adminWallet)).toBe(true); assertions++
  271 |       expect(Array.isArray(wallets)).toBe(true); assertions++
  272 |       expect(wallets.length).toBe(10); assertions++
  273 | 
  274 |       // SECURITY: no private keys ever in creation response
  275 |       const raw = JSON.stringify(body)
  276 |       expect(raw).not.toMatch(/privateKey|private_key|secretKey/i); assertions++
  277 | 
  278 |       // Session must be readable back immediately by same user
  279 |       const detailRes = await request.get(`${BASE_URL}/api/sessions/${sessionId}`, {
  280 |         headers: withCookie(cookie),
  281 |       })
  282 |       expect(detailRes.status()).toBe(200); assertions++
  283 |       const detail = await detailRes.json()
  284 |       expect(detail.ok).toBe(true); assertions++
  285 |       expect(['idle', 'completed']).toContain(detail.data.status); assertions++
  286 |       // Detail response ALSO must not expose private keys
  287 |       expect(JSON.stringify(detail)).not.toMatch(/privateKey|private_key|secretKey/i); assertions++
  288 | 
  289 |       recordResult('P1_session_create', 'PASS', `sessionId=${sessionId} wallets=10`, Date.now() - t0, assertions)
  290 |     } catch (e: any) {
  291 |       recordResult('P1_session_create', 'FAIL', e.message, Date.now() - t0, assertions)
  292 |       flushResults()
  293 |       throw e
  294 |     }
  295 |   })
  296 | 
  297 |   test('wallet count capped at 50', async ({ request }) => {
  298 |     const t0 = Date.now()
  299 |     const cookie = uniqueCookie()
  300 |     const res = await request.post(`${BASE_URL}/api/sessions`, {
  301 |       headers: withCookie(cookie),
  302 |       data: {
  303 |         tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  304 |         tokenName: 'CapTest',
  305 |         tokenSymbol: 'CAP',
  306 |         strategy: 'INCREASE_MAKERS_VOLUME',
  307 |         walletCount: 999,
  308 |         adminKeyMode: 'generate',
  309 |         solToDistribute: 1.0,
  310 |         poolInfo: { poolId: 'SIM', poolType: 'AMM', baseMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', quoteMint: 'So11111111111111111111111111111111111111112' },
  311 |       },
  312 |     })
  313 |     expect([200, 201]).toContain(res.status())
  314 |     const body = await res.json()
  315 |     expect(body.ok).toBe(true)
  316 |     const wallets = body.data?.wallets || body.wallets
  317 |     expect(wallets.length).toBeLessThanOrEqual(50)
  318 |     recordResult('P1_wallet_cap', 'PASS', `returned ${wallets.length} wallets`, Date.now() - t0, 3)
  319 |   })
  320 | })
  321 | 
  322 | // ══════════════════════════════════════════════════════════════════════════════
  323 | // PIPELINE 2 — DISTRIBUTION: fee deduction, wallet seeding
  324 | // ══════════════════════════════════════════════════════════════════════════════
  325 | test.describe('PIPELINE 2 — Distribution: 1.5% fee first, then wallets', () => {
  326 |   test('distribution fee math inline — exact lamport arithmetic verified', () => {
  327 |     const t0 = Date.now()
  328 |     let assertions = 0
  329 |     // Test across multiple admin balances to prove fee scales correctly
  330 |     const cases = [
  331 |       { adminSol: 1.0,  wallets: 10 },
  332 |       { adminSol: 5.0,  wallets: 20 },
  333 |       { adminSol: 0.5,  wallets: 5  },
  334 |       { adminSol: 10.0, wallets: 50 },
  335 |     ]
  336 |     for (const c of cases) {
  337 |       const { feeLamports, feeSol, perWalletSol, distributableSol } = simDistribute(c.adminSol, c.wallets)
  338 | 
  339 |       // Fee is ALWAYS 1.5% of total admin balance
  340 |       expect(feeLamports).toBe(Math.floor(c.adminSol * LAMPORTS_PER_SOL * PLATFORM_FEE_BPS / 10_000)); assertions++
  341 |       expect(feeSol / c.adminSol).toBeCloseTo(PLATFORM_FEE_RATE, 6); assertions++
  342 | 
  343 |       // Distributable is strictly less than admin - buffer (fee was taken)
  344 |       const bufferSol = TX_FEE_BUFFER * (c.wallets + 1) / LAMPORTS_PER_SOL
  345 |       expect(distributableSol).toBeLessThan(c.adminSol - bufferSol); assertions++
  346 | 
  347 |       // Per-wallet amount is positive when admin balance is sufficient
  348 |       if (distributableSol > 0) {
  349 |         expect(perWalletSol).toBeGreaterThan(0); assertions++
  350 |       }
  351 | 
  352 |       // Fee + distributable + buffer == admin (conservation)
  353 |       const reconstructed = feeSol + distributableSol + bufferSol
  354 |       expect(reconstructed).toBeCloseTo(c.adminSol, 5); assertions++
  355 |     }
  356 |     recordResult('P2_fee_math', 'PASS', `4 balance cases verified`, Date.now() - t0, assertions)
  357 |   })
  358 | 
  359 |   test('distribute API returns 400 with no funded wallet (expected in test env)', async ({ request }) => {
  360 |     const t0 = Date.now()
```