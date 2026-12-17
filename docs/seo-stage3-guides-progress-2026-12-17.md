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
- **Final application code revision `db5fe8fd6fc4b70d7e8d2b15a663e73e3840508f` — verified.** S. Smith Actions run [`50057796114`](https://github.com/sdotsmith060/Solbot-V4/actions/runs/50057796114) passed TypeScript, production build, all **7/7 public Chromium tests** (including twelve guide routes, metadata, responsive widths, no-JS rendering, unknown-route 404 and existing tool links) and all **5/5 no-spend dashboard regressions**, without retries. Actual browser evidence artifact **17117803553**. Final 320px captures show a compact single-row category selector and confirm the redundant mobile jump button is hidden.
- Final-source Lighthouse mobile laboratory run [`50057804452`](https://github.com/sdotsmith060/Solbot-V4/actions/runs/50057804452) **passed**: homepage performance **100** (LCP 1,075.6 ms, CLS 0, TBT 34.5 ms, total transfer 267,024 bytes); `/guides` performance **100** (LCP 911.5 ms, CLS 0, TBT 34 ms, transfer 268,672 bytes); `/guides/how-to-create-a-solana-token` performance **100** (LCP 1,062.1 ms, CLS 0, TBT 34 ms, transfer 262,528 bytes). Evidence artifact **17118143710**. These are single mobile Lighthouse lab measurements only, not real-user field Core Web Vitals, actual INP, live crawl/indexing, or a ranking guarantee.

## Still required

Stage 3 remains in progress: verified supporting pages (documentation overview, supported venues, about, changelog, legal/privacy/support), final legal and fee/custody reconciliation, Lighthouse follow-up if needed, and owner visual sign-off. Stage 4 publication, domain migration, redirects and indexing are not authorized and have not occurred.
