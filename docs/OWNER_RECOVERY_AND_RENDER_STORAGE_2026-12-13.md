# Platform-owner console, 48-hour archived-fund review, and low-cost Render persistence

**Date:** 2026-12-13  
**Status:** Safe control-plane development complete for review; NO automatic platform-payee transfer enabled.  
**Scope:** Preserve original bot/session dashboard and existing trading strategies. No strategy or router changes. No live network submissions or Render updates.

## Roles must not be confused

- **Platform owner:** the existing private /admin-console UI (internally named for compatibility) is protected by a separate OWNER_TOKEN and hidden OWNER_CONSOLE_PATH. Its visible title is now "Owner Console". /api/admin/* names are internal and are **not** the temporary customer's session administrator wallet.
- **Temporary session user:** uses the regular dashboard, signed anonymous session cookie, and owner-checked session APIs. The user's session-admin wallet is part of that user's custody.
- **Payee wallet:** PLATFORM_FEE_WALLET is for **earned/authorized platform fees**, not automatically the beneficial owner of outstanding customer balances.

## Existing 48-hour implementation correction

The old scheduled /api/internal/auto-sweep code uses an archived-wallet check but previously started its 48-hour clock from the wallet *createdAt* field. A wallet created days earlier could be swept within minutes of archival. That was wrong.

- `lib/owner-recovery-review.ts` assesses review using the **persisted `archivedAt` timestamp**.
- `lib/auto-sweep-guards.ts` now requires the same verified 48-hour archival threshold for any existing eligible scheduled recovery.
- The owner console exposes that read-only review status via the existing owner-authenticated `/api/admin/wallets` route: not applicable, active/interrupted, not archived, archive time unverified, waiting 48 hours, or review due.
- Records without a reliable archive time fail closed. An active or interrupted session is never considered ready for unattended recovery.
- This review status authorizes **no transfer**. It does not establish abandonment, relinquishment of property, or platform entitlement.

## The financial-custody decision still to be resolved

The owner requested that residual balances be moved to their payee wallet after 48 hours, with customer payments only after direct discussion. That is **not the same thing as automatic platform revenue collection**. If a customer agrees that the operator may custody residual assets on their behalf, an owner-controlled segregated, auditable custody account can potentially hold those assets, but it should not be mixed with earned platform fees. There must be verified legal/contractual authorization, customer notice/retention, an owner-level audit trail, and a funds-owed ledger before any scheduled transfer of customer-owned funds is enabled.

**Current implementation:** the scheduled auto-sweep still transfers recoverable SOL to the original session-admin wallet when explicitly enabled. `AUTO_SWEEP_ENABLED` remains default-off, and no code has redirected those funds to PLATFORM_FEE_WALLET. There are no automatic transfers to users from the new owner review UI. No new fee or revenue is recorded when a wallet becomes 48 hours old.

A future **authorized custody holding** flow must independently prove: exact source owner, signed user authorization if required, verified recipient custody address, fee versus customer principal accounting, no active or interrupted strategy/child, finality of all original swap/custody signatures, wallet holding/ATA status, sufficient fees, immutable idempotent operation ID, no double debits, no accidental token burning, and explicit user disbursement approval. Do not treat age as any of these proofs.

## Render disk: simplest and lowest-code-change option

Render currently bills persistent SSD disks at **$0.25 per GB-month**, according to https://render.com/pricing . Paid services can add a disk under their actual service settings (https://render.com/docs/disks).

For the existing Starter service, a **1 GB disk is approximately $0.25/month extra**, provided Render currently permits selecting that smallest size. Mount under a **confirmed** runtime path such as /data; route SESSION_DIR, RECOVERY_DIR and USER_SETTINGS_DIR and all custody/trade/fee journals to that exact mount. The disk is only accessible at runtime and only to one service instance. Attaching it causes a deploy and disables zero-downtime deploys.

**Owner action, not executed here:** attach disk on the existing Render service only when explicitly ready to deploy; retain current main branch and backups; verify real disk attachment, safe migration of old keys and journals, post-restart data survival, rotation encryption compatibility, and re-read original transaction signatures. Never assume render.yaml named raydium-pump configures the existing v0-raydium-trading-bot service. Do not create an extra worker or cron service just to get storage.

## Verification and open items

- Added unit tests: `tests/unit/owner-recovery-review.test.ts` and `tests/unit/owner-wallet-api-review.test.ts`. The existing scheduled sweep tests were revised to assert timing from archival, not creation date.
- Existing user dashboard resume now remains **starting** until child readiness; no false running status.
- QA is run against an immutable bot development-branch SHA through the existing Stance GitHub Actions no-broadcast runner. A green run does not prove funded custody operations, entitlement decisions, Render data durability or live RPC availability.
- **Still open:** separate customer-residual custody authorization and accounting, production disk attachment and backups, customer funds/refund process, funded acceptance with owner authorization, and strategy-linked execution work in the current draft PR.
- **Never** conflate the user's session-admin wallet with the platform-owner role or with the PLATFORM_FEE_WALLET.

No branch merge, production deploy, scheduled sweep activation, owner secret change or funded transfer is authorized by this document.
