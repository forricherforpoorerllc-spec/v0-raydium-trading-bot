# Stage 2 — Product fee and Terms reconciliation
Reviewed December 17, 2026 | DEVELOPMENT AUDIT ONLY

## Publication status
**Open release blocker.** This document compares source code on the isolated Solana Launch Tools development branch; it is not proof of the live Render fee environment or a replacement for legal review. Do not enable the `MARKETING_PUBLICATION_APPROVED` gate or publish updated legal copy until runtime configuration and owner review agree.

## Code-to-disclosure comparison

| Subject | Development source | Existing public Terms | Action before launch |
| --- | --- | --- | --- |
| Completed buy/sell trades | `src/spotTradeFeePolicy.ts` sets `SPOT_TRADE_FEE_BPS = 50` (0.5%). `src/lapTradeFeeLedger.ts` records fees on finalized swap signatures and settles outstanding charges when funds return. | `app/terms/page.tsx` §3.1 instead describes a 1.5% deduction at every lap redistribution. | Verify effective route/policy in production and correct the legal billing basis, timing, recipient disclosure and examples. |
| Initial SOL distribution | `app/api/wallet/preflight/route.ts` and `app/api/sessions/[id]/wallets/route.ts` read `PLATFORM_FEE_BPS`, default 150 bps (1.5%) on initial requested funding. | §3.1 does not accurately distinguish initial funding from finalized-trade charges. | Check the actual Render environment and funded receipts; reconcile defaults with the fee policy and owner intent. |
| Launch / pool creation | `src/launch/launchPricing.ts` lists base platform fees: Raydium CPMM 0.09 SOL; Raydium AMM V4 0.10 SOL; PumpSwap, Pump.fun, LaunchLab 0.045 SOL each. Optional additional wallets are 0.04 SOL each where supported, up to three; CPMM pool-only excludes them. | §3.2 instead describes 1% of liquidity or dev-buy, minimum 0.01 SOL. | Match API execution, fee transfer receipt and actual customer-visible quote. Separate liquidity principal, network/rent and venue costs. |
| Fee collection and errors | `src/launch/atomicLaunchFee.ts` describes an atomic fee in the same creation transaction or accepted atomic group; source variants should be verified route by route. | §3.2 says the fee is transferred before token creation and can be nonrefundable when the launch subsequently fails. | Verify exact implementation and failure/refund semantics against current tests and production before making claims. |
| Wallets and recovery | Development source has generated-wallet consent and session recovery flows, including `app/dashboard/recover/page.tsx`. | Terms include legacy descriptions of session deletion and recovery responsibility. | Reconcile the approved 12-hour temporary-wallet recovery process, custody/fee recipients and owner access against actual deployed behavior. |
| Brand and contact | Marketing pages use “Solana Launch Tools”; planned domain is `solanalaunchtools.com`. | Terms still say RaydiumPump and `support@raydiumPump.com`. | Verify ownership, legal operator, contact deliverability and domain before updating legally binding identifiers. |

## Additional evidence and cautions

- `docs/TRADING_LAP_50BPS_FEE_2026-12-13.md` describes 0.5% trade fees but also says the historical 1.5% funding surcharge is disabled. Current development funding endpoints still use the configurable 1.5% default. **Treat these as conflicting records, not a verified resolution.**
- The official Pump.fun schedule at https://pump.fun/docs/fees lists venue fees separately and can change independently of this application's platform charges. The PumpSwap SEO page links directly to that reference; do not fold venue charges into a static all-in platform quote.
- The public `/pricing` page explicitly labels its numbers as development configuration, not production-verified prices. Do not convert these into a production offer or structured Product price schema until verified.
- No pricing, fee policy, wallet movement, trading engine, signing or recovery behavior was changed by the marketing sprint.

## Required sign-off
1. Confirm actual installed fee policy and environment with read-only Render configuration and current production version.
2. Reconcile 0.5% finalized-trade fee versus 1.5% distribution fee and legacy policy docs.
3. Verify live venue-specific fee calculations and on-chain recipient/success/failure handling.
4. Approve an updated complete legal Terms version, privacy/custody disclosure, support address and effective date.
5. Run browser checks confirming the user-visible quote and legal copy correspond to verified behavior.

**Owner-facing summary:** The development pricing table is grounded in source. The legal Terms are not yet aligned with that source, so Stage 2 stays open and the publication gate must remain off.

## Owner-approved standalone token-creator pricing — December 17, 2026

- **Classic SPL mint-only creator: 0.10 SOL base platform fee.**
- **Token-2022 mint-only creator: 0.15 SOL base platform fee.**
- Matches J Tools' published **base** creation prices at decision time, not its separately priced add-ons. No new optional feature/authority surcharge has been authorized.
- Development implementation: `src/launch/launchPricing.ts` defines the two fixed mint-only fees. `app/api/launch/route.ts` uses the same rate both for the preflight funding requirement and for the original post-mint fee collection path. The existing independent fee settlement/reconciliation behavior is unchanged; this is not evidence of a new atomic fee guarantee.
- `app/dashboard/create-token/page.tsx` displays the base fee before the user can submit a mint and updates temporary-wallet guidance (approximately 0.15 SOL for classic SPL or 0.20 SOL for Token-2022, including a conservative 0.05 SOL allowance above the platform fee). `app/pricing/page.tsx` uses the same source of truth.
- Raydium CPMM, AMM V4, Pump.fun, PumpSwap, LaunchLab, additional buyer-wallet charges, token management tools and trading fees **remain unchanged**.
- S. Smith GitHub Actions [run #50101288072](https://github.com/sdotsmith060/Solbot-V4/actions/runs/50101288072): **28/28 unit tests**, TypeScript, Next.js production build, **4/4 Chromium tests** for both mint standards and dashboard visual checks, and mobile/desktop fee review screenshots all passed. [No-spend screenshot artifacts](https://github.com/sdotsmith060/Solbot-V4/actions/runs/50101288072/artifacts/17138950605).
- Verified source revision `6b96242b47ba09abb1dc985e02f05841f154f858` on the isolated development branch. There was **no live fee transaction**, main-branch merge, or production deployment.
- **Still a Stage 4 release blocker:** existing Terms are outdated; reconcile legal fee descriptions, actual deployed configuration and fee collection before publication. The marketing `noindex`/unpublished gate remains disabled for launch.
