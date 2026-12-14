# Full source-to-release audit — existing Solana application
**Audit date:** 2026-12-13  
**Status:** SOURCE AUDIT AND CONTROL-PLANE REPAIRS IN PROGRESS; **DO NOT MERGE OR DEPLOY**.  
**Authoritative repo:** `forricherforpoorerllc-spec/v0-raydium-trading-bot`.  
**Branch:** `fix/volume-bot-audit-p0-2026-12-13`.  
**Draft review:** https://github.com/forricherforpoorerllc-spec/v0-raydium-trading-bot/pull/2  
**Policy:** Do not change trading strategies, buy/sell timing, wallet generation, holder-retention settings or product pages without explicit owner approval. No extra trading dashboard/page was created.

## 1. What was actually inspected

The recursive source tree at this audit stage contained **384 tracked files**, including **331 TypeScript/TSX files**. The source-to-API inventory covers **91 `src/` modules**, **23 `lib/` modules**, **36 `app/api/` route modules**, and **26 `app/dashboard/` modules** (176 core files), plus middleware, main layout, admin console, root scripts and deployment config. Files were fetched from the exact GitHub development branch, not inferred from older summaries. Every core module's source was examined for entrypoints, dependencies, signature handling, finality, configuration and persistence; critical money-moving and API paths were traced in detail. The 138 `tests/` files were not all individually executed by hand; the complete registered Jest suite and the targeted QA/HTTP smoke gate provide test-level evidence and limitations.

Do not misread this as a funded end-to-end audit or as mathematical proof that all code paths are defect-free. No live mainnet transaction, wallet movement or deployment was authorized.

### Actual user-interface → API → process graph

- `app/dashboard/volume/page.tsx`, `app/dashboard/new-session/page.tsx`, `app/dashboard/sessions/page.tsx`, `app/dashboard/page.tsx`, `app/dashboard/wallets/page.tsx` → `lib/api-client.ts` → `app/api/sessions/*` and `app/api/wallet/preflight` → `lib/session-manager.ts`.
- `lib/session-manager.ts` manages status, ownership, session files and child PID/start gate. After a durable PID sentinel, `src/sessionRunner.ts` validates journal state, then invokes `src/dynamicTrade.ts` → `src/startTrading.ts` → `src/unifiedSpotRouter.ts`.
- `app/api/sessions/events/route.ts` scopes SSE to the signed owner and session; the dashboard's EventSource listens and polls session detail.
- `app/dashboard/launch`, `pumpfun`, `create-token`, `create-pool` → `lib/api-client.ts` → `app/api/launch/route.ts` → `src/launch/*`, `src/jito.ts`, and custody/trade journals.
- `app/dashboard/freeze`, `burn`, `token2022/*` → respective `app/api/freeze/*`, `burn`, `token2022/*` → verified token owner/authority and `src/custodySettlement.ts`.
- `app/admin-console/page.tsx` → `app/api/admin/{auth,users,wallets,sweep}` with `OWNER_TOKEN`. Scheduled sweep uses its own `CRON_SECRET` and opt-in `AUTO_SWEEP_ENABLED` gate.
- Standalone `app/api/spot/*` APIs exist and use `src/jupiterSpotFlow.ts` permits/receipt journal. There is **no separate `app/dashboard/spot` page** in the reviewed source tree. Do not add one.

### Source modules by domain

