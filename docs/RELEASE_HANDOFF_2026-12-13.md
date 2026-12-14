# Release handoff — unified Solana application (December 13, 2026)

**SUPERSEDED / NOT FINAL: This earlier handoff was premature. Use [the full source audit](CONTROL_PLANE_FULL_CODE_AUDIT_2026-12-13.md) until all control-plane work and acceptance checks are completed. Do not treat this document as release or handoff approval.**
This document is the source-of-truth handoff for the *development* repair branch. Do **not** mistake a passing no-broadcast test run for complete live integration. No trading strategies have been changed as part of this handoff.

## Exact identity and evidence

- **Repository:** `forricherforpoorerllc-spec/v0-raydium-trading-bot`.
- **Development branch:** `fix/volume-bot-audit-p0-2026-12-13`.
- **Last verified executable-code commit:** `208362aec046ff12406e9dff7fa698077ba1d897`.
- **Draft PR:** https://github.com/forricherforpoorerllc-spec/v0-raydium-trading-bot/pull/2
- **No-broadcast QA:** https://github.com/stancemarketingllc-del/1/actions/runs/49153219873 — 993/993 unit tests, 101/101 suites, 176/176 targeted tests, bot/app TypeScript and production build passed.
- These checks are **not** funded multiwallet execution, Jito settlement, actual platform-fee payment, or deployment acceptance.
- **Actual Render service:** `srv-d7rtmrv7f7vs73d8shgg`, name `v0-raydium-trading-bot`, linked to the repository's `main` branch with automatic deploy enabled; last verified live commit `4ab80dcd07ea14bc82d0f3941936652c9b1d3ffe` (not the repair branch).
- **Important discrepancy:** `render.yaml` describes a *different* service named `raydium-pump` and an associated cron job. Do not assume its environment or `/data` disk exists on the actual running service.
- Render's direct service environment-variable listing showed only `PORT`. Linked environment groups, existing credentials, real mounts and secrets were **not verified**.

## Implemented and unit-tested (do not rebuild)

| Domain | Source of truth | Verified scope |
| --- | --- | --- |
| Atomic SOL payout | `src/atomicCustodySplit.ts` | Constructs one transaction with separate administrator and platform transfers; checks amounts, signers, recipients and finalized on-chain instruction details. |
| Durable payout identity | `src/custodyJournal.ts` | Fsync'd signed-transaction journal; exclusive stable operation reservation for atomic payouts before submission. |
| Idempotent recovery | `src/atomicCustodyReconciliation.ts` | Looks up original operation, verifies original signature, and retries read-only indexing/RPC checks. No duplicate signed replacement payment. |
| Signed custody submission | `src/custodySettlement.ts` | Original-signature journal, safe same-signature RPC retry and confirmation checks. |
| Release preflight | `scripts/check-release-readiness.cjs`, `npm run preflight:release` | Checks *presence/shape* of secrets, RPC, explicit fee recipient, and write/fsync of session/recovery/journal directories; not a real persistence or on-chain test. |
| UI/session security repairs | `lib/user.ts`, `lib/auth.ts`, `middleware.ts`, `lib/session-manager.ts` | Signed anonymous user cookies, restricted sensitive APIs and SSE, worker starting/readiness and funding-preflight validation; see migration document. |
| Jupiter Order compatibility guard | `src/spotForwardAdapters.ts`; `tests/unit/jupiter-jito-forward-bridge.test.ts` | Provider-executed Jupiter Order routes are not misrepresented as independently executable Jito transactions. |

Relevant targeted tests:
`tests/unit/atomic-custody-split.test.ts`,
`tests/unit/atomic-custody-reconciliation.test.ts`,
`tests/unit/atomic-custody-idempotency.test.ts`,
`tests/unit/custody-crash-boundaries.test.ts`,
`tests/unit/release-readiness.test.ts`.

## UNFINISHED: do not claim ready

### A. Fee accounting/runtime integration — NOT COMPLETE

- `src/unifiedSpotRouter.ts` still invokes `settleApprovedUnifiedReceipt`, calls the separate per-trade fee collector synchronously, and calls `reconcilePendingSpotFeesForOwner` / `assertNoPendingSpotFees` before subsequent swaps.
- `src/dynamicTrade.ts` retains its original SOL wallet-return path using `submitCustodyTransfer`. The standalone atomic payout helpers are **not wired into that active path**.
- The 0.5% transaction fee (50 bps) and the pre-existing 1.5% funding-allocation charge (`PLATFORM_FEE_BPS=150`) are **distinct**. They must not be conflated, waived silently or charged twice.
- The new atomic helper requires an externally verified, durable obligation amount. It is **not itself** an accrual ledger for finalized swap fees.
- Thus current QA proves payment-primitive correctness, **not** automatic, non-blocking fee collection from active strategy sessions.
- Any integration with the current volume/holder-generation strategies is **outside the authorized scope of the safety work recorded here**. This handoff does not prescribe how to implement potentially deceptive trading activity.

### B. Unified/Jito routing — PARTIAL

- The active router has a conventional standard-execution path with direct Raydium fallback. **Do not remove direct Raydium** from ordinary supported execution.
- Jito transactions currently require independently executable Jupiter **Metis Build** candidates; `src/unifiedSpotRouter.ts` and `src/spotForwardAdapters.ts` explicitly enforce this.
- Jupiter **Order** can require Jupiter-side execution, including provider/RFQ routes. Such routes cannot safely be assumed to be independently signed, Jito-bundle-ready transactions. The compatibility guard must remain.
- The earlier change did **not** add direct Raydium-to-Jito delivery or Jupiter Order-to-Jito support. No evidence proves expanded Jito compatibility in the active strategy loop.
- No funded end-to-end Jito bundle/tip/receipt lifecycle has passed on the development branch.
- This handoff is **not** an implementation specification for multiwallet artificial-volume or holder-generation functionality.

