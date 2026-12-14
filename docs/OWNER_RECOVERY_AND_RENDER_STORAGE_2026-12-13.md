# Twelve-hour archived-wallet recovery — development specification

**Status:** Code on the development branch only; not merged, deployed, funded-tested or activated on Render.

## Two independent paths

**Trader-initiated sweep:** When the trader stops, the existing stop/sweep/close flow collects funds into the trader's session-admin wallet or their chosen destination. A confirmed manual sweep writes a durable user-recovered marker and blocks later unattended collection for that session. It does not change the rules of trading laps.

**Automatic archive recovery:** Each trading wallet permanently retired by a completed lap rotation receives its own immutable `archivedAt` checkpoint in the session file. Exactly **48 hours after that individual wallet's archival**, the internal scheduler may recover remaining SOL and supported SPL/Token-2022 balances to the separately designated `PLATFORM_RECOVERY_PAYEE_WALLET`. **The trading session can continue running new laps.** The whole session ending does not start or reset any recovery clock.

**Excluded:** currently active trading wallets, retained holder wallets, both session-generated and imported admin wallets, unknown wallets and incomplete lap rotations. The system never reuses an archived trading wallet for later laps. It rechecks retirement, eligibility and destination under a process-wide archive-recovery lock.

**Authorization and accounting:** New sessions explicitly record acceptance of the 48-hour archived-wallet recovery terms, policy version, acceptance time and designated payee. Existing sessions without matching authorization are not retroactively enrolled. Recovered assets remain separately recorded customer property in SOL/token custody journals, not earned platform trading fees. The recovery wallet must not be the platform fee wallet. No automatic user reimbursement occurs.

## Worker safety and uncertain transactions

A live trading process PID does not by itself prevent recovery of *previously archived* wallets after a completed rotation. The recovery endpoint must verify that the wallet is absent from active and holder inventories, that the current rotation is complete, that it has been archived for 48 hours, and that original signatures affecting the archived wallet are finalized. Newer-lap trade receipts belonging to other wallets do not block the archived wallet.

Auto recovery and trader-initiated sweep/close share an exclusive, fsync'd archive-recovery mutex, so they cannot transfer the same wallet concurrently. On crash, unresolved custody transfer signatures are not automatically replaced with newly signed transactions; the original durable journal must be reconciled. An interrupted worker is reconciled without broadcasting before any archived-wallet recovery is allowed.

## Configuration and release prerequisites

Render existing production service: `v0-raydium-trading-bot` (`srv-d7rtmrv7f7vs73d8shgg`), Starter. At the most recent inspection no persistent disk was attached. Attach an actual disk at `/data`; configure `SESSION_DIR=/data/sessions`, `RECOVERY_DIR=/data/.wallet-recovery`, and trade/custody journals under the disk. Recovery refuses funded transfers when the mount cannot be verified.

Use encrypted session storage, separately managed `PLATFORM_RECOVERY_PAYEE_WALLET`, `CRON_SECRET`, `AUTO_SWEEP_ENABLED`, `RECOVERY_CUSTODY_TRANSFERS_ENABLED`, valid RPC/Jito settings, and confirmed transaction fee reserves. Integrated monitoring runs on the existing service and checks approximately every 15 minutes after a successful pass.

**Do not claim production readiness without** a verified mounted disk, build and no-broadcast test results, valid production secrets, interruption/restart verification and a controlled funded acceptance test. This branch has not been deployed.


**December 14 policy correction:** The archived-wallet recovery clock is 48 hours, not 12. Earlier explicit v3 consent remains recognized only after 48 hours; no unconsented session is enrolled. Current v4 consent uses `residual-custody-48h-archived-v4`. Any earlier 12-hour statements in previous deployment records are superseded by this correction.