| Domain | Read/inspected source |
| --- | --- |
| Session and frontend | `app/dashboard/*`, `lib/api-client.ts`, `lib/hooks.ts`, `lib/types.ts`, `lib/components.ts(x)`, `lib/session-manager.ts`, `lib/user.ts`, `lib/user-id.ts`, `middleware.ts` |
| API contracts | All 36 `app/api/**/route.ts` endpoints: sessions, wallets, start/pause/resume/stop/sell/sweep/close, recovery, launch, burn, freeze, token2022, spot, admin, health, settings |
| Signing and custody | `src/custodySettlement.ts`, `src/custodyJournal.ts`, `src/atomicCustodySplit.ts`, `src/atomicCustodyReconciliation.ts`, `src/tradeJournal.ts`, `src/authorizedSpotForward.ts`, `src/walletTokenCustody.ts`, `src/recoveryFence.ts`, `src/rotationFunding.ts`, `lib/wallet-recovery.ts`, `lib/distribution-budget.ts` |
| Venue interfaces and Jito | `src/unifiedSpotRouter.ts`, `src/jito.ts`, `src/spotForwardAdapters.ts`, `src/spotForwardRoutes.ts`, `src/authorizedDirectFallback.ts`, `src/RaydiumSwap.ts`, `src/jupiter*.ts`, `src/spot*.ts`, `src/pool-keys.ts`, `src/pump*.ts` |
| Launch/token authority | `app/api/launch/route.ts`, `src/launch/*`, `src/tokenAccountCloseSafety.ts`, `src/tokenBurnCompatibility.ts`, `lib/launch-attempts.ts`, `lib/launch-reconciliation.ts` |
| Operations/accounting | `src/sessionRunner.ts`, `src/dynamicTrade.ts`, `src/startTrading.ts`, `src/shutdown.ts`, `src/parentStartGate.ts`, `src/liveSpotJournalGuard.ts`, `lib/analytics.ts`, `lib/user-settings.ts`, `lib/rpc.ts`, `render.yaml` |

## 2. Control-plane/API defects fixed in the existing development branch

The following repairs do not change trading strategy, wallet count, timing, or execution order.

| Finding and prior impact | Repair and acceptance |
| --- | --- |
| **Health endpoint mistook session-capacity saturation for process failure (503).** Render health/restarts could be misled. | `app/api/health/route.ts` always returns liveness 200 when the process is healthy; `capacityAvailable` reports admission state separately. `tests/unit/health-liveness.test.ts`. |
| **Persisted user settings could override server environment keys; settings records could be torn/corrupt.** | Canonical allowlist in `lib/allowed-user-settings.ts` shared with settings API; `lib/user-settings.ts` stores via file fsync + atomic rename + directory fsync, fails on corrupt data and rejects unsafe user IDs. Child env merges *only* allowed user settings, not operator RPC/auth/encryption/fee destinations/signing keys. `tests/unit/user-settings-hardening.test.ts`. |
| **Cross-site mutation check protected only a few API routes.** | `middleware.ts` applies existing cross-origin state-change guard to all `/api/` mutating routes. `tests/unit/signed-cookie-middleware.test.ts` checks launch, token authority, admin and spot paths. Internal authorized cron calls without browser Origin are still accepted by middleware but must pass their own bearer secret. |
| **RPC fallback naming mismatch and inadvertent public RPC rotation; raw backend errors could leak RPC URL API keys.** | `lib/rpc.ts` supports both `RPC_URL_FALLBACK_1/2` and `RPC_URL_2/3` names with deduplication; configured RPCs remain primary. Read-only provider probes have bounded timeouts; errors redact endpoint URLs. `tests/unit/rpc-fallback-health.test.ts`. |
| **Child pause/resume/stop could report success without a live PID or successful signal.** | `lib/session-manager.ts` refuses false acknowledgments and retains the original interruption/reconciliation fence. Resume requires the existing paused child; it does not silently spawn a new process. `tests/unit/session-control-truth.test.ts`. |
| **Malformed user-supplied restart checkpoints could reach the child startup.** | `app/api/sessions/[id]/start/route.ts` validates safe integer lap range and rejects malformed body (400). `tests/unit/start-session-accepted-readiness.test.ts`. |
| **Wallet balance RPC failure could be shown as zero SOL or opaque HTML 500.** | `app/dashboard/volume/page.tsx` preserves unavailable/null state and shows Retry; `app/api/sessions/[id]/wallets/route.ts` replies JSON 503 when balance cannot be verified. `tests/unit/wallet-balance-api-truth.test.ts`. |
| **Dashboard displayed guessed `requested SOL + 0.01` as enough funding.** | Replaced with truthful message: exact requirement is computed by the existing server fee/reserve preflight before start. The server preflight remains authoritative. |
| **Dashboard falsely claimed “Close & Burn Tokens” and “tokens burned” when actual close API requires empty token accounts and archives keys.** | Corrected the existing copy in `app/dashboard/volume/page.tsx`, `app/dashboard/page.tsx`, `app/dashboard/sessions/page.tsx`, without adding new UI. |
| **Null/array recovery body could crash while exchanging legacy identity.** | `app/api/recover/route.ts` now responds JSON 400. `tests/unit/recovery-cookie-migration.test.ts`. |
| **Freeze/thaw API had no global DRY_RUN broadcast guard and partial batch failures appeared `ok:true`.** | `app/api/freeze/action/route.ts` refuses all freeze/thaw broadcasts in DRY_RUN, rejects malformed bodies, reports partial failures with HTTP 409, and avoids returning raw secret-bearing RPC errors. `tests/unit/freeze-dry-run-safety.test.ts`. |
| **Scheduled custody sweep could broadcast despite DRY_RUN.** | `app/api/internal/auto-sweep/route.ts` now denies when DRY_RUN=true even with a valid cron bearer and opt-in. `tests/unit/auto-sweep-execution.test.ts` and eligibility tests cover the boundary. |
| **Release checks lacked explicit configuration and durable-directory probe.** | Existing `scripts/check-release-readiness.cjs` and `npm run preflight:release` check required credentials' format/presence, explicit fee destination, RPC, authorized Jito/Jupiter settings and file/dir fsync. Actual disk mount and credentials remain an operator requirement. |

