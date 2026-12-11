# Verified Solana Bot Acceptance Matrix — December 11, 2026

This is a **source-to-test ledger**, not a list of features assumed to work because
a standalone harness passed. The release source is
`fix/pump-trade-validation-2026-12-09`; do not mistake a historical
pinned-commit acceptance for a run against the latest branch.

## Regression gates

- In the actual bot: `.github/workflows/verified-bot-regressions.yml`,
  wired to app/src/lib/test changes and PRs into `main`. It runs source type
  checks, all unit tests, selected actual API contracts, and Chromium UI.
- Fallback runner while the bot repository's GitHub Actions jobs fail before
  they begin: `stancemarketingllc-del/1/.github/workflows/latest-bot-integrated-acceptance.yml`.
  It checks out the **current development branch**, not an older pinned SHA.
- Neither automatic regression workflow has the funded QA wallet, JWT, or
  authorization to submit paid Solana transactions.

## Capability → actual bot integration → evidence

| Capability | Integrated application/source | Non-broadcast tests | Earlier live evidence / important limit |
|---|---|---|---|
| Pump.fun token create | `app/api/launch/route.ts` and `src/launch/pumpfunLaunch.ts` now both call `src/launch/pumpfunSharedCreate.ts` | `tests/unit/pumpfun-shared-create.test.ts`, dashboard tests | Real mainnet mint and curve, QA run **48804383033**. Historical run precedes shared-builder refactor; validate latest code again without broadcast. |
| Pinata image and JSON | `src/launch/pinataMetadata.ts`, `app/api/launch/route.ts`, `src/launch/pumpfunLaunch.ts` | `tests/unit/pump-metadata-pinata.test.ts` | Actual public upload and readback, QA run **48817345454**. Production still needs `PINATA_JWT` provisioned. |
| Classic SPL mint + Metaplex metadata | `src/launch/splMintWithMetadata.ts`, `src/launch/metaplexMetadata.ts`, dashboard and CLI Raydium launch paths | `tests/unit/metaplex-atomic-spl-mint.test.ts`, `tests/integration/spl-metadata-preflight.test.ts` | Funded mainnet mint and metadata verification, QA run **48810720292**. No Raydium pool was created. |
| Jito signed bundles | `src/jito.ts`, `src/tradeJournal.ts`, dashboard launch API | `tests/unit/jito-bundle.test.ts`, journal tests | Live RAY+USDC spot bundle and custody test, QA run **48787400338**. This does **not** prove complete dashboard token creation through Jito. |
| SOL custody, recovery, wallet collection | `src/custodySettlement.ts`, `src/custodyJournal.ts`, `lib/wallet-recovery.ts`, session routes | custody crash, collection, lifecycle, journal and recovery unit tests | Multiple live QA transactions and recovery runs; this branch must continue to pass all regression tests. |
| SPL authority revoke / freeze / thaw / burn | `app/api/freeze/action/route.ts`, `app/api/burn/route.ts`, `src/launch/freezeAuthority.ts` | `tests/integration/freeze.test.ts`, authority/custody regression tests | Funded authority and cleanup QA run **48789505038**. |
| Token-2022 on-mint metadata and authority | `src/launch/token2022Metadata.ts`, `app/api/token2022/metadata/route.ts`, `/dashboard/token2022/metadata` and token creation wizard's Token-2022 selection | `tests/unit/token2022-metadata-integration.test.ts`, integrated typechecks and QA signed mainnet simulator | Real zero-supply metadata creation, name update, authority revoke: **48803311151**. The new supply-mint wizard path needs signed mainnet simulation and live dashboard acceptance before claiming parity. |
| Dashboard wizard and launch budgets | `app/dashboard/pumpfun/page.tsx`, `lib/api-client.ts`, `src/launch/pumpLaunchBudget.ts` | browser dry-run, underfunded-wallet, API budget tests | No funded browser-to-Jito launch proven. |
| Duplicate/uncertain launch recovery | `lib/launch-attempts.ts`, `app/api/launch/route.ts`, dashboard recovery UI | `tests/unit/launch-attempts.test.ts` and full current-source checks | Must still test a crash between journal creation, Jito send, and HTTP response. Unknown results must remain blocked. |
| Raydium CPMM pool creation | `src/launch/raydiumLaunch.ts`, dashboard launch path | builder preflight / code tests | QA run **48787436504** succeeded in preflight but its **real-pool job was skipped**. Do not claim pool-creation live acceptance. |

