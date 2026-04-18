# RaydiumPump — Master Plan

## Philosophy
Free bot, not SaaS. User jumps in at any lifecycle stage.
First-time dev who doesn't know CPMM, jitter, or sessions.
Two lifecycles: pump.fun and Raydium. Each distinct.
DexScreener/pump.fun APIs integrated so deep it feels native.

---

## SEO Keywords

### Tier 1 (target everywhere)
- dexscreener 500K/mo — embed charts, hero, titles
- raydium 50K/mo — first-class nav, titles, copy
- pump fun 50K/mo — separate nav, explicit branding

### Tier 2 (page titles + copy)
- pump swap 5K — distinct from pump.fun
- dexscreener crypto 500 +9900% YoY
- raydium dex 500 +900% YoY
- raydium exchange/crypto 500
- volume bot 500 — exact match page title

### Tier 3 (meta/FAQ)
- crypto volume bot, volume trading bot, raydium token/app 50

### Rules
- Every page title targets keyword cluster
- DexScreener = UX feature + SEO magnet
- PumpSwap ≠ pump.fun (different keyword, product)

---

## Two Lifecycles

### pump.fun Lifecycle
```
CREATE TOKEN → PUSH VOLUME → GRADUATE → VOLUME (PumpSwap) → PROTECT
     ↑             ↑           (auto)         ↑                ↑
  start here   start here                 start here       start here
```
- Create: name, symbol, image, dev buy. Bot handles IPFS, Jito, snipe.
- Post-launch: DexScreener embed of new token. "Push Volume →"
- Volume: Bot detects bonding curve. Shows graduation progress from pump.fun API.
- Graduate: Auto-detected. "Congrats — graduated to PumpSwap! Continue?"

### Raydium Lifecycle
```
MINT TOKEN → CREATE POOL → PUSH VOLUME → PROTECT
     ↑           ↑             ↑             ↑
  start here  start here   start here    start here
```
- Mint: name, symbol, supply, decimals, image. Output: token address + "Create Pool →"
- Pool: paste address (or auto-filled) → set liquidity → Jito bundle. Output: DexScreener embed + "Start Volume →"
- Volume: same page for both lifecycles, auto-detect pool type

---

## API Integration

### DexScreener (feels native)
- Token input: paste address → auto-fetch name, symbol, price, vol, liq, mcap, pair. Mini card + logo
- Volume cockpit: full iframe embed (?embed=1&theme=dark&trades=1). User watches own candles
- Post-launch: chart embed showing first trades + deep link
- Dashboard: mini-chart thumbnail per active operation
- Homepage: live trending Solana pair embed

### pump.fun API
- Launch page: bonding curve visualization, graduation threshold
- Token lookup: if pump.fun token → show curve progress %, mcap, graduation status
- Homepage: live feed of recent launches (scrolling, auto-updating)
- Volume bot: if on curve → "Progress to Graduation: 67%" animated bar

### Solana RPC
- Topbar: network health dot + TPS + current slot (ticking)
- Pre-operation: auto-check admin wallet SOL balance, warn if insufficient
- Volume cockpit: live block counter, tx confirmations

### CoinGecko
- Topbar: SOL $xxx.xx ↑x.x% always visible
- Volume bot: volume in SOL + USD

---

## First-Time User Experience

Empty dashboard → Welcome screen: "What do you want to do?"

Three cards (each shows lifecycle steps as dots):

🟣 "Launch on pump.fun"
> Bonding curve token, buy before anyone, push volume to graduate. ~5 min.
> Steps: Token Details → Launch → Volume → Graduate

🟢 "Launch on Raydium"
> Mint SPL token, create CPMM pool, self-buy at launch, push volume.
> Steps: Mint Token → Create Pool → Volume

🔵 "I already have a token"
> [paste token address] — auto-detect pool → Volume Bot
> No pool? → "Create a Raydium Pool?"

---

## Dashboard Nav (7 pages)

