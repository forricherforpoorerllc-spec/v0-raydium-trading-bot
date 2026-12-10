# Standalone Jupiter Spot — Phase 1 operational and proof record

Status: **independent, unreleased, OFF by default.** Draft PR #1 is not a production deployment. This flow is explicitly separate from multiwallet volume, holder, or scheduled trading strategies.

## Exact capability

The user chooses a token, buy or sell and amount. The app requests an exact SPL/Token-2022 decimal quote and then a Jupiter Swap V2 single-signer **Metis** order (Jupiter picks the underlying supported DEX automatically; unsupported RFQ/co-signer routers excluded). Only a permitted Jupiter v0 transaction with narrowly scoped top-level instructions and explicit spend/fee bounds is eligible. The wallet must independently approve and sign each exact message.

The signing key stays inside the wallet extension. The API receives only the signed serialized message and its authenticated HMAC permit. Before any Jupiter /execute POST, the server rechecks original message, Ed25519 signature, block height/order age, instruction allowlist and an RPC `simulateTransaction` with `sigVerify:true` and the original blockhash preserved.

A fsynced persistent, wallet-exclusive journal entry is created **before** the one-time /execute HTTP request. A success/failure/timeout from Jupiter is **not** finality; the server reconciles the *original* signature and exact original v0 message against an independently finalized Solana receipt with actual owned token/SOL delta limits. Unknown submission outcomes remain locked across restarts; the UI never automatically retries.

## Server-side configuration (never expose secrets to the browser)

- `JUPITER_SPOT_EXECUTION_ENABLED`: defaults to OFF; requires literal `true` to enable user-authorized execution. When off, quote preview remains available.
- `JUPITER_API_KEY`: your real Jupiter API key, server-side only. Do not place in any `NEXT_PUBLIC_*` variable.
- `RPC_URL`: reliable authenticated HTTPS Solana **mainnet** RPC for signed simulation, account lookups and finalized history. Do not rely on a rate-limited public RPC for live funds.
- `JUPITER_SPOT_PERMIT_SECRET`: independently generated 32+ character unpredictable server-side secret for HMAC. Must be stable across restarts and across all instances; never commit it.
- `JUPITER_SPOT_PERSISTENT_JOURNAL_DIR`: absolute path to persistent storage **outside /tmp**, for example an attached service disk. If there is no crash-durable, correctly fsynced, single-writer shared filesystem, trading **must remain disabled**. Serverless ephemeral storage does not meet this requirement.
- `JUPITER_SPOT_EXECUTION_ENABLED=false` or absent for local/UI QA or any deployment lacking the preceding requirements.

This implementation relies on atomic exclusive-file creation and directory fsync for mutual exclusion; deploy it only where **all** instances share one durable filesystem with those guarantees. Do not use parallel isolated file systems, eventually consistent mounts or multiple independent containers. A persistent lock after a crash is intentional, **not** evidence of a failed trade. Do not remove a lock because the network timed out; reconcile the originally recorded signature first.

## Safety limits and known limitations

- Buy: SOL -> supported token, max preview/execution input **5 SOL**, transaction quoted slippage 100 bps, quoted fee cap 200 bps, maximum net SOL debit includes a 0.015 SOL reserve above input.
- Sell: token -> SOL. Input is exact on-chain token base units; minimum realized net SOL output must exceed the 1%-below-quoted minimum. The output floor is the actual wallet's net SOL receipt, including transaction fee.
- Only one wallet signer, Jupiter Metis v0, explicit program allowlist, WSOL ATA wrapping and closing; any unsupported instruction, router, lookup-table error, or missing settlement metadata fails closed. A top-level allowlist is a restrictive boundary, **not** a guarantee about program CPIs or token price behaviour.
- **Priority-fee guard:** `/order` requests `priorityFeeLamports=50000&broadcastFeeType=maxCap` (supported by official Jupiter API), and the independent decoded instruction auditor calculates the effective compute-unit budget and refuses total priority fees above **50,000 lamports (0.00005 SOL)**. An order with a larger fee fails closed rather than silently raising the cap. The cap can prevent a trade when priority fees are unusually high.
- Metis routing does **not** imply a separate direct Raydium/Pump adapter quote was price-compared. That is a separate routing phase.
- Phantom or Solflare compatible injected wallets with `signTransaction(VersionedTransaction)` are supported; user must consent separately for every order.
- HMAC status lookup valid for at most 7 days after original issuance; original signature must be retained independently for manual operations.
- The existing /dashboard/spot preview remains usable without wallet and execution feature flag.

## Exact reproducible evidence (2026-12-10 UTC)

**Offline regression:** source commit `1bfddbbf2b158376cbaacd9d1cffe52779ebc345` pinned to the diagnostics Actions branch. The full repo compiled via source + root TypeScript and passed **44 Jest suites, 513 assertions**, including **11 Jupiter-related suites / 162 assertions**. GitHub: https://github.com/gamblerspassion/Real_Solana_Volume_Bot/actions/runs/48644752701 .

**Independent real-mainnet read-only acceptance:** Jupiter Metis built a real 650-byte v0 order, 7 reviewed top-level instructions and exactly one signer. Real Solana RPC `simulateTransaction` returned `err:null`, consumed 106,943 CUs on slot 479940543. No keys or broadcasts. The USDC fixture had no suitable indexed public-holder wallet, so that scenario remains unverified. GitHub: https://github.com/gamblerspassion/Real_Solana_Volume_Bot/actions/runs/48644800404 .

**Next.js production compilation:** diagnostic Actions pinned `1bfdd...`, feature flag disabled; build runner https://github.com/gamblerspassion/Real_Solana_Volume_Bot/actions/runs/48645092236 .

**Browser wallet integration:** 3/3 Chromium tests passed for a fake injected wallet with genuine Ed25519 signing, settlement UI, disabled flag and no automatic retry on ambiguous response. Jupiter HTTP and chain settlement are mocked in this test, **not a live execution proof**. GitHub: https://github.com/gamblerspassion/Real_Solana_Volume_Bot/actions/runs/48646461539 .

## Release and completion gates

- [x] Existing source/root typecheck, full offline Jest and Next production compilation on pinned code.
- [x] Independently verified real unsigned mainnet Jupiter Metis order instruction audit and RPC simulation.
- [x] Real signed-message cryptographic verification plus mocked buy/sell /execute and finalized receipt recovery tests.
- [x] Browser Playwright wallet flow passed on a pinned implementation of the released browser UI; final backend fee-cap changes are separately verified in the pinned offline tests.
- [ ] A real owner-approved funded transaction and independently finalized on-chain receipt must pass before stating that the **live** trade pipeline is proven. Do not use someone else's private key or broadcast a trade without explicit wallet consent.
- [ ] Persistent storage and RPC/Jupiter API infrastructure must be reviewed before operator enables the feature flag.
- [ ] Draft PR remains **unmerged**, no production Render deployment authorized.

No automation should be configured to turn on this flag or retry an unresolved signature.
