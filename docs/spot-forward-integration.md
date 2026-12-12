# Verified exchange integrations — December 12, 2026

## Which product entrypoints actually call the funded-tested adapters?

The existing normal trading-session pipeline is still:
`src/sessionRunner.ts → src/dynamicTrade.ts → src/startTrading.ts → src/RaydiumSwap.ts`.
The maker/holder/volume lap execution and Jito bundled buy loop have not
been switched to Jupiter. In particular, passing Jupiter QA scripts cannot be
described as proving Jupiter runs within those legacy loops.

The **explicit user-requested Sell All** operation now has a genuine bridge:

`app/api/sessions/[id]/sell-all → lib/session-manager → sessionRunner → startTrading.sellAllTokens → prepareForwardSpotPlan → executeForwardSpotPlan → executeForwardJupiter`

This path uses the existing real Jupiter Order (Metis/DFlow) and Jupiter Build
(Metis) adapters, with Raydium direct CPMM as another eligible route.
It is **not** an independently invented transaction builder. The quote
selector uses exact raw input units from finalized RPC token accounts.
A selected candidate must pass existing instruction, signer, blockhash and
signed-transaction simulation checks before its only broadcast. Its transaction
identity and exact finalized on-chain receipt are verified by the existing
adapter. No venue switch or fresh submission occurs following an uncertain
forwarded transaction.

When no forward candidate can be prepared *before any signing*, the old
validated AMM/CLMM/CPMM/Pump direct Sell All behavior remains available. It
does not silently retry after a Jupiter execution attempt.

This feature requires an absolute persistent session folder (Render has
`SESSION_DIR=/data/sessions`). The per-wallet forward replay locks live
under `/data/sessions/.authorized-spot-journal` unless an explicitly configured
`JUPITER_SPOT_PERSISTENT_JOURNAL_DIR` is present. The bot's own session
trade journal also contains each signed Jupiter transaction *before* send
and records verified finality/slot. The dashboard headless worker refuses
restart if an independent forwarded wallet lock remains unresolved, even if
a signature status alone appears finalized.

## Mainnet acceptance data — preserved from Stance QA

- Real multi-venue Raydium/Pump swaps: Stance run 48710849508 includes
  eight finalized transactions **inside a workflow that overall failed**.
  Its PumpSwap leg was not confirmed in that run.
- Separate funded PumpSwap roundtrip: run 48712606838.
- Raydium + two-round funding/return: run 48928485430.
- Jupiter Order Metis/DFlow and Jupiter Build Metis: eight funded swaps,
  exact receipts and wallet reconciliation: run 48992749826.
- Jito two-market funded bundles: run 48787400338.
- Finality/crash hardening baseline: Stance run 49020566586 (passing).
- Source acceptance gate for the current integration: the exact
  `actual-bot-application-system-gate.yml` run must be consulted; a queued
  or failing workflow is not proof of acceptance.

## Added zero-broadcast integrated regression cases

- `tests/unit/forward-session-execution.test.ts`: the real Jupiter Build
  signer, simulation, submission and finalized receipt route with mock RPC
  and an actual on-disk bot session signature journal, including no-send
  before durable journal and no-send on failed signed simulation.
- `tests/unit/sell-all-forward-routing.test.ts`: the actual
  `sellAllTokens` entrypoint chooses the forward execution path with exact
  token units, retains direct DEX when there was no executable forward quote,
  and refuses to fall back after an ambiguous forwarded outcome.
- `tests/unit/forward-wallet-restart-gate.test.ts`: actual persistent
  forward locks block resumed wallet trading and cannot be auto-deleted.

## What this does NOT yet prove

A full new mainnet Sell All transaction through the deployed dashboard and
the present integration branch has not been performed. Production `main`
is not merged or deployed. The Jito buy bundling path does not use Jupiter
Build, and the normal multiwallet automated buy/sell loop still uses the
existing Raydium/Pump signed transport. The existing standalone Jupiter spot
UI is a separate external-wallet implementation.

Do not turn a green no-broadcast workflow into a mainnet acceptance claim.
Do not trigger real spending or merge to the Render-tracked `main` branch
without explicit owner authorization. Never use successful trade receipts to
justify skipping persistent custody reconciliation or resumed-worker fencing.