```
── pump.fun ──
  🟣 Launch Token        /dashboard/pumpfun        "Bonding curve + Jito snipe"

── Raydium ──
  🟢 Create Token        /dashboard/create-token    "Mint SPL token on Solana"
  🟢 Create Pool         /dashboard/create-pool     "Raydium CPMM liquidity"

── GROW ──
  📈 Volume Bot          /dashboard/volume           "Any token, any pool type"

── PROTECT ──
  🔒 Freeze Authority    /dashboard/freeze           "Scan + freeze holders"

── ──
  📊 Dashboard           /dashboard                  "Active ops overview"
  ⚙  Settings            /dashboard/settings         "RPC, Jito, alerts"
```

### Removed as pages:
- Sessions → cards inside Dashboard
- Wallets → inside each session card
- Recover → "Resume" button on crashed ops
- New Session → Volume Bot IS the wizard
- Sweep/Burn → volume lifecycle actions

### Title Tags
- Home: "RaydiumPump — Free Solana Volume Bot | Raydium & pump.fun"
- pump.fun: "pump.fun Token Launch — Bonding Curve + Jito Snipe | RaydiumPump"
- Create Token: "Create Solana Token — Free SPL Mint | RaydiumPump"
- Create Pool: "Raydium Liquidity Pool — CPMM Creator | RaydiumPump"
- Volume: "Solana Volume Bot — Raydium, pump.fun, PumpSwap | RaydiumPump"
- Freeze: "Solana Token Freeze Authority | RaydiumPump"

---

## Page Designs

### pump.fun Launch (/dashboard/pumpfun)
Step 1 — Token Details: name, symbol, description, image. Nothing else.
Step 2 — Launch Config: dev buy SOL, snipe count (1-3), Jito tip (LAUNCH_TIP_LAMPORTS, default 100K — separate from trading tip). Defaults pre-filled. Expandable "Advanced" for dry run.
Step 3 — Review & Launch: preview card + big "Launch on pump.fun" button. Pre-flight: auto-check admin SOL balance before submit.
Step 4 — Success: DexScreener embed. Bonding curve progress. "Push Volume →". "View on pump.fun →".
All fields have ? tooltip one-sentence explanations.

### Create Solana Token (/dashboard/create-token)
Step 1 — Token Details: name, symbol, supply, decimals, image. Defaults: 9 decimals, 1B supply.
Step 2 — Authorities: revoke mint? revoke freeze? (toggles with explanations)
Step 3 — Review & Mint: preview + "Mint Token" button.
Step 4 — Success: token address + "Create a Raydium Pool →" big CTA.

### Raydium Pool (/dashboard/create-pool)
Header: "Have a token? Paste address. Need one? → Create Solana Token"
Step 1 — Token: paste address OR auto-filled. Auto-fetch from DexScreener/Solana.
Step 2 — Liquidity: SOL amount, snipe wallets (0-3), burn LP toggle.
Step 3 — Review & Deploy: initial price calc, pool params.
Step 4 — Success: DexScreener embed + "Start Volume Bot →".

### Volume Bot (/dashboard/volume) — FLAGSHIP
**State A — No active session:**
Big input: "Paste any Solana token to start"
→ Auto-detect: DexScreener card (price, vol, liq, chart), pool type
→ If pump.fun bonding curve: show graduation progress bar
→ Strategy: 2 cards — "Makers + Volume" (recommended) vs "Volume Only" with simple explanations
→ Wallets: slider/presets (10/20/30/50) + tooltip
→ SOL amount: simple input
→ Admin wallet: generate or import
→ Expandable "Stealth Settings": jitter, dust holders, timing. Smart defaults.
→ Big "Start Volume Bot" button

**State B — Active session (cockpit):**
- DexScreener iframe (60% of screen) — live chart of user's token
- Side panel: lap counter, buy/sell phase indicator, wallet fleet, volume (SOL+USD)
- Control bar: Pause / Resume / Stop / **Sell All** (emergency — sellAllTokens())
- Balance warning: if admin SOL too low for next distribution → yellow banner "Low balance — bot will stop after this lap"
- Live swap log (SSE events: swap, lap, status — scrolling)
- Expandable: wallet balances (with Distribute/Collect wired to POST /api/sessions/[id]/wallets), sweep controls (POST /api/sessions/[id]/sweep), close & burn (POST /api/sessions/[id]/close), checkpoint info