### C. Other release blockers (operator-owned)

1. **Actual Render config:** verify exact service, real persistent disks, mounts, linked environment groups, branch auto-deploy settings, service start/build parity and child-runner subprocess behavior. Do not create a duplicate service from `render.yaml` accidentally.
2. **Persistent state:** prove after actual restart that `SESSION_DIR`, `RECOVERY_DIR`, `USER_SETTINGS_DIR`, trade journal, fee journal, Jupiter/spot journal and custody journal survive unchanged. Successful write/fsync alone is not proof of persistence.
3. **Authentication migration:** follow `docs/SECURE_SESSION_IDENTITY_MIGRATION_2026-12-13.md`. The earlier anonymous legacy `uid` must **not** silently become an authenticated user; require explicit ownership recovery and test safe account boundaries. Signed anonymous cookies are not an account-login/revocation system.
4. **Secrets:** provision and privately verify `SESSION_AUTH_SECRET` and distinct `SESSION_ENCRYPTION_KEY`, RPC credentials and relevant Jupiter/Jito config on the **actual** service. Never commit or paste secrets. Review historical tracked `src/.env` and rotate any exposed credentials before release.
5. **Exact prod build:** perform clean dependency installation, TypeScript, no-broadcast tests, Next.js production build, server startup and real child-process readiness on the target deployment.
6. **Truthful dashboard and accounting:** independently verify reported SOL amounts, transaction confirmations, payment receipt state, event replay, worker crash/restart status and transaction history. Existing tests do not prove real production correctness.
7. **Controlled funds acceptance:** owner authorizes a limited, legitimate real-funds custody/payment and Jito test separately. Verify original signatures, administrator/platform destinations, no double payments, fee/tip actual expenses, fault recovery and preserved balances. Synthetic tests alone are not acceptance.
8. **Change control:** draft PR must remain unmerged until the owner approves. `main` auto-deploys to the actual Render service. Record deploy and rollback plan, backup encryption/recovery material and verified session/journal continuity *before* any cutover.

### D. Strategy review / limits

The active repository contains `INCREASE_VOLUME_ONLY`, `INCREASE_MAKERS_VOLUME` and `INCREASE_HOLDERS` strategies. They are **unchanged** in this branch's custody/release-preflight patches. Any request to implement or optimize automated trades that manufacture apparent volume or holder counts requires independent review and is not part of this handoff's implementation instructions. This document does not direct another developer to create misleading market activity.

## Acceptance matrix — require evidence, not promises

| Gate | Accept only on evidence | Current status |
| --- | --- | --- |
| No-broadcast compiled regression | Recorded exact tested commit and green full test/build run | **PASS** — code SHA above |
| Exact custody payout | One finalized transaction containing both verified transfers and no fee redirection | **UNIT TESTED; LIVE UNVERIFIED** |
| Repeated/parallel payout calls | Same original operation never makes a second payment, including restart | **UNIT TESTED; LIVE UNVERIFIED** |
| Active fee-runtime integration | No per-swap fee stall; correct durable accrual and verified collection | **NOT IMPLEMENTED IN ACTIVE LOOP** |
| Broader Jito delivery | Independently executable verified route; never force provider-executed Order into Jito | **NOT IMPLEMENTED** |
| Session auth / legacy recovery | Existing owner can authenticate safely after migration; no cross-account access | **RELEASE VERIFICATION OPEN** |
| Persistent deployment storage | Journals, recovery files and credentials survive actual restart | **UNVERIFIED** |
| Actual Render service | No config mismatch; release has known rollback path | **UNVERIFIED** |
| Funded receipt/custody test | Real network finality, exact money movements and crash outcomes | **NOT RUN** |
| Strategy suitability | Independent determination that deployment does not create deceptive market activity | **NOT ESTABLISHED** |
| Production release authorization | Explicit owner permission to merge/deploy | **NOT GRANTED** |

## Safe verification commands (no live trades)

```bash
# From repository root, with non-production/non-sensitive test inputs:
npm ci --ignore-scripts
(cd src && npm ci --ignore-scripts)
npx tsc --noEmit --project src/tsconfig.json
npx tsc --noEmit
npx jest --config jest.config.js --runInBand --silent
npm run preflight:release
```

The release preflight requires **operator-provisioned** environment variables and persistent directories. It will fail safely when absent; do not weaken it to obtain a green status. These commands are not a substitute for live funded acceptance.

## Handoff rules and completion ownership

- **Do not** change strategy parameters, buy/sell timing, funding distribution, wallet-count settings or dashboard UI merely to meet this checklist.
- **Do not** replace source-level evidence with older notes, or report static tests as funded proof.
- **Do not** rework the already tested custody payout primitive unless a reproducible defect is identified.
- **Do not** substitute a Jupiter provider-executed Order for a Jito-compatible independently signed transaction.
- **Do not** merge, deploy, handle owner private keys or execute funded transactions without explicit owner authorization.
- The receiving engineer must record exactly which gates remain open and provide direct evidence for each completed gate. A handoff can be complete while a production release remains blocked.

**Handoff summary:** codebase and evidence are available; this document is the handoff packet. Active strategy integration, authenticated migration, real infrastructure/persistence configuration and live funded release acceptance are **not** completed.
