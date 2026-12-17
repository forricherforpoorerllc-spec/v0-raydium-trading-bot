# Stage 3 — Educational guides and initial mobile performance
Updated: December 17, 2026. Development/preview only; no publication approval.

## Editorial guide inventory

Twelve informational pages in three categories, with unique search intent distinct from transactional product pages:

| Guide | Intent | Existing application handoff |
| --- | --- | --- |
| `/guides/how-to-create-a-solana-token` | How to choose SPL mint inputs and verify creation | `/dashboard/create-token` |
| `/guides/solana-token-creation-cost` | Cost categories and budgeting, not all-in price claims | `/pricing` |
| `/guides/spl-vs-token-2022` | Choosing a token program and checking compatibility | `/dashboard/create-token` |
| `/guides/how-to-create-a-solana-meme-coin` | Standard mint versus bonding-curve launch decisions | `/tools#launch` |
| `/guides/pump-fun-vs-raydium-launchlab` | Comparing venues, fees and graduation destinations | `/tools#launch` |
| `/guides/how-to-create-a-raydium-liquidity-pool` | Starting a standalone compatible Raydium CPMM market | `/dashboard/create-pool?mode=pool` |
| `/guides/how-to-create-a-pumpswap-pool` | Standalone pool creation versus Pump.fun migration | `/dashboard/pumpswap` |
| `/guides/raydium-cpmm-vs-amm-v4` | Comparing distinct Raydium pool programs | `/raydium-pool-creator` |
| `/guides/how-to-burn-solana-tokens` | Source authority, decimals and permanent burn verification | `/solana-token-burn` |
| `/guides/solana-mint-vs-freeze-authority` | Mint and freeze permissions and revocation consequences | `/solana-freeze-authority` |
| `/guides/token-2022-transfer-fees-explained` | Transfer-fee setup, withheld amounts and withdrawal | `/token-2022-transfer-fees` |
| `/guides/solana-trading-volume-explained` | Metrics versus real independent market demand | Related Volume Bot and wallet pages |

## Implementation

- Files: `lib/marketing/guide-types.ts`, `guides-creation.ts`, `guides-launch.ts`, `guides-management.ts`, and `public-guides.ts`.
- Layout: `components/marketing/GuidePage.tsx`; static routes `app/guides/page.tsx` and `app/guides/[slug]/page.tsx`.
- `generateStaticParams` creates exactly twelve slugs; unknown guide slugs return 404.
- Per-guide unique title/description/self-canonical, BreadcrumbList and Article JSON-LD, visible headings and FAQ, relevant official source links and related-guide/tool navigation. Content is fully server-rendered without client JavaScript.
- `/guides` directory linked from header, footer and Tools index; tool pages link to relevant guides. The gated sitemap includes the guide inventory only once publication is approved.
- Maintains `MARKETING_PUBLICATION_APPROVED = false`, so previews stay noindex and sitemap.xml stays empty.
- No changes to trading, wallet, fee, recovery, authentication or production runtime behavior.

## Actual mobile review

Real Chromium snapshots of the guide directory, create-token guide, launch comparison and volume guide were inspected at 320 px. The directory hero was shortened and category choices now fit on one row. All twelve introductions were tightened without reducing the substantive article sections. The unnecessary mobile 'Read the guide' jump control is hidden through a parent wrapper to prevent shared-button CSS specificity from overriding the mobile hide.

## Evidence

- Run `50055879740`: production build, 7/7 public Playwright and 5/5 no-spend dashboard tests passed, no retries.
- Run `50056938378`: mobile-editorial revision also passed 7/7 and 5/5, no retries.
- Initial performance run `50057140421` (single mobile Lighthouse laboratory run, source `0aa975c`): homepage 100, /guides 100, token guide 100. LCP approximately 1.073 s, 0.914 s and 1.065 s, respectively. CLS 0; total blocking time 26–36 ms; transfer approximately 263–269 KB. These are not field Core Web Vitals, real-user INP or SEO ranking results.
- Final application code revision `db5fe8fd6fc4b70d7e8d2b15a663e73e3840508f`: final mobile-button fix. Final GitHub no-spend Playwright and Lighthouse rechecks are identified by runs `50057796114` and `50057804452`, respectively. Confirm their conclusions before marking final revision verified.

## Still required

Stage 3 remains in progress: verified supporting pages (documentation overview, supported venues, about, changelog, legal/privacy/support), final legal and fee/custody reconciliation, Lighthouse follow-up if needed, and owner visual sign-off. Stage 4 publication, domain migration, redirects and indexing are not authorized and have not occurred.