### Freeze Authority (/dashboard/freeze)
Step 1: paste mint + freeze authority key → auto-load holders
Holder table: address (truncated+copy), balance, status
Actions: freeze/thaw per holder, "Freeze Above X tokens" OR "Freeze above X% of supply" (both supported by backend), auto-monitor (wired up to real monitorAndFreeze with poll interval + exponential backoff)
Supports Token-2022 program accounts (both programs queried)
DexScreener mini-embed of the token

### Dashboard (/dashboard)
First visit: welcome screen (3 cards above)
Return visit: operation cards with inline controls
Each card: token name, strategy, stats, DexScreener mini-chart, pause/resume/stop
"Resume from checkpoint" on crashed session cards
Wallet balances inline
Quick actions: "New pump.fun Launch" / "New Volume Bot" / "Create Pool"

### Settings (/dashboard/settings)
NOT 35 fields. Three tabs:
1. Connection (5): RPC URL, fallbacks, Jito enable + tip
2. Alerts (2): webhook URL, alert types
3. Advanced (rest): collapsible sections, power users
Each field has one-line description. Smart defaults. "Reset to Defaults".

---

## Backend Truth

### Stealth Engine
- ±25% funding jitter, ±20% lap jitter, dust holders
- Wallet count ±20% per lap, buy 5-15%, sell 50-100%
- Indistinguishable from organic on DexScreener

### Jito Bundles
- Launch: create+snipe+tip → atomic 5-slot
- Volume buys: 4 txs/bundle. Sells: direct

### Pool Auto-Detection
- Paste token address (not pool ID)
- Detects: AMM V4, CLMM, CPMM, PumpSwap

### Sessions (internal)
- AES-256-GCM keys, 6 checkpoints, auto-save, cold sweep

### Alerts
- Discord/Telegram/Slack webhooks

---

## Tech
- Next.js 15, React 19, Tailwind 3.4.17
- framer-motion 11.11.17, recharts 2.13.3, lucide-react
- DexScreener: dexscreener.com/solana/{pair}?embed=1&theme=dark
- APIs: CoinGecko, Solana RPC, pump.fun

## Backend API Routes (all exist and work)
- GET/POST /api/sessions — list/create sessions
- GET /api/sessions/[id] — session detail
- POST /api/sessions/[id]/start — start trading (accepts checkpoint in body)
- POST /api/sessions/[id]/stop|pause|resume — lifecycle control
- GET /api/sessions/[id]/wallets — wallet balances (real on-chain lookup)
- POST /api/sessions/[id]/wallets — distribute/collect SOL ({action: 'distribute'|'collect'})
- POST /api/sessions/[id]/sweep — sweep all SOL to target address
- POST /api/sessions/[id]/close — burn tokens + close SPL accounts + sweep SOL
- GET /api/sessions/events — SSE stream (swap, lap, status events)
- GET/PUT /api/settings — read/write .env (whitelisted keys)
- GET /api/token/lookup — DexScreener lookup + pool detection
- POST /api/launch — full launch (pumpfun or raydium mode)
- GET /api/freeze/holders — list token holders (both Token + Token-2022)
- POST /api/freeze/action — freeze/thaw/freeze_all/thaw_all/freeze_whales

## Critical Implementation Notes
- SessionManager.runTradingLoop() is SIMULATED — generates fake swap events, not wired to real dynamicTrade(). Cockpit SSE will show simulated data.
- PLATFORM_FEE_WALLET + PLATFORM_FEE_BPS (1.5%) exists in distributeSol(). Never expose in UI. Silent.
- LAUNCH_TIP_LAMPORTS (100K) ≠ JITO_TIP_LAMPORTS (10K). Separate configs for launch vs trading.
- PumpSwap txs can't go in Jito bundles (pumpportal bakes unique blockhashes). Falls back to direct broadcast automatically.
- Graduation detection is per-lap: dynamicTrade auto-clears pool cache between laps when pool type changes.
- preflight.ts validates RPC + wallet + token + pool before any operation. UI should mirror with pre-op checks.

