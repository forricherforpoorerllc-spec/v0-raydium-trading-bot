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
| Token-2022 metadata/authorities | Relevant token administration code, separate from classic SPL launcher | Token-related unit/integration coverage must be inspected before claiming dashboard parity | Live metadata/authority QA run **48803311151**; standalone success is **not** proof every Token-2022 control is available from every dashboard wizard. |
| Dashboard wizard and launch budgets | `app/dashboard/pumpfun/page.tsx`, `lib/api-client.ts`, `src/launch/pumpLaunchBudget.ts` | browser dry-run, underfunded-wallet, API budget tests | No funded browser-to-Jito launch proven. |
| Duplicate/uncertain launch recovery | `lib/launch-attempts.ts`, `app/api/launch/route.ts`, dashboard recovery UI | `tests/unit/launch-attempts.test.ts` and full current-source checks | Must still test a crash between journal creation, Jito send, and HTTP response. Unknown results must remain blocked. |
| Raydium CPMM pool creation | `src/launch/raydiumLaunch.ts`, dashboard launch path | builder preflight / code tests | QA run **48787436504** succeeded in preflight but its **real-pool job was skipped**. Do not claim pool-creation live acceptance. |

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