## Comprehensive GitHub Actions inventory and corrected claims

All available run-level records in the three known repositories were fetched and stored:
- `docs/verification/actions-inventory-original-bot-2026-12-11.md` — 432 initial bot runs, mostly read-only/mocked diagnostics.
- `docs/verification/actions-inventory-current-bot-2026-12-11.md` — 345 current bot runs at its audit snapshot, mainly infrastructure job-start failures.
- `docs/verification/actions-inventory-stancemarketing-2026-12-11.md` — 208 QA runs, including one-time funded mainnet tests.

**A successful workflow run is NOT necessarily a successful live stage.** Job-level checks establish:
- **LIVE VERIFIED**: Jupiter owner-wallet buy **48689917355**, sell **48692353536**; PumpSwap buy/sell **48712606838**; Jito RAY+USDC same-slot swaps and custody **48787400338**; classic SPL freeze/thaw/revoke/burn/close **48789505038**; Token-2022 metadata pointer/name-update/revoke **48803311151**; Token-2022 recovery burn/ATA closes **48792086804**; Pump.fun token mint **48804383033**; classic SPL Metaplex metadata mint **48810720292**; public Pinata image/JSON upload/readback **48817345454**; exact SOL wallet drain **48722198104**.
- **NO LIVE EXECUTION DESPITE GREEN RUN**: Token-2022 *transfer-fee* workflow **48790479334 / 48790608953 / 48790666590** completed signed preflight, but the `real-mainnet-nine-stages` job was **SKIPPED**. Raydium pool create **48787436504** was signed/read-only preflight, `one-real-pool` **SKIPPED**. One-wallet custody resume **48720434083** was preflight; `live-custody` **SKIPPED**. Jito synthetic bundle workflow **48778441755** was preflight; its live job **SKIPPED** (the separately funded Jito run above did execute).
- **NO-BROADCAST EVIDENCE, NOT LIVE EXECUTION**: Pump.fun/PumpSwap four-route provider-byte mainnet simulation **48356100140**; Raydium six-route builder **48435133938**; Jupiter V2 route/receipt integrations **48649791204**; Raydium AMM/CLMM/CPMM SDK builds and simulations. These prove instruction acceptance under simulated state, not live use by every dashboard workflow.

### Verified functions mapped to current code

| Evidence family | Application source | Current status |
|---|---|---|
| Jupiter V2 buy/sell | `src/jupiterSpotFlow.ts`, `src/jupiterOrder.ts`, `app/api/spot/*`, `app/dashboard/spot/SwapWalletAction.tsx` | **Integrated**; funded pilot used owner-wallet QA harness. Production deployment permissions and limits still require verification. |
| Pump.fun and PumpSwap swaps | `src/RaydiumSwap.ts`, `src/pumpMarketValidation.ts`, `src/pumpPortalSafety.ts` | **Integrated** for SOL-quoted trading; desktop/user-driven entry points and receipt recovery remain to be comprehensively verified. |
| Raydium AMM v4, CLMM, CPMM trade construction | `src/RaydiumSwap.ts`, pinned `@raydium-io/raydium-sdk-v2` | **Integrated builder**; mostly no-broadcast acceptance rather than actual funded trades on every venue. |
| Legacy SPL token burn | `src/tokenBurnCompatibility.ts`, `app/api/burn/route.ts` | **Integrated** with matching program owner, exact bigint and journal. |
| Token-2022 burn | Same burn API resolves verified Token-2022 mint owner | **Now integrated**, previously missing; new no-broadcast tests pass. |
| Token-2022 on-mint metadata | `src/launch/token2022Metadata.ts`, wizard/API/metadata manager | **Now wired**; live QA originally tested a zero-supply metadata mint separately. Current supply-mint path needs signed realistic simulation. |
| Token-2022 transfer fee and fee withdrawal | `src/launch/token2022TransferFee.ts`, optional `token2022TransferFee` in `app/api/launch/route.ts`, `/dashboard/create-token` opt-in and `app/api/token2022/withdraw-fees/route.ts` with `/dashboard/token2022/fees` | **Implemented in the application**; signed mainnet fee-mint simulation **48825061471** passed (7 instructions, 33,027 CUs, no broadcast). Live nine-stage fee transfer/withdrawal was skipped; **not funded/live verified**. |
| Wallet SOL and token collection / exact close | `src/dynamicTrade.ts`, `src/walletTokenCustody.ts`, `src/coldSweep.ts`, session sweep APIs | **Integrated** for tested classes of transfers; crash/recovery acceptance still must match deployed persistent storage. |
| Jito signed bundles and verified same-slot receipts | `src/jito.ts`, `src/tradeJournal.ts`, launch API | **Integrated transport**; a full funded dashboard token launch through it remains unverified. |
| Raydium CPMM pool create | `src/launch/raydiumLaunch.ts`, dashboard Raydium launch route | **Constructed/preflight accepted only; live paid pool creation deliberately not executed**. |

