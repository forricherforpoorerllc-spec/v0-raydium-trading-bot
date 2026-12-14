# Trading lap platform fee — 50 basis points (0.5%)

**Scope:** Existing volume/maker/holder lap buy and sell transactions executed by the unified Jupiter/direct-DEX router, including grouped Jito buys. No extra trading page or single-trade workflow is introduced.

## Exact charge and timing

Each independently verified finalized BUY accrues 0.5% of its SOL input.
Each independently verified finalized SELL accrues 0.5% of gross realized SOL output (finalized SOL credit + swap network fee, following the original receipt policy).
Arithmetic uses integer lamports and round-up to the nearest indivisible lamport.

A failed/unfinalized swap, wallet funding or redistribution, automatic archived-wallet recovery, or manual recovery is not a new billable trade. The historical 1.5% funding/close/sweep surcharge is disabled.

**Billing:** While the lap is trading, each finalized swap's signature creates exactly one durable, immutable 50-bps obligation in `LAP_TRADE_FEE_JOURNAL_DIR`. The bot does not send an extra payment on every swap. At the end-of-lap wallet-to-temporary-admin SOL return, the accumulated obligation is paid with a second instruction in the **same signed transaction**: NET proceeds to the trader's session-admin wallet and earned 0.5% fees to the existing `PLATFORM_FEE_WALLET`.

The original atomic custody journal gives an operation ID and immutable original signed transaction. On an RPC timeout or restart the bot reads/reconciles THAT original signature, never signs a replacement payment. It does not resume the next lap with unresolved fee obligations. Actual confirmed payments, not quotes or uncollected accruals, count toward owner analytics.

## Single wallet balance and automatic buying threshold

The dashboard continues to show exactly one `wallet.balance` SOL number. The
existing wallet-balance API reports on-chain SOL **minus accrued unpaid 0.5%
trade fees** (never less than zero). It does not add any extra balance columns,
fee badges, prepayment requests, or trading controls.

For BUY planning in every ordinary volume/maker/holder lap and grouped Jito buy
phase, the bot uses that same fee-net balance minus its normal network/ATA
allowance and the *new* purchase's 50bps fee. If the budget falls below the
minimum economically executable buy, only that wallet skips further buys.
Existing sells remain enabled when their normal on-chain network costs can be
funded without consuming accrued fees; unverified or unfunded fees remain
durable liabilities. The unified trade router rechecks amounts before signing.

This is fee protection, not an extra deposit: it never moves funds merely to
hold a reserve, never takes a second 1.5% funding fee, and never labels accrued
fees as platform revenue until their real receipt is verified.

## Manual sweep, Close, and archived wallet fallback

Trader manual Sweep and Close also settle any outstanding 0.5% obligation atomically when returning SOL. They do not add another fee based on recovered capital.

An archived trading wallet that remains uncollected for 12 hours is eligible for the separate, consent-bound residual-custody recovery process. If that wallet contains an unpaid finalized trade fee, the recovery route uses one separately signed and journaled two-recipient transfer: residual principal to the configured recovery *custody* wallet, accrued trade fee to the platform *fee* wallet. The source archived wallet pays the network transaction fee. This is neither another trading fee nor an unconditional reclassification of customer property.

The owner-only manual rescue route refuses to bypass an unsettled fee payout.

## Durable storage and actual readiness

`LAP_TRADE_FEE_JOURNAL_DIR` defaults to `SESSION_DIR/.lap-trade-fees`. Production must use an actual mounted persistent filesystem along with the trade and custody journals. The session manager and readiness checks reject missing/unverified storage. Never depend on volatile container disks for money-bearing private keys or transaction identities.

**Status as of December 13, 2026:** Committed on `fix/volume-bot-audit-p0-2026-12-13`; NOT merged or deployed. The newly written no-broadcast regression tests have NOT yet been executed successfully because GitHub Actions jobs fail before reporting steps or logs. Production Render still lacks an attached persistent disk. Funded acceptance, signature inspection and restart recovery remain required before activation.
