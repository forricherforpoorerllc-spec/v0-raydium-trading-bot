import type { PublicGuide } from "./guide-types"

/** Distinct launch and pool selection intent; protocol references are official. */
export const launchGuides = [
  {
    "slug": "pump-fun-vs-raydium-launchlab",
    "title": "Pump.fun vs. Raydium LaunchLab",
    "seoTitle": "Pump.fun vs Raydium LaunchLab: Launch Options",
    "description": "Compare Pump.fun and Raydium LaunchLab token launches, bonding curves, initial creator buys, venue fees and graduation to PumpSwap or Raydium CPMM.",
    "category": "Launch",
    "summary": "Two bonding-curve launchpads, different markets and graduation paths.",
    "intro": "Pump.fun and Raydium LaunchLab both help a creator launch a new Solana token with an initial trading mechanism. That does not make them interchangeable. The venue determines the early market, transaction rules, fee schedule and what happens if the token reaches graduation. Use this comparison to choose the path before creating a mint.",
    "takeaways": [
      "Both offer bonding-curve starts, but they do not graduate to the same market.",
      "A third-party app's creation fee is different from either venue's own charges.",
      "Choose for the project and users you want to serve, not a promised market outcome."
    ],
    "sections": [
      {
        "heading": "The central difference",
        "paragraphs": [
          "Pump.fun is a token launch venue with its own bonding curve and PumpSwap ecosystem. Raydium LaunchLab is a launch venue whose new standard launches can graduate to a Raydium CPMM pool. In both cases, initial trading follows the venue's curve rather than a conventional pool you manually seed with SOL and tokens.",
          "The choice affects how you later describe the token's market and how you verify it. A mint address identifies the asset; curve accounts track the launch; the post-graduation pool is another on-chain address. Pick the venue you actually intend to use instead of creating two similar tokens and hoping one succeeds."
        ]
      },
      {
        "heading": "What you prepare for either launch",
        "paragraphs": [
          "Both launch routes need recognizable token details: a name, ticker, image and description. Create artwork you are allowed to use and check any website or social links. A name or ticker can be copied, so plan to publish the confirmed mint address rather than asking future holders to rely on a logo alone.",
          "You also need an authorized signing wallet and enough SOL for the transaction and any optional purchases. Third-party application forms may add service fees. The metadata fields might look similar, but the venue-specific instructions and funding requirements differ; confirm the selected path before signing."
        ]
      },
      {
        "heading": "How the bonding curve affects early trading",
        "paragraphs": [
          "A bonding curve is a rule for quoting purchases and sales from an initial on-chain state. A buy changes that state and therefore can change the price quoted for the next trade. Sellers also affect curve balances according to the venue's rules. This is not an order book and not the same as a standalone CPMM pool seeded by the creator.",
          "Neither curve guarantees that outside traders will participate or that the asset will retain value. If your own wallet makes an opening purchase, that is a trade controlled by you. It does not establish independent market demand, and you should not present self-funded activity as proof of popularity."
        ]
      },
      {
        "heading": "Fees: separate venue charges from the application",
        "paragraphs": [
          "Pump.fun publishes its own fee schedule for direct coin creation, trades and later migration. Raydium publishes separate documentation for LaunchLab and its market fees. These sources can change. A third-party creation service can also charge a platform fee even when the venue itself does not charge a direct coin-creation fee.",
          "The reviewed Solana Launch Tools development code has fixed application base charges for its launch routes, plus possible network, account and optional purchase costs. These are not verified production checkout prices. Compare the actual signed transaction and current venue rules rather than treating an old article or fee screenshot as an all-in quote."
        ]
      },
      {
        "heading": "Choosing an optional creator buy",
        "paragraphs": [
          "Both launch experiences may provide a way for the creator to purchase at the beginning. In the currently reviewed LaunchLab application path, the standard form offers an optional creator purchase. The Pump.fun creation workflow also supports a creator-purchase option. The exact route, limits and transaction structure depend on the form and its current configuration.",
          "A purchase spends SOL to acquire a volatile token. Check venue trading fees, slippage, price impact and the amount at risk. An initial buy is not required to make a legitimate token and should not be described as a purchase by an unrelated investor."
        ]
      },
      {
        "heading": "Where graduation takes the token",
        "paragraphs": [
          "Pump.fun tokens that reach the venue's conditions can migrate to a canonical PumpSwap market. Raydium LaunchLab's current standard graduation route creates a Raydium CPMM pool using the launch curve's reserves. Graduation requires the actual venue conditions and a finalized migration transaction; it is not guaranteed simply because the token was created.",
          "After migration, identify the destination pool by its exact address and owning program. A standalone pool containing the same token might not be the canonical graduation pool. Older launches can also have different historical behavior, so verify the actual state instead of assuming every token followed the latest default."
        ]
      },
      {
        "heading": "How much control do you need?",
        "paragraphs": [
          "Launchpads simplify initial market setup by providing venue-specific rules. They do not always offer every supply, curve or vesting option supported by the broader protocol. The existing Solana Launch Tools LaunchLab form uses a standard configuration; it should not be described as exposing Raydium's entire advanced launch configuration.",
          "If you already own a mint and want to choose the starting reserve ratio yourself, a standalone pool-creation workflow may suit that job better. That is a different decision from choosing Pump.fun versus LaunchLab for a brand-new token."
        ]
      },
      {
        "heading": "What to verify after submitting",
        "paragraphs": [
          "Keep the creation signature and mint address. Confirm the mint program, displayed metadata and curve state in a trusted explorer or verified venue interface. If the browser closes while signing, check whether the original submission landed before attempting a second launch.",
          "If the token later graduates, verify the destination pool, reserve pair and actual trading venue. Share those checked addresses with your community. A chart, market cap figure or a growing transaction count does not by itself verify a successful graduation or independent participation."
        ]
      }
    ],
    "faq": [
      {
        "question": "Does Pump.fun graduate to Raydium CPMM?",
        "answer": "Its standard graduation path is to PumpSwap. Raydium LaunchLab's new standard launches use a Raydium CPMM destination."
      },
      {
        "question": "Is there a guaranteed graduation time?",
        "answer": "No. Graduation depends on the venue's actual thresholds and completed migration."
      },
      {
        "question": "Can the creator buy tokens during launch?",
        "answer": "Supported launch flows may offer an optional creator purchase; verify the available amount and cost in the actual form."
      },
      {
        "question": "Are venue and third-party application fees the same?",
        "answer": "No. Review each separately, along with network fees and any funded purchase."
      }
    ],
    "refs": [
      {
        "label": "Pump.fun: Coin creation",
        "url": "https://pump.fun/docs/create-coin"
      },
      {
        "label": "Pump.fun: Fee schedule",
        "url": "https://pump.fun/docs/fees"
      },
      {
        "label": "Raydium: LaunchLab overview",
        "url": "https://github.com/raydium-io/raydium-docs-v1/blob/main/products/launchlab/overview.mdx"
      }
    ],
    "relatedTools": [
      "pump-fun-token-creator",
      "raydium-launchlab",
      "raydium-pool-creator"
    ],
    "relatedGuides": [
      "how-to-create-a-solana-meme-coin",
      "how-to-create-a-raydium-liquidity-pool",
      "solana-token-creation-cost"
    ],
    "action": {
      "href": "/tools#launch",
      "label": "Explore both launch routes",
      "description": "Compare the existing Pump.fun and LaunchLab interfaces before you sign."
    }
  },
  {
    "slug": "how-to-create-a-raydium-liquidity-pool",
    "title": "How to Create a Raydium Liquidity Pool",
    "seoTitle": "Create a Raydium Liquidity Pool: CPMM Guide",
    "description": "Learn how to create a Raydium CPMM liquidity pool for an existing Solana token, choose token and SOL amounts, understand LP ownership and verify the market.",
    "category": "Launch",
    "summary": "From existing token mint to a verified Raydium CPMM market.",
    "intro": "A Raydium liquidity pool makes an existing token tradable against another asset. You provide the reserves, and the pool's rules quote swaps from those balances. The first decision is not which button to click: it is whether your mint is compatible and how much capital you are willing to commit.",
    "takeaways": [
      "Create or identify the token mint before opening a standalone pool.",
      "Your initial asset ratio affects the starting quote, not a guaranteed market value.",
      "Verify both the pool address and who holds the LP position after creation."
    ],
    "sections": [
      {
        "heading": "1. Start with a compatible token mint",
        "paragraphs": [
          "A pool uses an existing mint; the pool-creation form does not need to recreate the token. Copy the exact mint address and confirm its token program. The classic SPL CPMM route in this application has narrower verified support than the full Raydium protocol, which can support certain Token-2022 configurations.",
          "Do not infer compatibility just because a wallet displays your token. Check the selected pool form and the exact extension set, especially for Token-2022 mints. A ticker may be reused by another asset, so verifying the mint address before providing SOL is essential."
        ]
      },
      {
        "heading": "2. Decide on the token pair",
        "paragraphs": [
          "A token/SOL pool contains your token and a SOL-side asset, usually represented by wrapped SOL inside the token program. Other supported quote assets depend on the actual route. The two mint addresses define the assets whose reserves traders will exchange, and those reserves influence the initial price.",
          "Check which wallet holds both assets and whether any wrap or token-account creation is required. A pool cannot provide meaningful liquidity from just a token logo or displayed value in dollars. You need actual assets in the amounts the transaction will deposit."
        ]
      },
      {
        "heading": "3. Understand what a constant-product pool does",
        "paragraphs": [
          "Raydium CPMM uses a constant-product pricing model. Swaps change the proportion of reserves, causing the marginal quoted price to shift. The opening token-to-SOL ratio influences the initial price, but it is not an independent valuation set by external buyers.",
          "A shallow pool can experience large price impact on a relatively small trade. A deeper pool may produce less price movement for similar trade sizes, but it also commits more of your own capital. These mechanics matter before you decide the quantities to deposit."
        ]
      },
      {
        "heading": "4. Choose an initial liquidity budget",
        "paragraphs": [
          "Separate the SOL and token amounts you intend to deposit from the fees charged to create the pool. Liquidity becomes part of a trading position and is exposed to price movement, program behavior and withdrawal rules. It is not a flat website fee you can assume is spent and forgotten.",
          "Don't pick a number simply because another token launched with it. Consider your token's distribution, what withdrawal rights you will keep and how much of your treasury can remain at market risk. The opening reserve ratio also changes the first quoted exchange rate."
        ]
      },
      {
        "heading": "5. Review costs before signing",
        "paragraphs": [
          "The reviewed development configuration shows a base platform charge for Raydium CPMM pool-only creation. That does not include the liquidity assets, Solana execution fees, rent for new accounts or possible venue charges. Use the actual application's transaction estimate and current protocol documentation before funding the operation.",
          "Account creation and liquidity are not interchangeable expenses. Eligible account deposits can sometimes be recovered under the token program's rules; pool assets can change in value and may be subject to LP withdrawal restrictions. Keep those categories separate in your records."
        ]
      },
      {
        "heading": "6. Keep CPMM and AMM V4 distinct",
        "paragraphs": [
          "Raydium has both CPMM and an older AMM V4 program. They both use a form of constant-product swapping, but their pool accounts, compatibility and operational histories differ. Raydium currently presents CPMM as the recommended default for new standard pools, while AMM V4 continues to exist.",
          "The application also exposes an AMM V4 pool-and-initial-buy workflow for a different use case. Do not choose that route by mistake when you only intend to add liquidity. The presence of two buttons does not make their account requirements or pool identifiers interchangeable."
        ]
      },
      {
        "heading": "7. Check LP ownership and withdrawal rights",
        "paragraphs": [
          "After successful creation, find the resulting pool and any liquidity-provider tokens or position record. That ownership governs how reserves can be withdrawn under the pool's rules. A pool creation success message is not the same as proof that liquidity has been locked or burned.",
          "If you later lock or relinquish LP ownership, that is a separate operation with material consequences. Verify who currently holds the position, what the protocol permits and whether fees can still be collected. Never describe a pool as permanently locked without an actual on-chain record supporting it."
        ]
      },
      {
        "heading": "8. Verify the pool before sharing its link",
        "paragraphs": [
          "Save the confirmed transaction signature, pool address, token pair and owner program. Inspect the reserves and relevant vaults in a trusted explorer or verified Raydium interface. Be careful not to share a similarly named token's pool or a different pool created for the same mint pair.",
          "If the browser loses a transaction result, check the original signature before starting over. A second pool is a new market, not a repair to the first one. Make sure the destination is a real, finalized pool before announcing that users can trade."
        ]
      }
    ],
    "faq": [
      {
        "question": "Can I create a Raydium pool without an existing token?",
        "answer": "A standalone CPMM pool requires token mints. Create or identify a compatible token first."
      },
      {
        "question": "Does adding liquidity guarantee a starting market value?",
        "answer": "No. Reserve ratios influence opening swap quotes; trading and other market conditions change the price."
      },
      {
        "question": "Does CPMM work with Token-2022?",
        "answer": "The Raydium protocol supports eligible configurations, but this application's specific classic-SPL pool form does not claim universal Token-2022 compatibility."
      },
      {
        "question": "Is liquidity permanently locked as soon as the pool opens?",
        "answer": "Not automatically. Verify LP ownership and any separate locking or burning actions."
      }
    ],
    "refs": [
      {
        "label": "Raydium: CPMM overview",
        "url": "https://github.com/raydium-io/raydium-docs-v1/blob/main/products/cpmm/overview.mdx"
      },
      {
        "label": "Raydium: CPMM instructions",
        "url": "https://github.com/raydium-io/raydium-docs-v1/blob/main/products/cpmm/instructions.mdx"
      },
      {
        "label": "Solana: Token accounts",
        "url": "https://solana.com/developers/docs/tokens"
      }
    ],
    "relatedTools": [
      "raydium-pool-creator",
      "solana-liquidity-pool",
      "solana-token-creator"
    ],
    "relatedGuides": [
      "raydium-cpmm-vs-amm-v4",
      "how-to-create-a-pumpswap-pool",
      "solana-token-creation-cost"
    ],
    "action": {
      "href": "/dashboard/create-pool?mode=pool",
      "label": "Create a Raydium CPMM pool",
      "description": "Open the pool-only route for an existing compatible mint and review the required deposits."
    }
  },
  {
    "slug": "how-to-create-a-pumpswap-pool",
    "title": "How to Create a PumpSwap Liquidity Pool",
    "seoTitle": "Create a PumpSwap Pool: Liquidity Guide",
    "description": "Create a PumpSwap liquidity pool using an existing compatible Solana mint, choose token and SOL reserves, understand LP tokens and verify the pool address.",
    "category": "Launch",
    "summary": "Create a PumpSwap market and understand where the liquidity goes.",
    "intro": "PumpSwap is an automated liquidity venue on Solana. The pool-creation workflow lets you deposit two assets into a new market for a token you already have. That is a different job from launching a fresh token on Pump.fun and waiting for its bonding curve to graduate.",
    "takeaways": [
      "A standalone PumpSwap pool needs an existing compatible token and initial reserves.",
      "Pump.fun graduation pools and independently created pools are not the same record.",
      "LP ownership, initial price and withdrawal rights deserve verification."
    ],
    "sections": [
      {
        "heading": "1. Decide whether you need a standalone pool",
        "paragraphs": [
          "If you already own a compatible token mint and want to make a PumpSwap market, a standalone pool may be appropriate. If you haven't created the token, start with a token creation workflow first. A Pump.fun launchpad creation, on the other hand, can start with its own bonding curve and later migrate to PumpSwap.",
          "These routes can result in pools containing a similar token name but different addresses or ownership arrangements. Don't describe a standalone pool as the canonical graduation pool for a different Pump.fun launch unless the actual venue records establish that identity."
        ]
      },
      {
        "heading": "2. Verify the mint and program",
        "paragraphs": [
          "Copy the full mint address from an explorer or trusted token creation receipt. A symbol is not enough because multiple mints can use identical names and artwork. The specific PumpSwap form reviewed in this application is designed for compatible classic SPL mints; that does not imply support for every extension-bearing Token-2022 mint.",
          "Check that the wallet used for pool creation holds the intended token and SOL and can authorize the deposit. If the token balance is held in a different address, plan the transfer and account requirements before starting the pool transaction."
        ]
      },
      {
        "heading": "3. Enter both sides of liquidity",
        "paragraphs": [
          "A pool is funded with a base token and a quote token, often SOL represented as wrapped SOL. The quantities of both assets help establish the first swap quote. The PumpSwap program creates pool accounts and initial liquidity ownership according to its own instructions.",
          "Treat these inputs as amounts of capital that will become part of an LP position, not simply a cost charged by a website. The deposits remain exposed to market prices and whatever the pool's withdrawal rules permit."
        ]
      },
      {
        "heading": "4. Understand initial pool price",
        "paragraphs": [
          "When you choose the token and SOL deposits, their ratio affects the opening price expressed in one asset against the other. That calculation can be checked in the protocol's pool-creation interface or SDK. It does not mean an external trader has agreed to buy your entire supply at that price.",
          "Large swaps relative to the available reserves can cause substantial price impact. Before creating a pool, consider how the ratio and depth may behave if trading starts immediately. Starting a market is not the same as guaranteeing its liquidity or value."
        ]
      },
      {
        "heading": "5. Separate fees from funds you deposit",
        "paragraphs": [
          "A PumpSwap pool can require a platform service charge, account rent, network execution fees and any venue-side charges. The Solana Launch Tools development fee reference shows a distinct base application charge for the PumpSwap route, but it is not a live production quote.",
          "The pool's token and SOL deposits are not platform fees. They represent assets associated with the liquidity position and can lose value. Check the actual signed transaction to see which amounts fund accounts, which leave your wallet as charges and which enter the trading reserves."
        ]
      },
      {
        "heading": "6. What an LP position represents",
        "paragraphs": [
          "PumpSwap's program documentation describes liquidity-provider tokens issued when a pool is created or funded. Those tokens represent a claim on liquidity under the protocol's rules and may be required to withdraw assets. Who receives or controls that position matters as much as the size of the initial deposit.",
          "Do not assume pool liquidity is permanently locked, burned or withdrawable by anyone. Verify the resulting LP ownership and any separate restrictions. If you plan to publish the pool as a market for your project, be clear about who retains withdrawal rights."
        ]
      },
      {
        "heading": "7. Distinguish Pump.fun migration",
        "paragraphs": [
          "A Pump.fun coin that reaches graduation can migrate to its associated PumpSwap pool. That transition belongs to the launch venue's state and official pool records. Independently creating another PumpSwap pool for the same mint does not automatically assign it the canonical migration identity.",
          "If you're troubleshooting a graduated coin, check the launch event and pool identifier returned by the venue rather than guessing by symbol or choosing the newest pool. Pools can coexist and can have very different reserves and trading conditions."
        ]
      },
      {
        "heading": "8. Verify creation on-chain",
        "paragraphs": [
          "After signing, save the transaction signature, pool address and exact base and quote mints. Check that the transaction finalized and the reserve balances match the intended funding. An explorer and the protocol's verified pool data help distinguish a legitimate destination from a similarly named market.",
          "If the browser times out, establish whether the original transaction succeeded before trying again. Creating a second pool can fragment liquidity and produce a new address, not restore the previous operation."
        ]
      }
    ],
    "faq": [
      {
        "question": "Does a PumpSwap pool creator also create a new token?",
        "answer": "Not in the standalone pool-only flow. You need a compatible token mint first."
      },
      {
        "question": "Is every PumpSwap pool a Pump.fun graduation pool?",
        "answer": "No. Independently created pools must be distinguished from a canonical launch migration."
      },
      {
        "question": "Can I withdraw deposited liquidity?",
        "answer": "Withdrawal depends on the actual LP ownership and protocol rules; verify those rights before depositing."
      },
      {
        "question": "Does a quoted base fee cover my liquidity deposits?",
        "answer": "No. The fee and the assets provided as pool reserves are different amounts."
      }
    ],
    "refs": [
      {
        "label": "Pump.fun: Official PumpSwap program documentation",
        "url": "https://github.com/pump-fun/pump-public-docs/blob/main/docs/PUMP_SWAP_README.md"
      },
      {
        "label": "Pump.fun: Protocol documentation",
        "url": "https://github.com/pump-fun/pump-public-docs"
      },
      {
        "label": "Pump.fun: Venue fees",
        "url": "https://pump.fun/docs/fees"
      }
    ],
    "relatedTools": [
      "pumpswap-pool-creator",
      "pump-fun-token-creator",
      "solana-liquidity-pool"
    ],
    "relatedGuides": [
      "how-to-create-a-raydium-liquidity-pool",
      "pump-fun-vs-raydium-launchlab",
      "raydium-cpmm-vs-amm-v4"
    ],
    "action": {
      "href": "/dashboard/pumpswap",
      "label": "Create a PumpSwap pool",
      "description": "Review a compatible mint, liquidity amounts and total costs in the pool form."
    }
  },
  {
    "slug": "raydium-cpmm-vs-amm-v4",
    "title": "Raydium CPMM vs. AMM V4: What's Different?",
    "seoTitle": "Raydium CPMM vs AMM V4: Pool Comparison",
    "description": "Compare Raydium CPMM and AMM V4 on Solana, including pool architecture, Token-2022 support, initial liquidity, LP ownership and choosing a creation route.",
    "category": "Launch",
    "summary": "Choose the Raydium pool path that matches your token and market.",
    "intro": "Raydium's CPMM and AMM V4 pool programs both use constant-product mathematics, so they can sound like versions of the same feature. They are distinct integrations with different account requirements and histories. That difference matters when you're choosing a pool-creation route in an application.",
    "takeaways": [
      "CPMM is Raydium's current recommended path for new standard pools.",
      "AMM V4 remains available but has different implementation and token-compatibility assumptions.",
      "The application has separate pool-only and AMM V4 initial-buy workflows; compare them on their own terms."
    ],
    "sections": [
      {
        "heading": "What both programs have in common",
        "paragraphs": [
          "A constant-product automated market maker prices swaps from reserves held in a pool. When someone trades one asset for another, the reserve balances change, and that movement affects the next quoted price. Both Raydium CPMM and AMM V4 belong to this general family.",
          "Neither program can guarantee a token's future price or independent trading demand. The opening ratio matters, the amount of liquidity matters and the actual state after each swap matters. A pool name alone does not tell you whether the market is deep, safe or compatible with a particular token."
        ]
      },
      {
        "heading": "Why Raydium favors CPMM for new standard pools",
        "paragraphs": [
          "Raydium's official documentation describes CPMM as the recommended default for new standard liquidity pools. It has its own pool program and does not require the historic OpenBook market integration used by AMM V4. CPMM also has support for eligible Token-2022 configurations at the protocol level.",
          "That does not mean any third-party CPMM creation form automatically handles every Token-2022 extension. The exact route, mint program and enabled extension set still need verification. The current Solana Launch Tools pool-only form documents compatible classic SPL support rather than promising universal Token-2022 deployment."
        ]
      },
      {
        "heading": "What AMM V4 is today",
        "paragraphs": [
          "AMM V4 is an older Raydium program originally designed with an OpenBook integration. Raydium documentation says the former order placement behavior is no longer active in the way it once was, but the program and pools remain operational. Its account structure differs from CPMM.",
          "AMM V4 should not be interpreted as a newer version of CPMM, nor should a V4 pool address be confused with a CPMM address. When reviewing an existing token market, check the owning program instead of relying on a dashboard label."
        ]
      },
      {
        "heading": "Token compatibility and extensions",
        "paragraphs": [
          "Raydium documents Token-2022 support for eligible CPMM mints but not for AMM V4 in its comparison. Extensions can alter transfer behavior, fees or account processing, so support has to be evaluated for the exact mint and instructions. Ordinary token visibility in a wallet is not a compatibility test.",
          "If your asset uses Token-2022, check the protocol's current allowlist or extension rules and the application route independently. A tool that only accepts classic SPL mints is not made Token-2022-compatible by showing a newer Raydium logo."
        ]
      },
      {
        "heading": "Pool-only versus pool-and-initial-buy",
        "paragraphs": [
          "The application keeps a CPMM Create Pool Only route distinct from an AMM V4 pool-and-initial-buy route. The first focuses on deploying a market with the chosen initial reserves. The second may include additional transactions by the owner within its configured workflow. These are different actions with different funding needs.",
          "An initial creator purchase is a real trade, not a creation fee or proof of third-party adoption. If you only want liquidity, don't add a purchase sequence simply to make a launch look busier. Review the wallet roles, required SOL and on-chain result of the exact route you choose."
        ]
      },
      {
        "heading": "How the initial ratio and LP tokens work",
        "paragraphs": [
          "In either constant-product market, the initial reserves influence the first quoted exchange rate. More tokens relative to the quote asset imply a different price than fewer tokens for the same quote amount. That ratio is a market input, not an appraisal of the entire token supply.",
          "Liquidity-provider rights are a separate part of the transaction. Check where LP ownership is issued and what it permits, including later withdrawals or any lock. A pool's existence does not automatically mean the creator has burned or locked withdrawal rights."
        ]
      },
      {
        "heading": "What about fees and account rent?",
        "paragraphs": [
          "CPMM and AMM V4 may use different on-chain accounts, protocol fees and initialization paths. Network fees, account rent and a third-party platform charge should be shown separately from the liquidity assets supplied. A route that includes optional initial buys can increase the amount of SOL needed.",
          "The development pricing reference has different base application charges for CPMM and AMM V4. Treat those as code-derived examples until actual production billing is verified. Consult the current Raydium fee comparison and review the signed transaction before assuming an all-in cost."
        ]
      },
      {
        "heading": "How to choose and verify the result",
        "paragraphs": [
          "For an existing compatible mint and a standard new pool, start by evaluating CPMM. Choose an AMM V4 path when you specifically need that program's supported route and understand its additional requirements. If you want to create a brand-new token on a launch curve, Raydium LaunchLab is a separate product.",
          "After creation, confirm the pool address, program ID, token pair, reserves and LP ownership. Save the original transaction signature. If the browser times out, check whether the transaction landed before submitting another pool creation."
        ]
      }
    ],
    "faq": [
      {
        "question": "Is AMM V4 newer than CPMM?",
        "answer": "No. AMM V4 is Raydium's older program; CPMM is currently the recommended default for standard new pool creation."
      },
      {
        "question": "Does Raydium CPMM support Token-2022?",
        "answer": "The protocol supports eligible Token-2022 configurations. Specific application forms and extensions may still be restricted."
      },
      {
        "question": "Is a CPMM pool the same as LaunchLab?",
        "answer": "No. LaunchLab starts a new token on a bonding curve and can later migrate to a CPMM pool."
      },
      {
        "question": "Does pool creation automatically lock liquidity?",
        "answer": "No. Verify the actual LP position and any separate locking or burning instructions."
      }
    ],
    "refs": [
      {
        "label": "Raydium: CPMM overview and AMM V4 comparison",
        "url": "https://github.com/raydium-io/raydium-docs-v1/blob/main/products/cpmm/overview.mdx"
      },
      {
        "label": "Raydium: Program addresses",
        "url": "https://github.com/raydium-io/raydium-docs-v1/blob/main/reference/program-addresses.mdx"
      },
      {
        "label": "Raydium: Fees by product",
        "url": "https://github.com/raydium-io/raydium-docs-v1/blob/main/reference/fee-comparison.mdx"
      }
    ],
    "relatedTools": [
      "raydium-pool-creator",
      "raydium-launchlab",
      "solana-liquidity-pool"
    ],
    "relatedGuides": [
      "how-to-create-a-raydium-liquidity-pool",
      "how-to-create-a-pumpswap-pool",
      "pump-fun-vs-raydium-launchlab"
    ],
    "action": {
      "href": "/raydium-pool-creator",
      "label": "Explore the Raydium CPMM creator",
      "description": "See what the existing pool-only form supports before choosing a venue."
    }
  }
] satisfies readonly PublicGuide[]