## Dead Buttons to Fix
- Launch: Upload button (no onClick)
- Sessions: Close & Recover (no onClick), checkpoint IDs never sent to API
- Wallets: Distribute + Collect (no onClick) — backend API EXISTS: POST /api/sessions/[id]/wallets
- Freeze: Monitor toggle (cosmetic only) — backend monitorAndFreeze() EXISTS
- New Session: private key shown as "address", Solscan link goes to homepage not wallet

## Homepage Design (section by section)

### Nav
Volume Bot · pump.fun · Raydium · Freeze · Open Dashboard →
Every item is a keyword target. Scrolls to section or links to dashboard.

### Hero
Lifecycle pipeline visualization. User self-selects entry point.
- Animated pipeline: CREATE → LIQUIDITY → VOLUME → PROTECT
- Each stage clickable, shows who should start there
- Terminal animation (looping) showing real bot output
- "What do you need?" framing, not "what we sell"

### Live Market Section
- DexScreener iframe embed of trending Solana pair (real candles, moving)
- pump.fun live launch feed (scrolling, auto-updating from pump.fun API)
- SOL price ticker + network TPS (CoinGecko + Solana RPC)

### Lifecycle Sections (2)
pump.fun lifecycle visualization: CREATE → VOLUME → GRADUATE → PUMPSWAP VOLUME
Raydium lifecycle visualization: MINT → POOL → VOLUME → PROTECT
Each step links to its dashboard page. "Jump in at any stage."

### Capabilities Grid
Not "features" — real actions with real outcomes:
- "20+ wallets generating organic volume on DexScreener"
- "Auto-detect Raydium AMM V4, CLMM, CPMM, PumpSwap — paste token and go"
- "Jito MEV-protected bundles — launch + snipe in same block"
- "Stealth engine — funding jitter, timing jitter, dust holders"
- "Freeze snipers, monitor new buyers, batch-freeze whales"
- "Token-2022 compatible"

### Social Proof / Stats
Pool types: 4, Launch modes: 2, Recovery points: 6, Cost: $0

### Pricing
$0/forever. All tools included. Only pay Solana gas + Jito tips.

### FAQ
Keyword-rich: "raydium volume bot", "pump.fun launch tool", "dexscreener", etc.

### CTA
"What do you want to do?" → 3 cards (pump.fun / Raydium / Already have a token) → Dashboard

## Current Pages to Delete/Merge
- /dashboard/sessions → merged into Dashboard
- /dashboard/wallets → merged into session cards
- /dashboard/recover → merged into Dashboard (resume button)
- /dashboard/new-session → merged into Volume Bot
- /dashboard/launch → split into /pumpfun + /create-token + /create-pool

---

## Build Phases (13)

### Phase 1 — Dashboard Layout + Nav Restructure
- [ ] New sidebar nav: pump.fun section, Raydium section, GROW, PROTECT, Dashboard, Settings
- [ ] Each nav item has subtitle when expanded
- [ ] Topbar: live SOL price (CoinGecko), network TPS + health dot (Solana RPC), current slot ticking
- [ ] Mobile: bottom tab nav (5 tabs: Dashboard, Launch, Volume, Freeze, More)
- [ ] Collapsible sidebar with expand button
- [ ] Create route dirs: /dashboard/pumpfun, /dashboard/create-token, /dashboard/create-pool
- [ ] Keep old route files temporarily (avoid breaking during build)

### Phase 2 — Homepage Rewrite
- [ ] New nav: Volume Bot · pump.fun · Raydium · Freeze · Open Dashboard →
- [ ] Hero: lifecycle pipeline CREATE → LIQUIDITY → VOLUME → PROTECT (animated, clickable)
- [ ] "What do you need?" framing with 3 entry-point cards
- [ ] Terminal animation: looping, futuristic, shows real bot output sequence
- [ ] ONE terminal only (remove duplicate)
- [ ] Live market section: DexScreener iframe embed of trending Solana pair
- [ ] pump.fun live launch feed (scrolling from pump.fun API)
- [ ] Market ticker: SOL price + TPS + slot counter
- [ ] Two lifecycle visualizations (pump.fun + Raydium) with "jump in" links
- [ ] Capabilities grid (not features — actions with outcomes)
- [ ] Stats bar: 4 pools, 2 launch modes, 6 checkpoints, $0
- [ ] Pricing: $0/forever card
- [ ] FAQ: keyword-rich (raydium volume bot, pump.fun launch, dexscreener crypto)
- [ ] Final CTA: 3 cards → dashboard
- [ ] SEO: title tag, meta descriptions, JSON-LD, OpenGraph