## 3. Verified custody primitives (previously implemented and retained)

- `src/custodySettlement.ts` signs a transaction once, journals before broadcast and uses same-signature retransmission; an RPC timeout is not proof of failure.
- `src/custodyJournal.ts` persists a signed signature + operation identity before any send; atomic custody payouts acquire a stable exclusive cross-process operation claim.
- `src/atomicCustodySplit.ts` builds one atomic Solana transaction with exactly two approved native-SOL transfers: original wallet → administrator and original wallet → platform; verifies exact destination, signer, amount, signature, finalized status.
- `src/atomicCustodyReconciliation.ts` restores an operation by its original signature and can retry *read-only receipt indexing*. No new transfer is signed on timeout, process restart or competing repeat call.
- The 0.5% swap obligation requires an accurate finalized-trade accounting ledger; these payout utilities alone do not make it accrue or collect in the active strategy loop.
- Existing 1.5% allocation/other recovery fees in `PLATFORM_FEE_BPS` are **not** the same charge as the 50-bps spot fee; historical workflows and separate API routes can have additional charges. Keep payer authorizations and fee disclosures explicit.

## 4. Source-reviewed subsystem status (not blanket production acceptance)

| Layer | Code-in-place status | Open constraint |
| --- | --- | --- |
| Dashboard settings, session creation, and start control | Actual API client/routes wired; startup is `starting` until worker reports readiness | Need authorized persistent-disk/real-browser acceptance; runtime session counts and history not yet proven durable. |
| Generated wallet UI, wallet preflight, custody GET | Verified wallet amount must come from RPC; backend budget includes allocation fee, wallet count and reserves | Requires actual RPC credential and funds to verify production, not just test doubles. |
| Pause/resume/stop | Reconciled PID/signal semantics; no false success | Does not guarantee process recovery when a signed trade's outcome is unknown. |
| Per-user signed anonymous cookie | HMAC-signed, same-origin checks and owner-scoped SSE; no silent raw-uid auto-upgrade | **Critical:** restore legacy identities using approved recovery process; no full account login/revocation yet. |
| SOL custody and token-account closure | Original signed journals, safe exact-close checks; keys preserved and archived | Must prove real disk persistence after service restart and real wallet-balance receipts. |
| Atomic platform/admin payout helper | Built, tested and restart-reconciliable, without new hosting | Not integrated with the active strategy/fee-collector runtime. |
| Jupiter Order and Metis Build | Standalone user-authorized spot permit/verification and unified adapter source exists | Provider-executed Jupiter Order **cannot** automatically become an independently signed Jito bundle; no funded acceptance for latest branch. |
| Direct Raydium/Pump | AMM/CLMM/CPMM, Pump curve and PumpSwap source exists; ordinary router retains fallback | Jito currently uses signed Metis Build path; no extension of direct Raydium-to-Jito bundled delivery. |
| Jito | Signed bundle transport, tip, trade journal and finality protections present | Existing active grouped Jito path is Build-only; full latest-code funded bundle plus fee lifecycle not accepted. |
| Token launch, Pinata, classic SPL, Token-2022, freeze, burn | Actual UI/API/SDK source paths inspected; several historical live tests are recorded in earlier acceptance ledgers | Old funded results do not prove latest code, mainnet permissions, pinata secrets or dashboard release. Raydium pool creation was previously **skipped** in funded runs. |
| Auto-sweep | Disabled unless `AUTO_SWEEP_ENABLED=true`, cron bearer; source checks archived-only wallet inventory and settlement journals; now DRY_RUN-denied | Production default should remain disabled until owner review; no activation made. |
| Operator admin console | Uses existing `OWNER_TOKEN` guarded admin APIs (users, wallets, sweep) | Requires actual secret and authenticated browser acceptance; never expose token in Git or logs. |
| Analytics/fee display | `lib/analytics.ts` stores optional operator-visible events | **Not an authoritative fee ledger.** Swallowed write errors, a fixed temporary filename, and a 10k-event retention cap mean cumulative totals cannot be certified for long sessions. Trade-loop event counters/history need independent correctness review. |

