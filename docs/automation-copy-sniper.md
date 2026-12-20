# Copy Trader and Raydium CPMM Sniper feature gate

This feature is on `feature/copy-trader-sniper-tools-2026-12-20`. It does not change the relaunch branch. Leave `AUTOMATION_LIVE_ENABLED` unset on production until the bounded funded pilot and restart test pass. The dashboard displays the disabled state rather than silently trading.

## Runtime

The existing production readiness check must pass with a real persistent disk. `SESSION_DIR`, `RECOVERY_DIR`, `PERSISTENT_DATA_MOUNT`, `SESSION_ENCRYPTION_KEY`, `SESSION_AUTH_SECRET`, `PLATFORM_FEE_WALLET`, and a WebSocket-capable `RPC_URL` must be configured. The worker places encrypted session files and fsynced trade claims under `SESSION_DIR`. One Render instance should own that disk and worker. The worker is launched alongside Next only when `AUTOMATION_LIVE_ENABLED=true` and `DRY_RUN` is not true.

The Copy Trader watches one wallet's finalized SOL/token DEX swaps. It checks the source transaction's chain time, caps each buy and the total principal, limits the number of buys, and sells only the proportional token inventory acquired by that copy session. The sniper watches Raydium CPMM program accounts, verifies the creation transaction, SOL pair, vaults, token authorities, reserves and fee configuration, then buys at most 0.005 SOL and attempts one exit after at most 180 seconds. Both paths use the existing 50 bps spot fee settlement and signed transaction journals. Terminal sessions erase the stored encrypted signer; the owner must retain the original recovery key.

An uncertain send, interrupted exit, or unsettled fee locks that funded wallet. A stop request stops new signals; it does not cancel a transaction already submitted or guarantee an exit. Inspect the original receipt, fee journal, inventory and lock before any manual recovery. Never delete a lock merely because a request timed out.

## Evidence and remaining gate

No new funded copy or sniper trade has been made with this feature branch. Unit tests cover signal classification, buy budgets, encrypted storage, no-send gates, buy/exit orchestration and ambiguous-outcome locks. The previous funded source-wallet buy and sell were replayed from finalized mainnet transactions without a signer. The independent GitHub Actions run `50654179773` passed feature tests, replay and a bounded WebSocket feed on the earlier feature commit. The full worker/dashboard change needs a new independent QA run, a real bounded buy and exit with fresh spending authorization, and a restart/stop check on the actual persistent deployment before enabling live trading. These tests do not establish profitability or a first-in-block rank.
