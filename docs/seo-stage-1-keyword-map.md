# Stage 1 — Keyword and page research (2026-12-16)

## Evidence and limitations

Reprocessed all four supplied Keyword Planner TSV exports (UTF-16; Dec 2025–Nov 2026 reporting window): 294 + 187 + 298 + 191 = 970 records; 845 distinct normalized keyword strings. Duplicate exports are not additive demand. Advertising competition is not organic difficulty. Broad terms can include non-Solana intent, so do not forecast qualified traffic from them.

Observed export examples: token maker 50,000; token creators 5,000; create token 500; token creation 500; burn tokens 500; token burn 500; liquidity pool 500; create SPL token 50; SPL token create 50; create SOL token 50; Raydium liquidity pool 50; create liquidity pool 50; SOL liquidity pool 50; SOL token burn 50; token metadata 50; token launch platform 50. These are rounded export figures, not live rankings. The narrower canonical terms for most proposed pages are not represented; leave volume unknown until exact-query data is obtained. No reliable organic ranks or backlink counts are available in these files.

## Draft page assignments

Each row represents one search intent. Do not generate separate pages for synonyms. Publish only after production capability review, accurate pricing, distinct content and real screenshots. A page can be consolidated or held. P1/P2 are editorial priority, not measured difficulty.

| Draft public path | Primary topic | Export evidence / related query | Priority and scope |
| --- | --- | --- | --- |
| / | Solana launch tools | token launch platform (50; broad) | P1; overview and directory |
| /solana-token-creator | Solana token creator | create SPL token (50); create token (500; broad); token maker (50,000; broad) | P1; Classic SPL, metadata, authority settings |
| /solana-meme-coin-creator | Creating a Solana meme coin | exact demand unknown | P2; consolidate into creator/guide unless clearly distinct |
| /token-2022-creator | Token-2022 creator | exact demand unknown | P1; supported extensions and compatibility |
| /pump-fun-token-creator | Pump.fun token creation | exact demand unknown | P1; create-only functionality, verified fees and metadata |
| /raydium-launchlab | Raydium LaunchLab | exact demand unknown | P1; supported curve and creation-only path |
| /solana-liquidity-pool | Solana liquidity pool creation | create liquidity pool (50); SOL liquidity pool (50) | P1; pool types and venue directory |
| /raydium-pool-creator | Raydium liquidity pool creator | Raydium liquidity pool (50) | P1; supported pool-only creation |
| /pumpswap-pool-creator | PumpSwap liquidity pool creator | exact demand unknown | P1; verified compatible mint and cost |
| /solana-volume-bot | Solana automated trading and volume terminology | exact demand unknown | Educational only; explain reported versus independent activity, limitations and market integrity; no promotional CTA or artificial-volume instructions |
| /solana-token-burn | Solana token burn | SOL token burn (50); burn tokens (500; broad) | P1; irreversible burn of owned tokens |
| /solana-freeze-authority | Solana freeze authority | exact demand unknown | P2; authorized freeze/thaw, explicit consequences |
| /solana-token-metadata | Token-2022 metadata authority | token metadata (50; broad) | P2; on-mint metadata only |
| /token-2022-transfer-fees | Token-2022 transfer fee withdrawal | exact demand unknown | P2; authorized fee collection |
| /solana-wallet-tools | Solana wallet management | Raydium wallet (50; broad) | P2; ownership and custody accurately described |
| /wallet-recovery | Recover temporary wallet funds | exact demand unknown | P2; user-owned fund recovery; no claims beyond verified implementation |

Additional topics for guides rather than duplicate commercial pages: creation costs, SPL vs Token-2022, decimals/supply, Pump.fun vs LaunchLab, bonding curves, Raydium CPMM vs AMM V4, liquidity cost and initial price, metadata, authority permissions, token burning, transfer fees, wallet recovery, trading volume interpretation. Scope content to authorized, legitimate uses.

## Competitor pages observed in public web research

These are observed search results and public content references, not a reproducible Google top-10 rank report. Pricing is the competitor's stated price, not verified all-in or equivalent.

- Smithii token creator: https://tools.smithii.io/token-creator/solana — advertises 0.5 SOL including on-chain deployment costs. Features a dedicated form, pricing explanation and related tools. Opportunity: precise cost breakdown and evidence of supported standards.
- J Tools token creator: https://j.tools/en/tools/token-creator ; directory https://j.tools/en/tools ; docs https://docs.j.tools/tools/launch/token-creator — separate SPL/Token-2022 tools, metadata upload explanation, related next steps. Opportunity: cohesive beginner instructions and direct relevant navigation.
- SlerfTools docs: https://docs.slerf.tools/en/token-management/token-creator-solana ; https://docs.slerf.tools/en/token-management/tax-token-creator-solana ; fee disclosure https://docs.slerf.tools/en/service-fee-announcement — specialized creation and transfer-fee documentation. Verify live pricing before comparing.
- IDX Solana: https://tools.idxsolana.io/liquidity-pool-creator — dedicated CPMM page with pool preview. Opportunity: distinguish network fee, initial liquidity, platform fee, and verified pool support.
- Jumpbit: https://jumpbit.io/en/solana/liquidity/create ; https://jumpbit.io/en/resources/guides/how-to-create-a-token-on-solana-no-code-and-cli ; https://jumpbit.io/en/resources/research/how-much-it-costs-to-create-a-liquidity-pool-on-solana-measured — broad pool directory plus dated, measured cost research. Opportunity: independently measured costs and transparent assumptions, not unsupported cheapest claims.
- SOLTidy: https://soltidy.com/tools/burn-tokens ; https://soltidy.com/tools/claim-withheld-fees — narrow, useful utilities with explanations of authority and failure cases. Opportunity: useful focused pages with explicit irreversible effects and requirements.

Primary protocol references: https://solana.com/developers/docs/tokens ; https://solana.com/developers/docs/tokens/basics/burn-tokens ; https://solana.com/developers/docs/tokens/basics/freeze-account ; https://solana.com/developers/docs/tokens/extensions/metadata ; https://solana.com/developers/docs/tokens/extensions/transfer-fees ; Raydium CPMM and LaunchLab docs from official raydium-io repository (user-flows/create-cpmm-pool.mdx and user-flows/creating-a-launchlab-token.mdx).

## Release constraints

Live homepage search result still carries legacy RaydiumPump/free branding; live terms at https://raydiumpump.com/terms describe transaction-based fees and older launch pricing. Reconcile with verified current fee and recovery implementation before publishing; no unsupported legal or custody claims. Web retrieval could not verify live robots.txt or sitemap.xml; obtain actual HTTP evidence in separate read-only benchmark. Existing source inventory has two public URLs, homepage and terms.

Open data: exact supplemental keyword volumes; location/device-specific Google ranking positions; backlink data; RaydiumPump Search Console access; comparable lab measurements; verified deployed commit; new-domain ownership. Missing measurements are not zeros. Do not represent Stage 1 as fully complete until blockers are explicitly resolved or accepted as unavailable.