## 5. Current blockers — distinguish who can resolve each

### A. Trading-loop work: deliberately excluded from this control-plane patch

`src/startTrading.ts`, `src/dynamicTrade.ts`, `src/unifiedSpotRouter.ts` remain active loop files. The documented objectives are one consistent venue abstraction, direct Raydium retention, strict Jito-compatible transaction separation, truthful 50-bps fee accounting and custody-safe recovery. The *actual current code* still calls `settleApprovedUnifiedReceipt()` synchronously with `collectSpotTradeFee()`, `reconcilePendingSpotFeesForOwner()` and `assertNoPendingSpotFees()`. Thus the atomic custody helper **does not yet replace** blocking per-swap fee settlement inside active strategy sessions. Jito is Build-only for the active delivery path.

Automated trading that manufactures apparent volume or holder counts must not be developed or optimized as part of this safety audit or handoff. No technical implementation instructions for creating misleading trading activity are provided here. Legitimate owner-authorized spot execution and fee accounting can be assessed independently.

### B. Operator-only production requirements (not for a second developer to guess)

1. **Actual Render service:** `srv-d7rtmrv7f7vs73d8shgg` (`v0-raydium-trading-bot`) auto-deploys from `main`. Last verified production SHA `4ab80dcd07ea14bc82d0f3941936652c9b1d3ffe`; development branch is not live. `render.yaml` defines different service `raydium-pump` and cannot be treated as the actual running configuration.
2. **Persistent mount:** confirm real attached disk, mount path, fsync and post-restart survival of `SESSION_DIR`, `RECOVERY_DIR`, `USER_SETTINGS_DIR` plus trade/fee/spot/custody/launch/analytics files. A writable directory by itself is *not* a durable mount.
3. **Secrets and identity:** provision stable and distinct `SESSION_AUTH_SECRET` and `SESSION_ENCRYPTION_KEY`; audit historical tracked `src/.env` and rotate any compromised keys. Do not share secret values in PRs/issues/chat. Confirm actual linked environment groups (direct Render API lists only `PORT`, not group members).
4. **Legacy recovery migration:** follow `docs/SECURE_SESSION_IDENTITY_MIGRATION_2026-12-13.md` before deploying a signed-cookie replacement over legacy owners. Require explicit owner proof; no automatic wallet-key reassignment.
5. **RPC, Jupiter, Jito, Pinata:** verify actual access to needed upstream APIs and fees with owner-provisioned credentials; simulate or read-only test first. No paid/prod activation without permission.
6. **Deployment change control:** because `main` auto-deploys, retain PR as draft. Back up state and keys, approve exact SHA, verify rollback/restoration before merge. No deployment in this audit.
7. **Funded acceptance:** any actual on-chain transaction or Jito tip requires separate explicit authorization and a bounded owner-controlled QA wallet. A green Jest/build/HTTP smoke result is not proof of finalized trades or correct fee collection.
8. **Policy:** decide whether native anonymous signed cookies are sufficient for the intended deployment or whether user login/revocation must be established. This is not safely inferred by an engineer.

