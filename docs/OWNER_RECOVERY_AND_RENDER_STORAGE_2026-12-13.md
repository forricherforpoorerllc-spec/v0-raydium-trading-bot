# 48-hour session-close recovery — development specification

**Status:** Implemented on the development branch only. Not merged, deployed, funded-tested or activated on Render.

## Two paths, never confused

**Trader-initiated recovery** preserves the existing stop / sweep / close API. The trading child must stop and settle its original transactions before withdrawal. A successful manual sweep records an fsync'd session recovery marker. An active session or a completed manual recovery is NEVER a candidate for automatic payee collection.

**Unattended recovery** begins its 48-hour clock **when the trading session's worker actually exits**, not whenever an individual trading wallet is archived during an active lap. All remaining session wallets are considered: current trading wallets, retired archived wallets, retained holder wallets, and the session-generated admin wallet. An imported external admin wallet is not an automatic payee source.

The session's explicit custody acceptance records the policy version, acceptance time and the designated recovery payee. Historical sessions without verifiable consent are not retroactively enrolled. Session-specific authorized balances can transfer to the separate PLATFORM_RECOVERY_PAYEE_WALLET (not PLATFORM_FEE_WALLET), where they are customer liabilities, not earned fee revenue.

## Interrupted trading

An interrupted session records its own original timestamp and stays transfer-blocked until:
- No real bot PID is present and the exclusive recovery fence has been acquired.
- Pending Jupiter/Raydium/Jito trade receipts and custody receipts are reconciled to final known outcomes.
- Any forward-wallet locks are resolved, and the wallet rotation is complete.
- Session-specific custody authorization is verified and user recovery is not complete.

An internal, non-broadcast reconciliation pass can then promote the original interruption time to a terminal recovery window; it never changes the start time merely by scanning it. Unknown receipts, missing keys, unsupported token transfer extensions, and incomplete rotations are BLOCKED rather than guessed away. The owner console reports exceptions.

## Keys, ledger, idempotency

Wallet keys stay in encrypted, fsynced recovery storage. Public inventory monitoring does not decrypt them. Asset transfer intents are durably journaled before signatures are submitted. Original signature identity is persisted and reconciled; uncertain RPC results must never trigger a new spend with a different transaction signature. Residual principal is recorded in per-session customer SOL and token custody ledgers, distinct from the 0.5% platform fee ledger.

Successful trader manual recovery supersedes the scheduled path. Restarting a legitimate new session clears the previous terminal and manual-recovery markers.

## Deployment prerequisites for the EXISTING Render service

Existing production service: `v0-raydium-trading-bot` (Render service `srv-d7rtmrv7f7vs73d8shgg`, main branch). No persistent disk was shown by the Render API during the audit.

Attach a disk at `/data` to this **existing** service, not a duplicate service. Mount `SESSION_DIR=/data/sessions`, `RECOVERY_DIR=/data/.wallet-recovery`, `USER_SETTINGS_DIR=/data/users`, and all trade/custody/fee journals to that disk. The money-bearing path verifies a distinct live filesystem mount; a writable container folder alone is insufficient.

Configure `SESSION_ENCRYPTION_KEY`, `SESSION_AUTH_SECRET`, `CRON_SECRET`, `OWNER_TOKEN`, `OWNER_CONSOLE_PATH`, `RPC_URL`, and the separately owned `PLATFORM_RECOVERY_PAYEE_WALLET`. The Render template on this branch sets monitoring and authorized-custody switches for use after the disk and secrets are verified. It does **not** configure production simply by existing in GitHub.

A real attached disk and restart survival, production secrets, a funded transaction and return test, complete TypeScript/build and unit tests, and explicit production release are outstanding. **Do not merge, deploy or enable a funded sweep merely because code was committed.**
