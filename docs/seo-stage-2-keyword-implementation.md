# Stage 2 / Stage 3 SEO intent and release gate — December 17, 2026

## Keyword evidence versus claims

The four supplied Keyword Planner exports contain 970 rows and 845 unique keywords after normalization. Rounded export examples: "token maker" 50,000; "create token" 500; "create SPL token" 50; "Raydium liquidity pool" 50; "burn tokens" 500; "SOL token burn" 50; "token metadata" 50. These are broad advertising-oriented monthly buckets, **not** Solana-specific organic search traffic or measured difficulty. Most exact Solana queries lack an export volume. No Search Console, ranking or backlink figures were invented.

## Code updates

- Single source `lib/marketing/seo-targets.ts` assigns one distinct primary search intent and human-readable SEO title to each of 14 public feature/information pages. Secondary phrases are planning aids, not mechanically repeated everywhere. Do not create overlapping thin synonym pages.
- Expanded original, code-grounded text on seven functioning token creation, launch, pool creation and token management pages. Each has unique FAQs, official protocol sources and four steps to the existing application. The other pages retain factual scope and unique titles. No marketing claims about independent demand based on operator-controlled activity.
- Shared `BreadcrumbList` JSON-LD matches visible Home › Tools › page navigation. No fabricated AggregateRating, reviews, testimonials or product prices in schema.
- `MARKETING_PUBLICATION_APPROVED` is **false** until the new domain is owned and Stage 4 approves release. Every public draft remains noindex. Preview sitemap does not list old-domain or unpublished URLs; once approved, it uses the canonical site configuration and the reviewed public route inventory.
- Existing private dashboard and API routes are excluded from robots discovery. No change to trading logic, wallets, crypto fees or persistent storage.

## Next before launch

Review product pricing, user-facing terms and app claim consistency; finish guide pages and more verified screenshots where useful; measure Core Web Vitals on actual published preview; verify canonical pages and internal links, responsive UX, JSON-LD and sitemap after domain ownership. No guaranteed first-page rankings, no word-count ranking promise.
