# Automatic spot routing — forward integration (QA branch)

## Implemented

Independent, user-approved **one-shot spot trades** in the original bot's CLI
option **5** now compare three execution adapters for each buy or sell:

1. **Direct Raydium CPMM** through the existing `RaydiumSwap` signed SDK path.
2. **Jupiter Order** (`/swap/v2/order` + one signed `/execute`) when
   the actual router is **Metis or DFlow**, with a single owner signer.
3. **Jupiter Build** (`/swap/v2/build`, audited Metis instructions,
   independent v0 assembly, an RPC-fresh blockhash, owner signing, and one
   independent Solana RPC broadcast).

The selected executable route is based on estimated net output in bigint base
units after estimated priority/signature fees, not on a preferred exchange.
The order may change on every new buy/sell request.

## Funded evidence versus integration evidence

- Direct Raydium funded buy/sell: Stance QA Actions 48937416077.
- Metis Order, Metis Build, and DFlow Order: eight **separate** finalized
  SOL/USDC transactions and exact wallet USDC reconciliation in Stance QA
  Actions **48992749826**.
- Integration: the bot's new modules have passed TypeScript compilation, 21
  targeted automated regression cases, and a no-signer live mainnet
  three-adapter quote/transaction-construction check.
- The full post-integration bot has **not** yet submitted a funded transaction
  through the new one-shot CLI. The above funded proofs belong to the QA
  implementation, not an end-to-end funded bot release.

## Safety boundaries

- **No automatic trading loop**: only CLI option 5. No change to
  `startTrading.ts`, `dynamicTrade.ts`, or `sessionRunner.ts`.
- **No production merge or deployment**. Changes are on the QA branch only.
- JupiterZ RFQ and OKX are **not** admitted as executable candidates until
  their wallet signing, program policy, and settlement flows are independently
  funded-verified. They can be returned by unrestricted Order but are rejected
  rather than secretly substituted.
- Order vs Build have distinct send paths; the Build transaction is never
  posted to Order's `/execute`.
- Exactly one signed attempt per approved transaction. Uncertain execution
  halts progress and requires reconciliation of its original signature.
- Finalized on-chain message identity, wallet ownership, token delta, native
  SOL delta and maximum fee are checked before reporting success.
- The shared persistent journal and wallet locks block overlapping executions.
  Historical unresolved Jupiter wallet transactions also block the new CLI.
- Quote approvals expire. If a user takes too long, the CLI obtains a fresh
  quote and asks the owner to approve it again.
- The existing browser `/dashboard/spot` wallet-signing route is a distinct
  Metis wallet-authorized interface and is **not** switched to local-key
  signing. Local signing is never exposed to a browser route.

## Configuration and operation

For the existing bot CLI option 5, configure `RPC_URL` (HTTPS) and
`JUPITER_API_KEY` in the normal bot environment. Provide the absolute path
to an existing 64-byte JSON wallet backup on the bot host; the CLI does not
send the key to Jupiter. The secure journal defaults to a persistent directory
under the operator's home directory, not `/tmp`.

Choose the mint, direction and amount, review the selected route and
estimated output/fee, and type `YES` to authorize the one-time real trade.

**Do not** start a funded test merely by running the CI workflow; integration
CI is intentionally read-only, with no signer and zero broadcasts.

## Known limitations

- Direct Raydium comparison currently supports verified **CPMM** pools,
  not every Raydium AMM or CLMM type.
- Route fee estimates include expected network priority and signature fees,
  but liquidity, slippage, account rent, route availability and exact final
  net value are only authoritative after finalized on-chain settlement.
- Existing wallet-browser Order flow and legacy multiwallet session runners
  are separate execution/custody models; they were not silently migrated.
- Build may reject complex transactions with unreviewed token programs,
  unknown lookup tables, or non-owner ATA setup. Such cases correctly fail
  before signing, instead of bypassing the instruction policy.