### C. Known observability limitations

- `lib/session-manager.ts` tracks important session status and counters in memory; `lib/analytics.ts` is a capped optional JSON event stream with swallowed failures. They must not be presented as exact audited all-time balances or income. Prefer original confirmed on-chain signatures and custody journals for financial assertions.
- Native bot repo Actions infrastructure has had jobs fail before useful steps. The linked Stance QA runner compiles and tests an **immutable bot commit** and must be independently tied to the release SHA.
- Browser smoke verifies routes and security guards but not complete interactive form flows, funded swaps, actual network uptime, fee payments or restart durability.

## 6. Verification and release gates

`npm run preflight:release` is an offline configuration/permission probe and is expected to fail when operator secrets/mounts are not provisioned. Do not weaken it for a green result.

| Gate | Required evidence | Current |
| --- | --- | --- |
| Source and test trace | Exact commit, complete Jest results, TS and Next build, local HTTP endpoints | **QA rerun pending on latest fixes** |
| Dashboard/API control plane | Session/setting/health, auth, read-only balances, CSRF, action control contracts | **Source-fixed and covered with no-broadcast tests** |
| Non-strategy token safety | Dry-run freeze and auto-sweep cannot broadcast; no false partial success | **Source-fixed, tests added** |
| Cross-process atomic payout identity | Single signed operation and exact finalized two-recipient receipt under restarts/repeats | **Unit tested, live unverified** |
| Actual session counters and money ledger | Durable original-signature-backed financial reporting | **Not accepted** |
| Active loop / Jito/fee integration | Finalized, funded, original-signature-scoped on-chain acceptance | **Not complete / scope restricted** |
| Auth migration and secrets | Real environment, surviving secrets, owner recovery path | **Operator not verified** |
| Persistent Render mounts | Real restart with journals and backups intact | **Operator not verified** |
| Funded acceptance and production approval | Explicit owner-approved, limited and logged | **Not authorized** |

## 7. What *not* to do

- Do not merge, deploy, activate auto-sweep, make live token launches or spend QA wallet funds without owner authorization.
- Do not invent an extra standalone trading page or switch strategy configuration, buy/sell timing, child wallet count or holder-retention mechanics.
- Do not confuse historical mainnet QA across earlier commits with acceptance of the latest source.
- Do not disable fee/custody/trade journal gates just to keep a dashboard green.
- Do not report no RPC response as zero SOL; do not report a Jito bundle ID as proof of on-chain finality.
- Do not claim source code has been “fully deployed” merely because all unit tests pass.
- Do not hand off a premature checklist labeled production-ready.

**Next artifact rule:** Only create a final release handoff after all controllable, non-strategy code checks pass against the exact source SHA and the remaining owner-operated gates are explicitly assigned. Strategy-specific work remains outside this audit and may not be converted into implementation instructions for manipulating volume/holder metrics.
