# Stage 3 — Privacy, support and legal publication review
December 17, 2026 | Development source review; **not** an approved privacy policy or legal statement.

## Why no public privacy notice was invented

The development repository contains features that handle sensitive wallet/session information, so a generic "we collect no data" or "we never hold keys" claim would be misleading. The actual production service, persistence, processors, operator identity and retention schedules have not been independently verified. This document records the source-level facts that must be reconciled before a final privacy page is authored.

| Subject | Development source evidence | Required verification before a public claim |
| --- | --- | --- |
| Browser identity | `lib/user.ts`, `lib/user-id.ts`, `app/api/recover/route.ts` implement an HMAC-signed bearer session identifier in an HTTP-only, same-site cookie with a configured expiry. | Confirm the actual production migration and cookie lifecycle; document correct cookie purpose, duration and recovery behavior. Do not imply a full revocable account login. |
| Stored sessions | `lib/session-manager.ts` persists session data and trading state in files to support restart and recovery. | Inventory user-facing fields stored, server location, retention limits, backups and deletion policy. |
| Wallet keys | `src/sessionEncryption.ts` and `lib/session-manager.ts` implement session-key encryption when properly configured; the source contains a fallback pathway for environments without a configured key. | Confirm secure production configuration, keys at rest, operator access, custody model and recovery handling. Never promise universal encryption solely from code presence. |
| Wallet recovery | `lib/residual-custody-policy.ts` records consent for timed recovery and matches the configured recovery payee to the platform fee wallet. `lib/recovery-storage.ts` requires a verified persistent mount for real money-bearing recovery. | Verify the actual 12-hour archived-wallet behavior, imported-wallet exclusions, authorization, custodial transfer destination, storage durability and funded acceptance receipts. |
| Usage and fee analytics | `lib/analytics.ts` records fee, trading-volume and session events in a server-side durable event store. | Define what can identify a user/session, access controls, retention and whether any external analytics products also receive data. |
| External integrations | The app source includes RPC and Solana venue interactions, Jupiter, Jito and market-data/embed integrations. | Inventory which providers receive wallet addresses, transactions, IP/request metadata or browser requests, and reference their effective terms/privacy notices. Do not guess third-party processing locations. |
| Legal identity and contact | The historical Terms use RaydiumPump and `support@raydiumPump.com`; the marketing preview uses the proposed Solana Launch Tools brand. | Verify the operator's complete legal identity, actual controlled domain and deliverable support address; determine governing jurisdiction and policy effective dates. |
| Fees | `docs/seo-stage-2-fees-and-terms-review.md` records a source mismatch between 0.5% finalized-trade charges, configurable 1.5% funding distribution, and older Terms percentages/launch charges. | Read actual deployed fee environment and signed on-chain receipts; approve exact charging basis, timing, payee, refunds and customer disclosures. |

## Supporting pages completed in the isolated branch

`/docs`, `/supported-platforms`, `/about`, `/wallet-safety`, `/faq`, `/support` and `/changelog` are statically rendered documentation and help pages with individual metadata, user-first navigation, topic sections and internal links. The Help page does not publish an unverified email. The development changelog does not claim any production release. Their content must be reviewed before launch; the two latter pages are explicitly noindex and absent from the prospective sitemap until separately approved.

## Release/indexing safety

The SEO publication gate in `lib/marketing/publication.ts` now requires ALL of:
- `MARKETING_PUBLICATION_APPROVED`;
- `LEGAL_AND_PRIVACY_APPROVED`;
- `PUBLIC_SUPPORT_CONTACT_APPROVED`.

All three flags remain false. `createMarketingMetadata`, `app/sitemap.ts`, `app/robots.ts` and the guide structured-data code use the combined gate. The existing Terms metadata also requires legal/privacy approval. Do **not** change any of these flags merely to raise a Lighthouse or crawler score.

## Owner review and approval prerequisites

1. Verify domain control, operator identity, and an operational support channel; confirm the intended brand legal name and contact details.
2. Confirm actual production wallet custody, imports/generation, signing, persistent storage and encryption configuration without exposing credentials.
3. Confirm on-chain fee flows and all charges from real receipts; reconcile the historical Terms with current implementation and approved business policy.
4. Verify the retention, deletion, identity cookies, server analytics and third-party disclosures against actual production processing.
5. Draft and legally review the full Terms and privacy policy, including custody/recovery behavior, risk, effective date and contact information. Do not make the public site claim data deletion or key handling that the code and operator cannot honor.
6. Only after completed owner signoff, add a finished `/privacy` route and approved contact information, update support/changelog publication status, re-run SEO and dashboard QA and consider release flags. Actual deployment still needs separate owner approval.

**Current status:** supporting informational content is in preview; legal/privacy/support and production billing remain blockers. No fee, custody, wallet, session, trading or backend runtime behavior was changed by these SEO tasks.
