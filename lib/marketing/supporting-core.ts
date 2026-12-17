import type { SupportingPage } from "./supporting-types"
export const coreSupportingPages = [
  {
    "slug": "docs",
    "title": "Solana Launch Tools Documentation",
    "seoTitle": "Solana Launch Tools Documentation & Getting Started",
    "description": "Find the right Solana token creation, launchpad, liquidity, wallet and recovery workflow, with practical steps and links to relevant guides.",
    "eyebrow": "START HERE",
    "intro": "Choose the task you want to complete, then use the corresponding application screen. These notes explain the setup decisions and on-chain checks that matter before signing.",
    "links": [
      [
        "Create a token",
        "/solana-token-creator"
      ],
      [
        "Compare launch venues",
        "/supported-platforms"
      ],
      [
        "Browse the guides",
        "/guides"
      ]
    ],
    "sections": [
      {
        "heading": "Create a Solana token",
        "paragraphs": [
          "For a classic SPL mint, prepare a name, ticker, logo, supply, decimals and authority settings. The token creator provides the guided form; creating the mint itself does not open a trading market.",
          "Token-2022 offers optional extensions such as on-mint metadata and transfer fees. Pick it for an actual requirement, then verify whether the intended wallets and liquidity venues support those specific options."
        ],
        "links": [
          [
            "Token creation guide",
            "/guides/how-to-create-a-solana-token"
          ],
          [
            "SPL versus Token-2022",
            "/guides/spl-vs-token-2022"
          ]
        ]
      },
      {
        "heading": "Launch a new token or create an existing-token pool",
        "paragraphs": [
          "Pump.fun and Raydium LaunchLab begin new-token trading with their venue-specific bonding curves. The user creates a token as part of that launch flow, so they do not need a second standalone mint first.",
          "Raydium CPMM and PumpSwap pool creation begin with an existing compatible mint. You provide token and SOL liquidity; the initial reserve ratio influences the opening swap quote, not a guaranteed token valuation."
        ],
        "links": [
          [
            "Launchpad comparison",
            "/guides/pump-fun-vs-raydium-launchlab"
          ],
          [
            "Raydium CPMM pools",
            "/raydium-pool-creator"
          ],
          [
            "PumpSwap pools",
            "/pumpswap-pool-creator"
          ]
        ]
      },
      {
        "heading": "Manage the token after creation",
        "paragraphs": [
          "Authorized token operations include burning an owned balance, freezing or thawing eligible accounts, editing supported Token-2022 metadata and withdrawing eligible withheld transfer fees.",
          "Before changing permissions or burning tokens, confirm the full mint address and the signing authority. Certain changes cannot be reversed. A wallet's displayed symbol or image does not uniquely identify a mint."
        ],
        "links": [
          [
            "Manage token tools",
            "/tools#manage"
          ],
          [
            "Mint and freeze authority",
            "/guides/solana-mint-vs-freeze-authority"
          ]
        ]
      },
      {
        "heading": "Monitor wallets and recover a session",
        "paragraphs": [
          "Trading sessions can use several wallets with separate balances. Dashboard events are helpful operational signals, but finalized transactions and wallet balances establish what happened on-chain.",
          "If you lose the session view, look for its existing recovery workflow before creating another session. Restoring the view does not reverse finalized trades; eligible account closure or funds recovery are separate authorized operations."
        ],
        "links": [
          [
            "Session wallets",
            "/solana-wallet-tools"
          ],
          [
            "Session recovery",
            "/wallet-recovery"
          ],
          [
            "Wallet safety",
            "/wallet-safety"
          ]
        ]
      },
      {
        "heading": "Understand costs and verify the result",
        "paragraphs": [
          "Platform service fees, network execution fees, rent, optional creator purchases and liquidity deposits are separate. Pool liquidity is trading capital exposed to risk, not simply a service charge.",
          "Save signatures and verify the mint, pool program or recipient address in a trusted Solana explorer. The preview pricing page shows development-source charges, not a confirmed production quote."
        ],
        "links": [
          [
            "Fee reference",
            "/pricing"
          ],
          [
            "Creation cost guide",
            "/guides/solana-token-creation-cost"
          ]
        ]
      }
    ]
  },
  {
    "slug": "supported-platforms",
    "title": "Solana Launch and Liquidity Platforms",
    "seoTitle": "Solana Platforms: Raydium, Pump.fun & PumpSwap",
    "description": "Compare Solana token launch and liquidity routes: Raydium LaunchLab, CPMM, AMM V4, Pump.fun and PumpSwap, plus token compatibility and session routing.",
    "eyebrow": "VENUES & COMPATIBILITY",
    "intro": "Each launch and liquidity route serves a different purpose. The best place to begin depends on whether you already have a token, how the initial market should work and which token program it supports.",
    "links": [
      [
        "Launch a new token",
        "/tools#launch"
      ],
      [
        "Create a liquidity pool",
        "/raydium-pool-creator"
      ],
      [
        "Compare launchpads",
        "/guides/pump-fun-vs-raydium-launchlab"
      ]
    ],
    "sections": [
      {
        "heading": "Raydium LaunchLab",
        "paragraphs": [
          "The reviewed LaunchLab form creates a new token on Raydium's standard SOL-based bonding curve and supports an optional creator purchase. It does not offer every advanced curve and vesting feature available in Raydium's wider ecosystem.",
          "Once a launch satisfies its graduation rules and the migration is finalized, it can transition to a Raydium CPMM pool. Token creation alone does not mean the destination market already exists."
        ],
        "links": [
          [
            "LaunchLab tool",
            "/raydium-launchlab"
          ],
          [
            "LaunchLab comparison",
            "/guides/pump-fun-vs-raydium-launchlab"
          ]
        ]
      },
      {
        "heading": "Pump.fun",
        "paragraphs": [
          "Pump.fun also creates new tokens and begins trading on a bonding curve, but it uses its own venue rules and market state. Application service charges and the venue's own current fees should be assessed separately.",
          "Eligible Pump.fun tokens can migrate to PumpSwap after the venue's graduation requirements are met. A separate pool for a similarly named token is not automatically the canonical graduation destination."
        ],
        "links": [
          [
            "Pump.fun creator",
            "/pump-fun-token-creator"
          ],
          [
            "Meme coin launch guide",
            "/guides/how-to-create-a-solana-meme-coin"
          ]
        ]
      },
      {
        "heading": "Raydium CPMM and AMM V4",
        "paragraphs": [
          "Raydium CPMM creates a constant-product market for an existing compatible token. The app's pool-only route focuses on initial liquidity, not a launchpad mint or a sequence of initial buyers.",
          "AMM V4 is a separate, older Raydium pool program. Its accounts and compatibility differ, and the application's pool-and-initial-buy workflow has distinct funding requirements. Choose the actual supported route, not whichever label sounds newest."
        ],
        "links": [
          [
            "Raydium pool creator",
            "/raydium-pool-creator"
          ],
          [
            "CPMM versus AMM V4",
            "/guides/raydium-cpmm-vs-amm-v4"
          ]
        ]
      },
      {
        "heading": "PumpSwap pools",
        "paragraphs": [
          "A standalone PumpSwap pool pairs an existing compatible token with a funded quote asset, commonly SOL. The token creator and the liquidity pool creator are distinct operations.",
          "Creating another pool for a mint does not make it the official migration pool of an earlier Pump.fun launch. Verify the mint, token pair, owning program and canonical pool address before sharing a trading link."
        ],
        "links": [
          [
            "PumpSwap pool creator",
            "/pumpswap-pool-creator"
          ],
          [
            "PumpSwap guide",
            "/guides/how-to-create-a-pumpswap-pool"
          ]
        ]
      },
      {
        "heading": "Token programs and trading routes",
        "paragraphs": [
          "Classic SPL and Token-2022 differ, and extension-bearing Token-2022 mints may not work in every pool creator. A protocol's support for selected extensions does not mean this application's form supports every configuration.",
          "The trading engine also contains Jupiter and Jito integrations for eligible swap and submission paths. Their presence does not imply all tokens or markets are available at every moment. Transaction counts and multiple session wallets are not proof of independent market demand."
        ],
        "links": [
          [
            "Token program comparison",
            "/guides/spl-vs-token-2022"
          ],
          [
            "Volume Bot information",
            "/solana-volume-bot"
          ]
        ]
      }
    ]
  },
  {
    "slug": "about",
    "title": "About Solana Launch Tools",
    "seoTitle": "About Solana Launch Tools: Product & Documentation",
    "description": "Learn what Solana Launch Tools does, how its guided token and launch workflows connect to educational pages, and why accurate on-chain verification matters.",
    "eyebrow": "ABOUT THE PRODUCT",
    "intro": "Solana Launch Tools combines token creation, selected launchpad and liquidity routes, and session management tools in a browser-based application. The website helps explain those workflows before a transaction is signed.",
    "links": [
      [
        "Explore the tools",
        "/tools"
      ],
      [
        "Read the guides",
        "/guides"
      ],
      [
        "Get started",
        "/docs"
      ]
    ],
    "sections": [
      {
        "heading": "The tools and the explanations have different jobs",
        "paragraphs": [
          "A tool screen prepares a supported on-chain operation. The public page explains what inputs it requires, which permissions matter and why the outcome should be verified from the actual transaction.",
          "The Guides library is educational rather than another trading dashboard. It covers token programs, authority management, liquidity, launch venues and what different trading metrics can and cannot establish."
        ],
        "links": [
          [
            "Tool directory",
            "/tools"
          ],
          [
            "Guide directory",
            "/guides"
          ]
        ]
      },
      {
        "heading": "Simple to start; technical where it matters",
        "paragraphs": [
          "A first-time creator should not need to memorize every Solana program name to choose a token creator or launchpad. The pages begin with the goal—create, launch, add liquidity or manage—then introduce the choices that affect it.",
          "Experienced users can inspect mint addresses, token programs, pool identifiers, authority settings and transaction signatures. The source on-chain records remain more authoritative than a screenshot or a marketing claim."
        ],
        "links": [
          [
            "Start with the documentation",
            "/docs"
          ],
          [
            "Supported platforms",
            "/supported-platforms"
          ]
        ]
      },
      {
        "heading": "Clear limits on what activity means",
        "paragraphs": [
          "Wallet count, transaction count and trade volume describe activity, not how many unrelated people are buying a token. Creating a token does not guarantee a listing; opening a liquidity pool does not guarantee a market value.",
          "The site distinguishes creator-controlled actions from independent market demand. It also separates platform charges, network fees, account rent and liquidity assets so users can understand what a transaction will actually do."
        ],
        "links": [
          [
            "Trading volume explained",
            "/guides/solana-trading-volume-explained"
          ],
          [
            "Pricing reference",
            "/pricing"
          ]
        ]
      },
      {
        "heading": "Independent protocol references",
        "paragraphs": [
          "The app supports workflows involving Solana programs and third-party venues such as Raydium and Pump.fun. Those protocols publish their own rules, fees and compatibility information, and their official sites should be checked before use.",
          "This website describes the reviewed application and links to official references. It is not a substitute for the underlying program rules, a legal disclosure or verification of the transaction that you authorize."
        ],
        "links": [
          [
            "Read official platform context",
            "/supported-platforms"
          ],
          [
            "Wallet safety",
            "/wallet-safety"
          ]
        ]
      }
    ]
  },
  {
    "slug": "wallet-safety",
    "title": "Wallet and Session Safety",
    "seoTitle": "Solana Wallet Safety: Keys, Sessions & Recovery",
    "description": "Protect Solana wallet signing keys, track session balances, distinguish generated and imported wallets, and verify recoveries and transaction outcomes.",
    "eyebrow": "KEYS & RECOVERY",
    "intro": "Token launches, pool deposits and trading sessions can move real assets. Check who controls each wallet, the exact address receiving funds and what the transaction is asking you to sign.",
    "links": [
      [
        "Wallet tools",
        "/solana-wallet-tools"
      ],
      [
        "Recovery overview",
        "/wallet-recovery"
      ],
      [
        "Get help",
        "/support"
      ]
    ],
    "sections": [
      {
        "heading": "Keep public addresses separate from private keys",
        "paragraphs": [
          "A public wallet address can identify token accounts and transactions. Private keys and seed phrases authorize spending and should not be shared in support chats, screenshots or public messages.",
          "Use a signing wallet you are authorized to operate. Consider separating limited project funds from your primary holdings. Before approving an operation, inspect the program, receiving address, assets and amounts."
        ],
        "links": [
          [
            "Wallet dashboard",
            "/solana-wallet-tools"
          ]
        ]
      },
      {
        "heading": "Generated and imported wallets have different roles",
        "paragraphs": [
          "A trading session may use temporary generated wallets and other credentials provided by the owner. Do not assume their custody, retention or recovery permissions are identical just because the dashboard lists both.",
          "Preserve the session reference and understand which wallet controls each balance. Recovery is limited to authorized and eligible assets; it is not a universal instruction that moves funds from any address."
        ],
        "links": [
          [
            "Session and wallet recovery",
            "/wallet-recovery"
          ]
        ]
      },
      {
        "heading": "Budget for the next transaction",
        "paragraphs": [
          "A raw SOL balance may include funds effectively needed for network execution, account deposits or accrued charges. Spending every lamport can leave insufficient SOL to close an account or complete an authorized follow-up operation.",
          "Keep records of funding, transfers, buys and sells, including signatures and intended destinations. Collection and distribution are actual on-chain movements, not merely status labels."
        ],
        "links": [
          [
            "Costs explained",
            "/pricing"
          ],
          [
            "Session wallets",
            "/solana-wallet-tools"
          ]
        ]
      },
      {
        "heading": "Check the chain before retrying",
        "paragraphs": [
          "A browser timeout or delayed RPC response does not prove a transaction failed. Check its signature and finalized balance changes before submitting another mint, pool, burn or sweep.",
          "Some on-chain actions are irreversible. A burn cannot be recovered, a completed trade cannot be undone by restoring a dashboard tab, and eligible account rent can only be returned under the applicable program rules."
        ],
        "links": [
          [
            "Burn guide",
            "/guides/how-to-burn-solana-tokens"
          ],
          [
            "Recovery guide",
            "/wallet-recovery"
          ]
        ]
      },
      {
        "heading": "Treat help requests carefully",
        "paragraphs": [
          "Public transaction signatures and wallet addresses can be useful when describing a problem. Private signing keys, seed phrases and full recovery credentials should never be sent to someone claiming to provide support.",
          "Before authorizing a sweep, confirm the source and destination. If a session appears missing, search its existing recovery route before creating a replacement session that might confuse your records."
        ],
        "links": [
          [
            "Troubleshooting",
            "/support"
          ]
        ]
      }
    ]
  }
] satisfies readonly SupportingPage[]
