# Stage 1 baseline — 2026-12-16

**Status: closed for website development by owner direction; no production changes.**

- Existing production/main reference: `5d341654fce9189809ddaa0c786d93f8bb3ca77c` (confirmed live via Render deploy `dep-dch0be97lnhs73csq7hg`).
- Starting dashboard development revision: `da31d875024b5025cc13e6e45fa2f1a2e92ad1ee`.
- Previous QA: [49893074297](https://github.com/sdotsmith060/Solbot-V4/actions/runs/49893074297). TypeScript passed; four browser tests passed; contextual help failed. The replacement run [49926353339](https://github.com/sdotsmith060/Solbot-V4/actions/runs/49926353339) passed TypeScript and all six Chromium tests, including genuine touch help, first visit/recovery navigation, live dashboard and funding summary. Tested app commit: `02fc942c5ab0d2d0a306de762206d3c2867ded75`.
- Existing public routes: homepage and terms; sitemap lists only these. Dashboard and API excluded from crawl. Current root metadata contains legacy branding and homepage canonical. Homepage is 2,363 lines, uses client-side animations, slot polling, feeds and delayed navigation. Keep working app intact.
- New marketing site config and draft tool registry are isolated and not wired into the production layout, sitemap or routes. No backend, fee, custody, or trading changes.
- Search Console connector exposes only internet-4-all.com; RaydiumPump baseline unavailable through that connection. Obtain verified property data before migration.
- Keyword exports reprocessed and page mapping/competitor evidence recorded in `docs/seo-stage-1-keyword-map.md`. Main branch head rechecked unchanged. Pending: supplemental exact-query volume data, verified Google rankings and backlinks, domain control and Search Console access. No fabricated metrics.
- Gate: validate new branch, resolve help regression, document remaining data limitations, complete research and public-page foundation before Stage 2. Do not deploy until Stage 4 and explicit review.

- Public performance/crawl benchmark completed: `docs/seo-stage-1-performance.md`; live homepage mobile 87, desktop 89. Actual terms canonical incorrectly points to homepage. Render confirms the live deployment matches unchanged main.

- 2026-12-16 owner authorized proceeding to Stage 2; new-domain registration, first-party Search Console baseline and verified exact demand/rank/backlink data remain deferred. They are not represented as completed. Domain ownership remains a Stage 4 deployment gate.
