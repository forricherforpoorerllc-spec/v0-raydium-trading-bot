# Existing Render service — production release controls (read-only verified)
**Date**: December 13, 2026  
**Service ID**: `srv-d7rtmrv7f7vs73d8shgg`  
**Service name**: `v0-raydium-trading-bot`  
**Dashboard**: https://dashboard.render.com/web/srv-d7rtmrv7f7vs73d8shgg  
**Actual repository**: `forricherforpoorerllc-spec/v0-raydium-trading-bot`  
**Status**: **UNCONFIGURED FOR THIS DEVELOPMENT RELEASE — DO NOT DEPLOY/MERGE OR EXECUTE LIVE TRANSACTIONS.**

This document records direct **read-only Render connector** evidence and the exact operator-only changes to check when the source is fully accepted. It is **not** permission to change the live service. The separate `render.yaml` blueprint named `raydium-pump` does **not** identify this deployed service and its cron target must **not** be blindly applied.

## Directly verified Render facts

| Field | Actual result |
| --- | --- |
| Service runtime | Node web service, Ohio region, Starter plan, one instance |
| Source branch and deployment | `main`, automatic deployment triggered by commits |
| Last listed live deploy commit | `4ab80dcd07ea14bc82d0f3941936652c9b1d3ffe` |
| Last listed live deploy ID | `dep-dbb38gjrjlhs73d7o9l0` (October 19, 2026 resume) |
| Current configured build command | `yarn --frozen-lockfile install; npm run build` |
| Current configured start command | `npm run start` |
| Current configured health-check path | **empty** |
| Direct service environment variable **names** returned | `PORT` only; variables in linked environment groups are **not returned** by this API |
| Disk / storage | No attached disk configuration was positively established by the available `get_service` response. **UNKNOWN**, do not claim absent. |
| Recent event history | December 11, 2026 routine infrastructure zero-downtime redeploy; this does not indicate a new application code revision. |
| Latest audited branch | `fix/volume-bot-audit-p0-2026-12-13`; none of the audit commits were deployed. |

## Pre-deployment control checklist — for service owner, not automatic execution

### Actual application build and startup

1. Make sure the **actual service** uses a locked, fail-closed build command. The existing shell command uses `;`, which may run `npm run build` even after `yarn --frozen-lockfile install` exits unsuccessfully. Recommended after owner review: `npm ci --no-audit --no-fund && npm run build`. The *audited development-branch* `package.json` now runs `npm --prefix src ci --omit=dev --no-audit --no-fund && next build`, using the nested lockfile; retain `npm run start`.
2. Add a health-check path of `/api/health` to the real service. It indicates liveness independent of session capacity; it is **not** permission to accept funded transactions without operator checks.
3. Confirm the build installs `src/node_modules/ts-node` and the Solana SDK dependencies in production; the background session child is started by the Next.js application. A web dashboard that renders without its child dependencies is not a functioning bot.
4. Confirm memory utilization, child-count caps and start/stop behavior with the actual one-instance plan. The current code reports `starting` until the child emits its authenticated readiness event and reuses a durable PID fence after restarts.

### Real persistent storage and security

5. Inspect the **actual** Render service's disk attachment under its settings. Attach a persistent disk *before* deploying any revision that can create wallet keys or custody state; choose and record its exact mount point. Run an actual post-restart persistence probe as owner before funded acceptance.
6. Set the following on the **actual service**, via secret environment group or service settings, without posting values in chat: `SESSION_DIR=/data/sessions`, `RECOVERY_DIR=/data/.wallet-recovery`, `USER_SETTINGS_DIR=/data/users` **only if the actual mounted disk path is `/data`**. Otherwise set all three under the actual mount. Journals (`CUSTODY_JOURNAL_DIR`, `TRADE_JOURNAL_DIR`, `SPOT_TRADE_FEE_JOURNAL_DIR`, `JUPITER_SPOT_PERSISTENT_JOURNAL_DIR`) must be on the same persistent storage. They default to subdirectories of `SESSION_DIR` when properly configured.
7. Verify stable `SESSION_AUTH_SECRET` (long randomly generated) and distinct `SESSION_ENCRYPTION_KEY` (64 hex) are provisioned and backed up. **Do not rotate an existing encryption key without recovering and migrating old encrypted wallet files.** Audit historical tracked `src/.env` and rotate any truly exposed signing credentials with custody accounting.
8. Verify `OWNER_TOKEN` and unique `OWNER_CONSOLE_PATH` (12–64 safe characters, not `admin-console`) are set; actual admin API is intentionally **disabled** if `OWNER_TOKEN` is missing. Session identity is signed-anonymous cookies, not a full login. A separate reviewed legacy-identity recovery plan is required before release over older browser sessions.
9. Verify `RPC_URL` and intended backup endpoints are correctly provisioned, HTTPS, and reachable. The unified RPC selection accepts both `RPC_URL_2/3` and `RPC_URL_FALLBACK_1/2`. No keys or endpoints with authentication tokens may be included in public diagnostics.
10. For each feature actually intended to be enabled, verify relevant credentials and opt-ins (e.g. `JUPITER_API_KEY`, `JITO_BLOCK_ENGINE_URL`, `JITO_TIP_LAMPORTS`, `PINATA_JWT`, `PLATFORM_FEE_WALLET`). Provider access/approval and funded acceptance cannot be inferred from variables being present.
11. Keep `AUTO_SWEEP_ENABLED=false` unless independently and expressly approved by the owner. `CRON_SECRET` is required for its separate internal endpoint. The existing unrelated `raydium-pump-auto-sweep` blueprint must not be linked to this live service without a deliberate reconciliation.
12. Run `npm run preflight:release` in the **intended deployment environment**. It does not broadcast, but a green result verifies only formats and fsync operations, **not a real persistent mount**, correct permissions, accessible providers or finalized on-chain receipts.

### Release change control

13. Explicitly authorize an exact audited SHA and a maintenance/rollback plan; `main` commit triggers automatic Render deployment. **No merge** until complete acceptance.
14. Before switch-over, preserve and verify existing wallet recovery material and record the last production SHA, service/environment configuration, current outstanding trade/custody/fee journals and any interrupted child sessions. Never silently discard unresolved signed operations.
15. First validate local production build, API/dashboard smoke, persistence across restart and session status without funds. Funded mainnet/Jito acceptance is a separate, explicit bounded QA authorization. **No developer can guarantee zero network failures or guarantee payouts without sufficient SOL**.
16. Revisit linked Render environment groups and actual persistent disk manually; the read-only connector does not return group members or demonstrate real mount survival. Do **not** interpret direct key-list `[PORT]` as proof that required keys are absent.

## Separation of responsibilities

- **Completed in the development branch:** code-level API contracts and guards, release-preflight script, reproducible nested build, test coverage, source inventory and no-broadcast QA.
- **Owner-controlled but not yet confirmed:** actual disk attachment, secrets / group membership, health-path and build-command change, operational backup/restart verification and explicit deployment decision.
- **Not accepted in scope of this audit:** active strategy-loop changes; Jito-to-direct routing changes; funded fee lifecycle and live mainnet results. These cannot be represented as complete based only on static tests.

**Never merge/deploy this document.** It is a checklist attached to a **draft** branch until the owner approves exactly what should be released.
