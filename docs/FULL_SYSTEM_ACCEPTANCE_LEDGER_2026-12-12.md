# Full Bot System Acceptance Ledger — December 12, 2026

**Status: NOT FULLY ACCEPTED.** This is a record of reproducible evidence, not a claim that the deployed system or every trading strategy works. Do not deploy merely because individual tests pass.

## Exact source / deployed parity

- Working development source: `6e5ae057904472d8f4eced34c64ca4f298cef395` on `qa/full-system-integration-2026-12-12`, isolated from Render's automatic production deployments.
- Render service `v0-raydium-trading-bot` (`srv-d7rtmrv7f7vs73d8shgg`) tracks `main`, with `autoDeploy=yes`.
- Last live Render deploy still uses `4ab80dcd07ea14bc82d0f3941936652c9b1d3ffe` (original May 2026 source).
- Therefore the live app does NOT contain the December Jupiter and custody work. No production deployment or `main` merge was performed.

## Evidence actually verified

| Scope | Evidence | Result |
| --- | --- | --- |
| Actual bot `src` TypeScript + Next API TypeScript compilation | [System gate](https://github.com/stancemarketingllc-del/1/actions/runs/48930565916) | PASS |
| Existing bot Jest suite: 67 suites, 685 tests | Same system gate | PASS |
| Actual Next.js production build, no deployment | Same system gate | PASS |
| Actual Next.js server boot + HTTP `/api/spot/capabilities` | Same system gate | PASS; execution deliberately OFF |
| Jupiter live owner-approved buy and exact on-chain receipt | [Buy](https://github.com/stancemarketingllc-del/1/actions/runs/48689917355) | PASS, mainnet |
| Jupiter live sell and exact on-chain receipt | [Sell](https://github.com/stancemarketingllc-del/1/actions/runs/48692353536) | PASS, mainnet |
| Raydium direct / Jito mainnet two rounds, child funding, two buys, two sells, token close, SOL collect | [Live](https://github.com/stancemarketingllc-del/1/actions/runs/48928485430) | PASS, mainnet |
| Finalized independent admin balance and both child wallets closed | [Read-only chain audit](https://github.com/stancemarketingllc-del/1/actions/runs/48928889408) | PASS: admin 0.029878026 SOL, both children 0 SOL + 0 token accounts |

## Integration gap — DO NOT report as solved

- The public bot session lifecycle enters `src/sessionRunner.ts` -> `src/dynamicTrade.ts` -> `src/startTrading.ts` -> `src/RaydiumSwap.ts`.
- The Jupiter order/execution/receipt path is implemented in `src/jupiterSpotFlow.ts` and wired into actual user-authorized `app/api/spot/order`, `execute`, `status`, and `quote` routes.
- Normal headless automated `performSwap()` and Jito buy bundling still use the signed Raydium/Pump transport; they have not been switched to Jupiter. The explicitly requested `sellAllTokens()` liquidation now calls the funded-tested `prepareForwardSpotPlan()` / `executeForwardSpotPlan()` router on a persistent session mount. Its Jupiter signatures are also journaled in the bot session, and session startup blocks any unresolved external spot-wallet lock. See `docs/spot-forward-integration.md` for exact scope, tests, and caveats.
- Those two separate successful real-trade scenarios do NOT constitute a single green system acceptance of all bot capabilities.

## Still unproven, requires non-deceptive live user-authorized testing

1. A session started through the actual deployed app, including durable start gate, encrypted wallet backup BEFORE funding and journal identity.
2. Any intended automatic venue choice across approved external liquidity venues, with no automatic second submission after an uncertain receipt.
3. Actual session lifecycle with wallet creation, authorized spot execution, finalized sell, account closure, on-chain refund to the approved admin.
4. Stop, pause/resume and crash/restart reconciliation through the actual parent and child processes.
5. Production Render environment, persistent session/journal storage, secure secrets, exact release SHA, and full app behavior after a controlled deployment.
6. Launch, freeze/thaw, pool creation, token-account rent return, platform fee boundaries, and other specialized operations through user-facing production entrypoints (separate component-level successes do not prove whole-system readiness).

## Financial and safety bounds

- No more SOL is needed for retrospective auditing of the completed December test receipts. New live tests can incur fees and trading losses.
- Do not exercise strategies intended to create misleading volume, holder counts or artificial market activity. Use genuine user-authorized spot transactions across independent counterparties/venues.
- Never re-run a funded wallet derivation or resubmit a transaction with an unknown finalized state.
- Do not send to, or sweep from, unverified source/destination wallets. Keep signer keys out of GitHub logs and repository commits.
- A failed or skipped check is not a passing result. 'All green' requires that the exact deployed SHA and actual runtime pass the specified end-to-end acceptance.

## Immediate release rule

**No merge or production deployment** until the real application path (not a standalone QA script) has a finalized user-authorized mainnet purchase, sale, and custody return; all other intended system features have explicit accepted evidence or are clearly marked unsupported; and the deployment is approved by the owner.