## Latest test and integration evidence

- **48824293086** — no-broadcast current-branch regression: **612 unit tests, 5 actual API checks, 4 Chromium browser tests, both TypeScript compilations PASS**. Includes owned ATA close safety.
- **48823855969** — actual signed mainnet simulation of integrated Token-2022 mint, on-mint metadata, ATA and supply. Six instructions, 30,151 compute units, no broadcast.
- **48825061471** — signed mainnet simulation of integrated Token-2022 on-mint metadata **with opt-in transfer fee extension**. Seven instructions, 33,027 compute units, fee 150 bps capped at 10,000 base units, no broadcast. Not a funded transfer-fee test.
- The full 153-workflow-family reconciliation is at `docs/verification/actions-workflow-family-reconciliation-2026-12-11.md`; this is a work-in-progress **source and job-step audit**, not proof every case is deployed.

### Current branch acceptance after fee-management integration

- **48825565917** — full no-send bot regression **619/619 unit tests (59 suites), 5/5 API tests, 4/4 Chromium tests and both TypeScript compiles PASS**. Validates code as present at workflow checkout; no funded trades or IPFS uploads performed.
- **48825061471** — current Token-2022 metadata + transfer-fee mint accepted by signed mainnet simulation, seven instructions, 33,027 CUs, 150-bps fee capped at 10,000 raw units, no broadcast.
- Fee-withdrawal endpoint is **configured as owner-authorized** and covered by mock API rejection tests but has **not** completed a funded real Token-2022 withdrawal test.
- Counts of passing tests are regression evidence, not a one-to-one guarantee that all 153 historical workflow families are integrated. The 153-family source mapping includes provisional `CODE_PRESENT` statuses that require source/entrypoint parity review.

## Rules for promoting changes

1. Require typecheck, full unit suite, API and Chromium acceptance against the
   **exact branch SHA being merged**; preserve actual job logs and link.
2. Real-money QA results are historical, one-use acceptance evidence. They are
   never silently repeated by CI.
3. A Jito bundle ID is not execution proof: verify chain signatures, consistent
   slot, associated mint account and custody receipts before reporting success.
4. Rejected/unknown outcomes retain the same request ID and private wallet
   recovery backup; never automatically create another mint or refund funded
   wallets while a signature might still settle.
5. Render uses `SESSION_DIR=/data/sessions` and `RECOVERY_DIR=/data/.wallet-recovery`
   with a persistent `/data` disk. Without a working disk and encryption key,
   no funded launch should proceed.
6. The testing repository's `PINATA_JWT` is not automatically present in Render.
   Provision production secrets separately before deployment.

## Release blockers still needing proof

- A funded **dashboard** launch that uses actual Pinata + shared PumpPortal
  creation + Jito, with public receipts and no duplicate on an interrupted HTTP
  response. Do not spend SOL for this without explicit approval.
- Crash/restart and simultaneous-request tests for the durable launch fence.
- Make the primary GitHub Actions jobs runnable; latest attempts failed before
  runner steps started. Continue using the separate QA runner as a stopgap.
- Production `PINATA_JWT` and persistent disk check before activating live users.