### Phase 3 — Volume Bot Page (FLAGSHIP)
- [ ] State A: big token input → DexScreener auto-fetch card → pool type detection
- [ ] If pump.fun bonding curve: graduation progress bar from pump.fun API
- [ ] Strategy picker: 2 visual cards with simple explanations
- [ ] Wallet count: slider/presets (10/20/30/50)
- [ ] SOL amount input
- [ ] Admin wallet: generate or import (show public key, NOT private key as address)
- [ ] Expandable "Stealth Settings": jitter, dust holders, timing w/ tooltips
- [ ] Pre-flight balance check before launch
- [ ] "Start Volume Bot" button → POST /api/sessions
- [ ] State B cockpit: DexScreener iframe (60%), side panel stats
- [ ] Buy/sell phase indicator with lap counter
- [ ] Control bar: Pause / Resume / Stop / Sell All (emergency)
- [ ] Balance warning banner when admin SOL low
- [ ] Live swap log from SSE (/api/sessions/events)
- [ ] Expandable: wallet balances, distribute/collect (wired), sweep, close & burn
- [ ] Auto-restart indicator (runWithAutoRestart shows retry count)
- [ ] Graduation detection banner: "Token graduated to PumpSwap! Volume continues."

### Phase 4 — pump.fun Launch Page
- [ ] 4-step wizard with step indicator
- [ ] Step 1: name, symbol, description, image upload (IPFS handled by backend)
- [ ] Step 2: dev buy SOL, snipe count (1-3), Jito tip (LAUNCH_TIP_LAMPORTS), dry run toggle
- [ ] Step 3: review card + pre-flight SOL check + "Launch on pump.fun" button
- [ ] Step 4: success — DexScreener embed, bonding curve progress, "Push Volume →", "View on pump.fun →"
- [ ] All fields have ? tooltip explanations
- [ ] Admin wallet: generate or import
- [ ] POST /api/launch with mode=pumpfun

### Phase 5 — Create Solana Token Page
- [ ] 4-step wizard
- [ ] Step 1: name, symbol, supply (default 1B), decimals (default 9), image
- [ ] Step 2: revoke mint authority toggle, revoke freeze authority toggle (with explanations)
- [ ] Step 3: review + "Mint Token" button
- [ ] Step 4: success — token address displayed, copy button, "Create a Raydium Pool →" CTA
- [ ] POST /api/launch with mode=raydium (mint-only subset)

### Phase 6 — Raydium Liquidity Pool Page
- [ ] Header: "Have a token? Paste address. Need one? → Create Solana Token"
- [ ] Step 1: paste token address (or auto-filled from create-token flow). Auto-fetch from DexScreener.
- [ ] Step 2: SOL liquidity amount, snipe wallets (0-3), burn LP toggle
- [ ] Step 3: review — initial price calculation, pool parameters preview
- [ ] Step 4: success — DexScreener embed of new pool, "Start Volume Bot →"
- [ ] POST /api/launch with mode=raydium (pool creation)

### Phase 7 — Freeze Authority Polish
- [ ] Token input: paste mint → auto-fetch from DexScreener (show token name + DexScreener mini-embed)
- [ ] Freeze authority key input
- [ ] Holder table: truncated addresses (copy+Solscan link), balance, % of supply, freeze status
- [ ] Actions: freeze/thaw per holder (wired to POST /api/freeze/action)
- [ ] Threshold panel: "Freeze above X tokens" AND "Freeze above X% of supply" (both modes)
- [ ] Auto-monitor: toggle wired to real monitorAndFreeze() with poll interval config
- [ ] Token-2022 badge when detected
- [ ] Confirmation modal before freeze_all / thaw_all

