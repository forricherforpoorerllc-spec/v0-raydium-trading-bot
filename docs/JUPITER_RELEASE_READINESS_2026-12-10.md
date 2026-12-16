# Jupiter Standalone Swap — Release Readiness (December 10, 2026)

**Status: code tested in isolation; NOT activated or deployed. No live trade broadcast.**
This is a user-authorized one-wallet spot swap feature and is not connected to
multiwallet volume, synthetic holder, or scheduled trading strategies.

## Current environment (read-only audit)

- Source: `forricherforpoorerllc-spec/v0-raydium-trading-bot`.
- Draft PR: https://github.com/forricherforpoorerllc-spec/v0-raydium-trading-bot/pull/1
- Development source **tested commit**: `65d92b7b837dfc3eba99b20e7170eaa4a204126f`.
- Render: `v0-raydium-trading-bot` Starter web service, 1 instance, deploys
  automatically from **main**, not the development branch.
- Render latest live deploy, inspected December 10: `4ab80dcd07ea14bc82d0f3941936652c9b1d3ffe`
  (source commit from May 4, 2026); resumed October 19, 2026.
- Render's direct service environment-key listing exposes only `PORT`. This
  listing does **not** include keys inherited from linked environment groups;
  do not infer that any named secret is absent or present there.
- **An attached persistent disk has not been verified.** Never substitute
  the service's default ephemeral filesystem for the wallet journal.
- Zero production changes were made by this acceptance work.

## Final verified tests for the current code

- **524/524 Jest tests passed, 44/44 suites; 173/173 Jupiter-focused tests.**
  https://github.com/gamblerspassion/Real_Solana_Volume_Bot/actions/runs/48649766595
- **Chromium 3/3 passed.** Genuine Ed25519 signing with a mocked injected wallet;
  verifies simulated finalized UI, execution-disabled UI, and unknown-outcome
  recovery **across page reload**, with no duplicate submission.
  https://github.com/gamblerspassion/Real_Solana_Volume_Bot/actions/runs/48649781507
- Full Next production build passed with execution explicitly disabled:
  https://github.com/gamblerspassion/Real_Solana_Volume_Bot/actions/runs/48649773871
- Real mainnet Jupiter Metis `/order` and `simulateTransaction` buy/sell
  passed using publicly verifiable unsigned test fixtures and the hard priority
  fee cap. **No private keys, signatures or broadcasts.**
  https://github.com/gamblerspassion/Real_Solana_Volume_Bot/actions/runs/48649791204

All test workflows pin and verify the source commit above. Workflow evidence
is stronger than unrun tests, but does not prove that a funded, wallet-approved
trade has finalized in production.

## Mandatory production prerequisites

1. **Explicit release approval and separate funded live acceptance.** Before
   enabling trades, an owner must independently approve the deployment,
   configure a wallet they control, and consent to each actual swap in their
   wallet. Never use another person's secret key or an existing test wallet.
2. **Durable journal.** In Render dashboard, attach a persistent disk to the
   paid web service and verify its actual mount path and persistence across
   a restart. Render documents that only files under the mount path survive.
   Example: mount `/var/data`, set
   `JUPITER_SPOT_PERSISTENT_JOURNAL_DIR=/var/data/jupiter-spot`.
   Do not set that directory to a merely writable path on an ephemeral image.
   The journal uses exclusive wallet locks plus file and directory fsync.
3. **Server-only configuration.** Set verified `JUPITER_API_KEY`, an
   authenticated HTTPS mainnet `RPC_URL` with archival transaction queries,
   and a unique unpredictable 32+ character
   `JUPITER_SPOT_PERMIT_SECRET` stable across restarts. No `NEXT_PUBLIC_`
   prefix; do not commit the values. Check linked environment groups as well.
4. Keep `JUPITER_SPOT_EXECUTION_ENABLED` **absent or `false`** during
   preparation, review, application build and deploy inspection.
   Setting `true` is a **separate** operational release decision after
   storage and test evidence are accepted.
5. Verify `/api/spot/capabilities` returns `enabled:false` when disabled.
   No real wallet signing or `/execute` should occur when disabled. After
   operator activation, check that its state reflects real infrastructure
   readiness rather than merely the existence of environment-variable names.
6. Single-writer persistence is mandatory. Render disk-backed services are
   limited to a single instance and disk attachment changes deploy behavior.
   Do not change to multiple isolated containers without redesigning the
   journal around a transactional shared database.

Official Render guidance: https://render.com/docs/disks

## Crash and uncertain-outcome runbook

- The browser stores ONLY the public prepared order, server-issued HMAC permit,
  wallet public key and original transaction signature in `localStorage`.
  Private keys and signed transaction bytes are **not** persisted there.
  It automatically resumes read-only settlement polling on page reload.
- Every `/execute` call is preceded by a crash-durable, wallet-exclusive
  signature record. Never resend a transaction simply because the browser
  times out, an RPC returns no status, the provider reports failure, or the
  process restarts.
- Check the **original** signature through the server read-only
  `/api/spot/status` endpoint with the original order and permit. The status
  permit has a 7-day read-only recovery window, beyond which an operator must
  independently reconcile the original chain signature.
- When independent finalized receipt verification succeeds, journal state
  becomes terminal. A restart that occurred after the terminal journal write
  but before lock unlink can be healed idempotently: read-only status removes
  the stale lock **only if the stored lock signature matches that exact
  finalized transaction**. Tests verify it never removes another lock.
- A `prepared`, `submitted`, or `unknown` journal entry remains locked,
  even when its original blockhash expires. Lack of RPC data does not prove
  the transaction never executed. Never manually remove such a wallet lock
  without independently resolving the original signature and reviewing
  the complete persistent journal.
- If the journal file is missing but the wallet lock exists (e.g., disk write
  failure between the two fsynced creates), keep execution blocked and perform
  operator forensics; do not auto-delete the lock.
- If the browser cannot verify status, stop automatic polling and retain the
  original record for explicit follow-up. Status polling never signs or
  broadcasts any transaction.

## Known scope limits

- **Jupiter Metis only**, single wallet signer, v0 transaction, no RFQ
  cosigning. Jupiter automatically selects the supported underlying DEX;
  direct Raydium/Pump adapters are retained, but are **not** part of a
  price-comparable cross-adapter execution optimizer.
- SOL buys are capped at 5 SOL, slippage is 100 bps, the upstream Jupiter
  managed priority fee is capped at 50,000 lamports and the independently
  decoded instruction fee budget is capped to the same amount.
- Only approved top-level program instructions are allowed. This does **not**
  constitute a proof against all internal program CPIs or unknown token
  behaviours. Funded mainnet sign/execute/finalize acceptance has not been
  performed and remains a hard prerequisite for claiming live readiness.
