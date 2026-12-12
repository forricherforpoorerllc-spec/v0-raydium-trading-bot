# Exchange adapter QA — NOT core bot integration

## Corrected status: 2026-12-12

**The user did not request a one-off spot trading CLI feature.**
That menu entry was an assistant error and has been removed from `src/index.ts`.

The real production-intended bot pipeline is:

- `src/index.ts` selects existing bot sessions and launch operations.
- `src/dynamicTrade.ts` coordinates session laps and wallet custody.
- `src/startTrading.ts` initiates actual token buy/sell activity and Jito phases.
- `src/RaydiumSwap.ts` prepares/signs/submits direct Raydium and Pump trades.
- `src/sessionRunner.ts` runs the existing headless dashboard sessions.

**No forward-router integration was completed within those existing
trading-session functions.** As of this record, their original calls to
`RaydiumSwap.swap` and `RaydiumSwap.buildTx` are unchanged.

## Useful verified components (NOT yet wired into core)

- `src/spotForwardRoutes.ts`: pure three-way, net-fee route selector.
- `src/spotForwardAdapters.ts`: one-wallet standalone Jupiter Order
  Metis/DFlow and Build Metis executable adapters.
- `src/authorizedSpotForward.ts`: separate one-shot orchestration module.
  This must **not** be mistaken for the core bot's trading entrypoint.
- The earlier Raydium direct trading code and its signer remain in
  `src/RaydiumSwap.ts`.

Prior acceptance evidence from Stance GitHub QA:
- Raydium funded buy/sell: run 48937416077.
- Jupiter Order Metis/DFlow and Jupiter Build Metis: eight funded
  transactions with independent finalized chain receipts: run 48992749826.
- New standalone adapter TypeScript and regression/read-only mainnet
  validation: run 48996029316.

These are valuable proofs for transaction construction and receipt validation,
but they do not prove correct end-to-end integration into the actual bot's
session lifecycle, wallet rotations, Jito bundling, or asset recovery.

## Next implementation scope

Inspect real transaction dispatch sites, identify whether each is a normal
user-authorized purchase/sale or a session-specific strategy action, and
integrate only into the appropriate existing execution path with explicit
signer, slippage, accounting, and recovery compatibility tests. Preserve
existing production behavior until that work is reviewed and proven.
Do not introduce another menu option or call this integration finished
on the strength of a standalone spot check.

No production merge/deployment or further funded trades were authorized.