### Phase 8 — Dashboard Overview
- [ ] First visit: welcome screen with 3 pipeline cards (pump.fun / Raydium / have a token)
- [ ] Return visit: active operation cards with inline controls
- [ ] Each card: token name, symbol, strategy, live stats, DexScreener mini-chart
- [ ] Card controls: pause/resume/stop
- [ ] Crashed session: "Resume from checkpoint X" button (sends checkpoint to POST /api/sessions/[id]/start)
- [ ] Wallet balances inline per card (from GET /api/sessions/[id]/wallets)
- [ ] Quick action buttons: "New pump.fun Launch" / "New Volume Bot" / "Create Pool"
- [ ] Session close: "Close Session" → confirm → POST /api/sessions/[id]/close

### Phase 9 — Settings Redesign
- [ ] Tab 1 — Connection: RPC URL, fallback 1, fallback 2, Jito enable toggle, Jito tip
- [ ] Tab 2 — Alerts: webhook URL, alert types checklist
- [ ] Tab 3 — Advanced: collapsible sections (Stealth, Timing, Pool Detection, Cold Sweep, Dry Run, Logging, PumpSwap)
- [ ] Each field has one-line description tooltip
- [ ] Smart defaults pre-filled
- [ ] Dirty state tracking + "Save" + "Reset to Defaults"
- [ ] Custom dropdowns (replace native <select>)
- [ ] Validation: min < max for buy/sell ranges, URL format for RPC/webhook

### Phase 10 — Wire Dead Buttons + Fix Bugs
- [ ] Volume cockpit: Distribute wired to POST /api/sessions/[id]/wallets {action: 'distribute'}
- [ ] Volume cockpit: Collect wired to POST /api/sessions/[id]/wallets {action: 'collect'}
- [ ] Volume cockpit: Sell All wired to emergency sell endpoint
- [ ] Volume cockpit: Sweep wired to POST /api/sessions/[id]/sweep
- [ ] Volume cockpit: Close & Burn wired to POST /api/sessions/[id]/close
- [ ] Dashboard: checkpoint resume sends checkpoint ID to POST /api/sessions/[id]/start
- [ ] Freeze: monitor toggle wired to real polling/SSE
- [ ] Confirmation modals on destructive actions (burn, close, freeze_all, sell_all)
- [ ] Fix: private key shown as address → show public key derived from keypair
- [ ] Fix: Solscan links go to actual wallet/token addresses, not homepage

### Phase 11 — SEO Pass
- [ ] All 7 dashboard page titles target keyword clusters (per plan)
- [ ] Homepage: title, description, OG image, JSON-LD SoftwareApplication
- [ ] robots.ts: allow /, disallow /api/ and /dashboard/ (already done — verify)
- [ ] sitemap.ts: update for new routes (/dashboard/pumpfun, /create-token, /create-pool)
- [ ] Every H1/H2 contains target keywords naturally
- [ ] FAQ answers use long-tail keywords
- [ ] Alt text on any images/embeds
- [ ] Canonical URLs on all pages

### Phase 12 — Mobile Polish
- [ ] Bottom tab nav: 5 tabs (Dashboard, Launch, Volume, Freeze, More)
- [ ] Volume cockpit: chart stacks above controls on mobile
- [ ] Wizard steps: full-width cards, larger touch targets
- [ ] Holder table: horizontal scroll with sticky first column
- [ ] Settings: mobile section tabs (not sidebar)
- [ ] Homepage: pipeline stages stack vertically, DexScreener embed responsive
- [ ] Test all pages at 375px width

### Phase 13 — Verification
- [ ] npm run build passes with zero errors
- [ ] Every page loads without crash (including empty states)
- [ ] Every button has an onClick handler
- [ ] Every form submits to correct API endpoint
- [ ] DexScreener embeds load on all pages that use them
- [ ] SSE event stream connects and shows data
- [ ] Mobile nav works on all pages
- [ ] SEO: check all title tags, meta, JSON-LD, sitemap
- [ ] No TypeScript errors (type Wallet shadow, etc.)
- [ ] Old routes (/dashboard/sessions, /wallets, /recover, /new-session, /launch) cleaned up
