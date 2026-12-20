# Solana Launch Tools relaunch gate — December 20, 2026

Release branch: `release/solana-launch-tools-relaunch-2026-12-19`  
Target domain: `SolanaLaunchTools.com` (purchase and DNS ownership not yet verified)  
Operator/contact supplied by owner: Underdog Local INC, underdoglocalinc@gmail.com

This is a preparation branch. Do not merge it to `main` or point Render at it until the open gates below are verified. The existing Render service auto-deploys `main`.

## Branch reconciliation

- The SEO/free-tools head is the first parent of the release merge; Stage A integration is its second parent. The ten Stage A-only LaunchLab safeguards, unit tests, and read-only/local-validator QA files were carried into the merge tree. The three QA scripts contain no mainnet transaction submission.
- The `main`-only AMM V4 worker was reviewed against this branch: its 269 lines are carried forward here with the updated 180,000,000-lamport two-buyer fee assertion (formerly 90,000,000) and additional creator LP withdrawal checks. The `main`-only CPMM manual mainnet workflow checks out a pinned older commit and can spend real SOL when explicitly dispatched; it is deliberately not part of this no-broadcast release branch. Do not use it as a release gate. Production branch integration still needs its normal PR review and CI before cutover.
- The old PR #10 is a draft against the SEO development branch. This release branch is separate.

## Release checks

| Gate | Current evidence and required finish |
| --- | --- |
| Domain and SEO | The canonical origin and sitemap use `https://solanalaunchtools.com`. Verify domain purchase, DNS ownership, HTTPS, canonical host, robots, sitemap, 404s, structured data, and old-domain redirects after cutover. Do not submit a sitemap before the public content is approved. |
| Legal and support | The Terms, Privacy Notice, and Help route now use the supplied operator and email. Terms fees derive from the application pricing constants. Owner and legal review must confirm the operator, actual inbox, custody/retention practice, relevant terms and live fees before publication. The older Terms had material fee and custody errors. |
| Fee configuration | Confirm production `PLATFORM_FEE_BPS` matches the 1.5% shown in the dashboard/Terms. Confirm the 0.5% finalized spot policy, mint and launch base charges, added-wallet fee, and actual pre-sign breakdown/receipts in every live flow. No funded acceptance is claimed here. |
| Existing sessions | Follow `docs/SECURE_SESSION_IDENTITY_MIGRATION_2026-12-13.md`. Preserve a verified owner recovery path for legacy unsigned identities; never reassign wallet records by cookie alone. Check restart survival and safe account boundaries. |
| Render persistence/secrets | Use the existing service and inspect its configuration without changing it first. Verify a persistent disk mounted at `/data`, all journal/session paths on that disk, one instance, stable `SESSION_AUTH_SECRET` and encryption key, owner credentials, startup preflight, and health checks. Follow `docs/PREDEPLOY_RENDER_PERSISTENT_DISK_AND_TEST_GATES_2026-12-15.md`. |
| Free tools | Provision a dedicated, rotated read-only `FREE_TOOLS_RPC_URL`, require dedicated RPC, shared state and salt, and verify proxy hops. Run `scripts/check-free-tools-readiness.cjs` in opt-in remote mode with the real environment. Avoid a trading RPC fallback. |
| QA | Local release-tree evidence: root and `src` TypeScript checks, 157 Jest suites (1,413 passed, 4 skipped), optimized Next build, 25 selected browser tests, a full sitemap public-route crawl at 320px (status, H1, unique titles/descriptions, canonicals, internal links and overflow), three dry-run API contracts, and two metadata preflight contracts passed. The metadata tests use an unreachable loopback RPC, empty uploader credential, and disabled Jito; they are separated from the server dry-run suite in both workflows. A production-preview free-tools test is intentionally skipped without shared Redis, owner credentials and a target URL. Run CI, no-broadcast recovery tests, and bounded real-pool read-only/local-validator acceptance before a final cutover. GitHub Actions jobs on this branch still contain zero steps and fail immediately; the earlier run 50560710251 explicitly reported the account is locked due to a billing issue. Resolve account billing before relying on CI. Complete live smoke checks on the existing service before a deploy. |
| Migration/launch | Back up and verify restore of persistent data and credentials; coordinate domain cutover and old-domain access; inspect live transaction/recovery status. Require owner review of fees, legal copy and release evidence before merging/deploying. |

## Scope of the release copy update

- Replaced obsolete RaydiumPump Terms text that claimed a 1.5% fee on every lap and a 1% token launch fee. Current source instead has a 1.5% initial distribution default, 0.5% finalized spot trade fee, and fixed launch/mint charges.
- Added a Privacy Notice grounded in the signed browser cookie, encrypted funded-session keys, journals, rate limits, and aggregate free-tool metrics; it does not promise deletion of on-chain records or automatic session purging.
- Added the supplied support channel to Help, added Privacy to the footer and sitemap, and updated old dashboard title/canonical references. Dashboard routes remain excluded from public robots rules.

Do not interpret this document or a draft PR as approval to publish or transact.

## Domain handoff after purchase

First add the root domain to the **existing** Render web service, then use the exact target Render displays for that service. Render documents an apex ANAME/ALIAS to the service's `onrender.com` host when the DNS provider supports it, or an apex A record to its current load balancer address where appropriate. `www` uses a CNAME to the service host. Render automatically pairs root and `www` and redirects one to the chosen primary host. Remove conflicting AAAA records, verify the domain in Render, then confirm TLS and redirects. Provider-specific instructions: https://render.com/docs/custom-domains and https://render.com/docs/configure-other-dns . Do not guess the service hostname or change DNS before the service and data gates pass.

Render documents that adding a persistent disk triggers a deploy, and only writes under its mount path survive restarts. Back up and reconcile existing session records before attaching it: https://render.com/docs/disks .
