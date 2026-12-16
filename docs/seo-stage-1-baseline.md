# Stage 1 baseline — 2026-12-16

**Status: in progress; no production changes.**

- Existing production/main reference: `5d341654fce9189809ddaa0c786d93f8bb3ca77c` (branch head, not independently confirmed deployed revision).
- Starting dashboard development revision: `da31d875024b5025cc13e6e45fa2f1a2e92ad1ee`.
- Previous QA: [49893074297](https://github.com/sdotsmith060/Solbot-V4/actions/runs/49893074297). TypeScript passed; four browser tests passed; contextual help failed. The click behavior and hydration readiness now have targeted regression coverage; new run required.
- Existing public routes: homepage and terms; sitemap lists only these. Dashboard and API excluded from crawl. Current root metadata contains legacy branding and homepage canonical. Homepage is 2,363 lines, uses client-side animations, slot polling, feeds and delayed navigation. Keep working app intact.
- New marketing site config and draft tool registry are isolated and not wired into the production layout, sitemap or routes. No backend, fee, custody, or trading changes.
- Search Console connector exposes only internet-4-all.com; RaydiumPump baseline unavailable through that connection. Obtain verified property data before migration.
- Pending: supplemental keyword-volume data, current SERP ranking samples, competitor backlink data, comparable Lighthouse measurements, existing public performance baseline, domain control, production commit confirmation. No fabricated metrics.
- Gate: validate new branch, resolve help regression, document remaining data limitations, complete research and public-page foundation before Stage 2. Do not deploy until Stage 4 and explicit review.
