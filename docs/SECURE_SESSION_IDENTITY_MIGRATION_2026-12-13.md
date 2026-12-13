# Secure session-identity migration and release gate — 2026-12-13

**Release state:** NOT APPROVED FOR PRODUCTION. This branch changes how existing session cookies are authenticated. Do not merge to `main` or deploy without the migration checks below.

## Why this change exists

Before this branch, `lib/user.ts` trusted a caller-chosen raw `uid` cookie. Funds-sensitive session APIs and SSE authorization relied on that value. The global SSE stream also checked `event.sessionId` even though the worker publishes `event.data.sessionId`.

This branch:
- signs each session cookie with HMAC-SHA256, validates at the actual API authorization boundary, and expires it after 30 days (rolling renewal);
- refuses to treat an unsigned legacy ID as ordinary session authentication;
- requires an existing recovery record before exchanging the original high-entropy recovery code for a signed cookie;
- rejects cross-site mutation of sensitive account, wallet and session endpoints;
- checks ownership on every global and scoped SSE event, rejecting missing IDs by default.

## Required configuration (not provided in source control)

Provision **`SESSION_AUTH_SECRET`** securely on the *actual* Render service and every instance that handles session requests, with at least 32 bytes of cryptographically random entropy. This must be independent of `SESSION_ENCRYPTION_KEY` and `OWNER_TOKEN`. Never generate a new value on each deploy. Never store it in Git or browser/local storage.

Do not enable session operations if the secret is missing, inconsistent across workers, or lost. Back up the secret through the existing secure credential-control process.

The Render service tracked by the audit is `v0-raydium-trading-bot`, automatically deploying from `main`. `render.yaml` names a different service. Inspect the actual service and its environment groups, mounts, disk and child process *before* merging.

## Existing-session migration (must happen before cutover)

An unsigned legacy cookie is **not automatically upgraded**, even if its 32-character value matches a stored session ID owner. Automatic upgrade would preserve the original impersonation defect.

1. Preserve and back up the exact `SESSION_DIR`, `RECOVERY_DIR`, `USER_SETTINGS_DIR`, trade/custody/fee journals and encryption material. Confirm restored ownership metadata and wallet addresses.
2. Inventory users with live or recoverable sessions. Notify operators that legacy recovery codes are needed to claim existing identities. The original legacy code is the 32-character random `uid`; do not publish it or put it in logs/tickets.
3. Provision and independently verify `SESSION_AUTH_SECRET`, including continuity across restart. Verify both Edge middleware and Node session APIs sign/verify identically.
4. Test one new anonymous browser and one explicitly authorized **test-only** legacy identity by `POST /api/recover` with its existing code. Confirm the response sets a `v1` cookie and the same identity is returned on subsequent `GET /api/recover`.
5. Confirm an arbitrary forged cookie, cross-account signed cookie, old raw cookie, invalid code, cross-site mutation and global SSE never expose another user's sessions or wallet management endpoints.
6. For any legacy identity without a securely retained recovery code, stop the rollout until a separately approved, authenticated ownership migration exists. **Do not reassign session records or wallet keys automatically.**
7. Reverify access after restart and restore; confirm wallet keys stay encrypted and ownership metadata remains identical.
8. Require the full release gate and owner approval before production cutover. Roll back application code without discarding journals or wallet recovery files if any invariant fails.

## Outstanding before release

- Authentication remains anonymous signed bearer sessions, **not full account login with revocation**. Define the final login/revocation and ownership-recovery policy prior to release acceptance.
- Browser / CI acceptance is still required: test HMAC parity in Edge + Node and the full recovery UX with saved original identities.
- The audit's separate defects in fee receipts, startup readiness, preflight, persistent metrics, worker/deploy parity, Render mounts and secrets are not resolved by this security patch.
- Existing repository history may contain `src/.env`; inspect history offline and rotate exposed active secrets. Do not paste secrets into issues, comments or logs.
- Production change control must explicitly account for Render's automatic deployment from `main`.
