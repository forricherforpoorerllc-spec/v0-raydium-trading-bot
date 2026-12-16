# Public performance baseline — December 16, 2026

Source: [successful S. Smith QA run 49929487681](https://github.com/sdotsmith060/Solbot-V4/actions/runs/49929487681); [full artifact 17060665419](https://github.com/sdotsmith060/Solbot-V4/actions/runs/49929487681/artifacts/17060665419). Lighthouse 12.8.2. Single synthetic test per URL. Comparable settings, not equivalent page types. These are not Google rankings or p75 field Core Web Vitals. No wallet connection or transaction.

| Page | Performance | Accessibility | SEO | LCP ms | CLS | TBT ms | Transfer bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| RaydiumPump homepage mobile | 87 | 90 | 100 | 3664 | 0 | 188 | 289532 |
| RaydiumPump homepage desktop | 89 | 96 | 100 | 2191 | 0.00193 | 0 | 3236819 |
| Smithii creator mobile | 9 | 92 | 100 | 11610 | 0.83828 | 2506 | 4893080 |
| J Tools creator mobile | 84 | 95 | 100 | 4387 | 0 | 95 | 1394843 |
| IDX pool creator mobile | 77 | 96 | 100 | 1346 | 0 | 1071 | 2216501 |
| Jumpbit liquidity mobile | 23 | 83 | 100 | 17248 | 0.23956 | 3026 | 3858957 |

## Live HTTP and rendered HTML evidence

All four public endpoints returned HTTP 200: /, /terms, /robots.txt, /sitemap.xml. Sitemap lists only homepage and terms. robots.txt permits public routes and disallows /api/ and /dashboard/. The actual homepage and terms HTML both have canonical https://raydiumpump.com, confirming incorrect inherited canonical on terms. Both have index/follow metadata. Homepage title and H1 still contain legacy free-bot claims. These should not be carried into the new identity.

Mobile homepage Lighthouse flags 3.7s LCP, 190ms TBT, 2.4s main-thread work and an estimated 21 KiB unused JavaScript. Desktop transfer measured 3.24 MB versus mobile 290 KB; investigate viewport-dependent resources and variation rather than assuming stable transfer weights. Desktop color-contrast audit failed. Preserve excellent mobile CLS. Avoid speculative changes to working dashboard or backend.

## Production baseline (read-only Render verification)

Service v0-raydium-trading-bot; deploy dep-dch0be97lnhs73csq7hg is live at commit 5d341654fce9189809ddaa0c786d93f8bb3ca77c. Deploy finished 2026-12-16T03:32:29.633489Z. Main branch matches live commit. Latest development browser QA passed 6/6 at 02fc942c5ab0d2d0a306de762206d3c2867ded75. No deploy or settings changes were performed.

## Acceptance targets for later public work

Preserve dashboard and APIs. Public pages static within existing Next.js server, with page-specific canonical/metadata and accurate pricing, compact images, visible HTML, minimal client JS and no automatic RPC requests or heavy iframes on landing pages. Target 95+ mobile Lighthouse, LCP ≤1.8s, CLS ≤0.05 and TBT <100ms. Rerun comparable measurements at release; no ranking guarantees. Remaining research gaps: exact Solana-specific keyword volumes, verified Google ranking/backlink inventories, first-party RaydiumPump Search Console metrics, new-domain ownership. Keep these open rather than invent results.