# Deployment handoff — prepared repository, no Render changes

## Exactly which code
Feature branch: `fix/predeploy-functionality-2026-12-15`
Release destination: `release/stage-a-integration-2026-12-15`
The existing Render service remains on `main` and auto-deploys from `main`.
Do not point Render to an untested branch or merge into `main` as an accidental deploy.

## Persistent disk ready when the existing service plan is upgraded
The checked-in `render.yaml` is **reference configuration**. It does **not** attach
a disk to the existing Render service. Upgrade that existing service and attach
one persistent **1 GB** disk mounted at `/data`. Keep a single instance for
this file-backed session architecture.

Paths (all on the same mount):
- `PERSISTENT_DATA_MOUNT=/data`
- `SESSION_DIR=/data/sessions`
- `RECOVERY_DIR=/data/.wallet-recovery`
- `USER_SETTINGS_DIR=/data/users`
- `TRADE_JOURNAL_DIR=/data/sessions/.trade-journal`
- `CUSTODY_JOURNAL_DIR=/data/sessions/.custody-journal`
- `LAP_TRADE_FEE_JOURNAL_DIR=/data/sessions/.lap-trade-fees`
- `SPOT_TRADE_FEE_JOURNAL_DIR=/data/sessions/.spot-trade-fees`
- `JUPITER_SPOT_PERSISTENT_JOURNAL_DIR=/data/sessions/.authorized-spot-journal`

Existing production secrets that **must** stay stable across upgrades/restarts:
`SESSION_ENCRYPTION_KEY`, `SESSION_AUTH_SECRET`, `OWNER_TOKEN`,
`OWNER_CONSOLE_PATH`, `CRON_SECRET`, `RPC_URL`,
`PLATFORM_FEE_WALLET`, `PLATFORM_RECOVERY_PAYEE_WALLET`,
`SWEEP_FUNDER_KEY`; supply `JUPITER_API_KEY` and `PINATA_JWT` as
needed by enabled functionality. Do not copy values into Git.
The recovery payee and earned fee wallet have distinct purposes; preserve the
original 12-hour policy and 0.5%-per-trade ledger and 1.5% initial funding fee.

Operational flags for the already-built recovery monitor:
`RECOVERY_MONITOR_ENABLED=true`,
`TEMPORARY_SESSION_EXPIRY_ENABLED=true`,
`AUTO_SWEEP_ENABLED=true`,
`RECOVERY_CUSTODY_TRANSFERS_ENABLED=true`,
`DRY_RUN=false`.
Only enable money-moving recovery when the persistent disk and recipient
settings are correct and the signed-journal tests pass.

Production `npm start` now runs the existing no-broadcast
`scripts/check-release-readiness.cjs` BEFORE launching Next.js.
It verifies a *distinct actual Linux filesystem mount*, the fee and owner
settings, and fsync-capable journals; it refuses to serve a money-moving
dashboard from an ephemeral container. This is a startup check, not itself
proof that data survives a restart: verify by creating non-secret state,
redeploying/restarting and rereading it after the disk is attached.

## User-facing trade configuration
Default: `SLIPPAGE_MODE=auto`. Jupiter `/order` uses its RTSE default,
`/build` uses documented `slippageBps=rtse`; the direct DEX adapter uses
bounded per-venue estimates that respond to PROVEN finalized slippage rejections.
Optional advanced setting: `SLIPPAGE_MODE=manual`,
`SLIPPAGE_PERCENT=0.1..6`; default numeric is `5`.
Jito is a MANUAL dashboard toggle and remains disabled by default.

## Jito provider constraint
Jupiter's official API documents **/build + forJitoBundle=true** as the
supported builder for a caller-managed Jito bundle. /order pairs with
/execute for Jupiter-managed settlement and cannot be assumed to work in
independently signed and modified Jito bundles, particularly RFQ markets.
The existing router already bundles 1–4 Jupiter Metis Build buys with one tip
and uses Jito-compatible Build for Jito sells. Do not invent a Jito /order
compatibility adapter without original-program funded/validator evidence.
This scope is an explicit limitation, NOT a hidden failure.

## Graduation
The LaunchLab status reader verifies the original curve and a protocol
migration receipt plus program/mint/config identity of the CPMM destination.
The new fallback reads exact live CPMM reserves and real SDK swap quote
before it permits using that destination. A real graduation crank and later
mainnet buy/sell still require a separate integration proof. Never substitute
a different SOL pool when the destination is missing.

## End-to-end proof before live deployment
1. Run all TypeScript, Jest, production build and real local-BPF test cases
   against ONE immutable source SHA in S. Smith Actions.
2. With the upgraded disk attached to the existing service, test creation,
   persist/restart survival, all fee and recovery journals, 12-hour eligibility,
   and status reconstruction without funding.
3. **Only after the operator chooses to fund the test**: use a freshly generated
   isolated wallet stored as an Actions secret; run a deliberately bounded
   GitHub Actions acceptance that verifies launch, trades, router/Jito, fees,
   stop, full custody return, and owner receipts. Do not reveal a secret key in
   chat or commit it.
4. Do not switch the live Render branch before the full funded acceptance and
   branch reconciliation have passed.

## Explicitly deferred by request
Post-launch trading-wallet distribution fee-order adjustment is unchanged in
`app/api/launch/route.ts`. Do not mistake this branch for a fix of that issue.
