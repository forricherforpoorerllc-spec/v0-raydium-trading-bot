# Mainnet live DEX evidence recovered from a FAILED GitHub Action (2026-12-11)

**Source:** [QA GitHub Action run 48710849508](https://github.com/stancemarketingllc-del/1/actions/runs/48710849508), job `149733472032`. **Overall job failed**, because the fifth PumpSwap purchase was not confirmed. **Do not mark the entire five-venue workflow as passed.** However, its actual log records eight finalized transactions in the first four venues, each with distinct successful `LIVE_DIRECT_FINALIZED` receipts and `LIVE_DIRECT_PAIR_PASSED`. They used `RaydiumSwap.swap('buy'/'sell',...)` from the pinned bot source; current development has the `RaydiumSwap` adapter.

| Venue | Direction | Finalized slot | Mainnet transaction signature | Owner token delta (base units) | Owner SOL delta (lamports) |
|---|---|---:|---|---:|---:|
| Raydium CPMM | buy | 480062273 | `2EM8RXyeZgshMWtdVDcEtNfGfEQK1XZw28SEZNQotj7bw4iSEEXWF2XgUE7WwK5L2XPLPQiGfDtazfqcEhgCbWqx` | 49767 | -1035000 |
| Raydium CPMM | sell | 480062284 | `2okGs8eAHrSkoQ7pPuKq66ZeHLmLBnMDd5tjubW9t2w6JNvQtSATbxBYi7oHKLDDXzkLXzrS5gfvZFYo5LxUdSA3` | -49767 | 958988 |
| Raydium AMM v4 | buy | 480062305 | `5thLsPf6jF89UZLSE64GqktG6FtzT7L4GcdGsYpXuep2NbTDVc7GSXLaAJd1yyPY3MYut54XBwfJ7jM1qe2HBGip` | 49888 | -1035000 |
| Raydium AMM v4 | sell | 480062321 | `5MfJ5ns1VqJZW5KxMbEQCYDwmRrBmAmDB7fBnspPrqYyQx53PT4aEVzZW1qc9KcTZ87skNjK6E3MMC9eit9XL3f6` | -49888 | 959985 |
| Raydium CLMM | buy | 480062341 | `2ctEPp2dgk7VDbNWKNMZLK7n1LVAWBcAzm5xs3KxZ7rDhjzsSHYcGPbQMiJvSxUZfKjWezjgGdA3Qn5c3diphdU7` | 3104038378 | -1789475 |
| Raydium CLMM | sell | 480062349 | `49PuKLeXeHthUyPP2s7M5DHTSPYeqB8PKPfKaTiMy3VKkgfrJxihCHTaSvTkfHBnmwTizg3dg1XQATzEx7HxMJYA` | -3104038378 | 960006 |
| Pump.fun curve | buy | 480062361 | `5KcSeFHBkVdXhbRbTV2FWKbvvGgzTadzsCMbNbpNC3JNu39x3XuhqwTezLwPD2vcX5dBSpohsFUc46gZ8bxWw4EH` | 7136088281 | -2504724 |
| Pump.fun curve | sell | 480062381 | `41CZBSksc4GjvRkGn5Rk3sQr3ynFDHCC8n9cQu2ZWJXbm2z6CjUw6dbJRLt8D7uFLhhDULMEZZuLs6nZYZnYJAVn` | -7136088281 | 1071439 |

The fifth PumpSwap buy produced **`SWAP_OUTCOME_UNKNOWN`** with signed signature `qSvpkZt8s1a65beccg9o2uDFhzXFQgr1v3QBzJASBWZRrqgpX2pChexUdXXV8ZVGf4Em2k1rBeR34FrVyWnFKwj`; **not confirmed by this run**. No sell followed. It is **not a passing trade** in this workflow.

**Independently:** [QA run 48712606838](https://github.com/stancemarketingllc-del/1/actions/runs/48712606838) executed a successful **real PumpSwap buy and sell** with finalized receipt checks. This establishes live acceptance for PumpSwap separately, not within the five-venue job.

Earlier failed run [48706710611](https://github.com/stancemarketingllc-del/1/actions/runs/48706710611) itself finalized a Raydium CPMM **buy**: signature `2B2S3Dr3JiTUvrW79K1aE2YpVYJY9oMxbhpzsf7MuZzEnTNRiz4h1mKuZu5GfxyVWz6dmx2cuicbyBz733eDh35u`, slot 480052886, but its sell was not confirmed; do not count it as a successful round trip. Other early five-venue failures were pre-execution setup issues (`NOT_SOLANA_MAINNET`, missing `RaydiumSwap` module).

## What these receipts prove and do not prove

- **Prove:** at those historical pinned source commits, mainnet signed execution and finalized balance-reconciled buy and sell on four venues using the actual bot `RaydiumSwap` adapter; a later **separate** PumpSwap pair also succeeded.
- **Do not prove:** current deployment enables all venues on every customer-facing page, a complete dashboard wallet workflow was funded through each path, or current branch was independently retested live.
- **Integrated source:** `src/RaydiumSwap.ts` handles AMM/CLMM/CPMM and PumpSwap; `src/pumpCurveDirect.ts`, `src/pumpMarketValidation.ts`, `src/pumpPortalSafety.ts`, and `src/tradeJournal.ts` implement Pump venue validation and signed submission. Preserve their passing regression coverage; do not replace them with mock-only ad hoc scripts.
