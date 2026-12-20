import type { SupportingPage } from "./supporting-types"
export const helpSupportingPages = [
  {
    "slug": "support",
    "title": "Help and Troubleshooting",
    "seoTitle": "Support for Solana Tokens & Wallet Sessions",
    "description": "Get help with token creation, launch and pool workflows, pending transactions, metadata and wallet session recovery. Contact support with public identifiers.",
    "eyebrow": "HELP AND TROUBLESHOOTING",
    "intro": "Most questions start with one of three records: the mint address, the session reference or the transaction signature. Use the original record to work out what happened before trying again.",
    "links": [
      [
        "Start with documentation",
        "/docs"
      ],
      [
        "Recovery options",
        "/wallet-recovery"
      ],
      [
        "Wallet and session tools",
        "/solana-wallet-tools"
      ]
    ],
    "sections": [
      {
        "heading": "A token or pool transaction looks stuck",
        "paragraphs": [
          "A browser error after signing does not always mean the transaction failed. If a signature was returned, check the original transaction in a trusted Solana explorer before submitting again.",
          "Creating a duplicate mint or pool is not the same as recovering the original. Note the exact mint, pool, program and visible error if you need to troubleshoot. Never share signing keys or secret recovery codes."
        ],
        "links": [
          [
            "Creating a token",
            "/guides/how-to-create-a-solana-token"
          ],
          [
            "Pool creation guide",
            "/guides/how-to-create-a-raydium-liquidity-pool"
          ]
        ]
      },
      {
        "heading": "My wallet shows the wrong image or symbol",
        "paragraphs": [
          "Names and logos are not unique token identifiers. Verify the mint address and the metadata location associated with that mint. Wallets and data services may cache old metadata even after a valid change.",
          "For Token-2022 edits, check the recorded metadata update authority and whether the original transaction finalized. Delayed image refresh is not a reason to create a second mint."
        ],
        "links": [
          [
            "Metadata editor",
            "/solana-token-metadata"
          ],
          [
            "SPL and Token-2022",
            "/guides/spl-vs-token-2022"
          ]
        ]
      },
      {
        "heading": "I cannot find an old trading session",
        "paragraphs": [
          "Look for the original session through the recovery workflow before starting another. A session view can be unavailable while its wallets remain on-chain, and restoring a screen does not reverse finalized trades.",
          "Review the eligible wallet balances, signer and intended recovery destination. Closing an eligible empty token account may return rent, but recovery cannot undo a burn or recreate assets that were spent."
        ],
        "links": [
          [
            "Recovery overview",
            "/wallet-recovery"
          ],
          [
            "Open recovery dashboard",
            "/dashboard/recover"
          ]
        ]
      },
      {
        "heading": "My launch has not graduated",
        "paragraphs": [
          "Pump.fun and Raydium LaunchLab begin with bonding-curve trading. Graduation depends on the selected venue's actual conditions and an on-chain migration, not simply on a successful token creation.",
          "Verify the current curve state and canonical destination pool address. A standalone market with a similar ticker is not evidence that a venue's migration finalized."
        ],
        "links": [
          [
            "Compare launch venues",
            "/guides/pump-fun-vs-raydium-launchlab"
          ],
          [
            "Supported platforms",
            "/supported-platforms"
          ]
        ]
      },
      {
        "heading": "I do not understand the amount being charged",
        "paragraphs": [
          "Network execution fees, account rent, application service charges, optional creator purchases and liquidity funding are separate amounts. A deposit of SOL into a pool is at-risk capital rather than a service fee.",
          "The pricing page shows the reviewed development-source configuration, not a verified production checkout quote. Confirm the signed transaction and current terms rather than relying on older screenshots."
        ],
        "links": [
          [
            "Pricing reference",
            "/pricing"
          ],
          [
            "Token creation costs",
            "/guides/solana-token-creation-cost"
          ]
        ]
      },
      {
        "heading": "How to contact support",
        "paragraphs": [
          "Contact Underdog Local INC at underdoglocalinc@gmail.com. Include the public transaction signature or mint address, the action you attempted, and the error shown. We do not promise a fixed response time.",
          "Use public transaction signatures and wallet addresses when documenting a problem. Never send seed phrases, private signing keys, full recovery credentials or encrypted wallet files to someone claiming to provide help."
        ],
        "links": [
          [
            "Wallet and session tools",
            "/solana-wallet-tools"
          ],
          [
            "Getting started",
            "/docs"
          ]
        ]
      }
    ]
  },
  {
    "slug": "changelog",
    "title": "Development Changelog",
    "seoTitle": "Product Changelog | Solana Token Tools",
    "description": "Read dated Solana Launch Tools development updates, including new token tools, public guides, responsive improvements and verification work.",
    "eyebrow": "DEVELOPMENT PREVIEW RECORD",
    "intro": "These notes describe verified work in the isolated development branch. They are not production release announcements or confirmation that unfinished features are available to the public.",
    "links": [
      [
        "Explore the tools",
        "/tools"
      ],
      [
        "View the guides",
        "/guides"
      ],
      [
        "Read documentation",
        "/docs"
      ]
    ],
    "sections": [
      {
        "heading": "December 17, 2026 — twelve educational guides",
        "paragraphs": [
          "Twelve original guides were added across token creation, launch and liquidity, and token management. The new guide directory has statically generated routes, metadata, internal links, structured data and official protocol references.",
          "The no-spend browser workflow passed the new public-route checks alongside existing dashboard regression tests. This was development-preview evidence, not a production release or live search result."
        ],
        "links": [
          [
            "Read the guide library",
            "/guides"
          ]
        ]
      },
      {
        "heading": "December 17, 2026 — clearer product copy",
        "paragraphs": [
          "The existing public tool pages were edited to explain what visitors can do, what the action requires and what to verify afterward. Pump.fun, LaunchLab, Raydium, PumpSwap and Token-2022 pages received more natural, task-focused editorial copy.",
          "Tool directory categories were made independent of changeable marketing labels. Mobile screenshots also drove improvements to copy length, page headers and navigation; none of those edits changed trading code."
        ],
        "links": [
          [
            "Tool directory",
            "/tools"
          ]
        ]
      },
      {
        "heading": "December 17, 2026 — preview performance checks",
        "paragraphs": [
          "A dedicated read-only GitHub Actions workflow measured the built homepage, Guides index and representative token creation guide. Each scored 100 in a single mobile Lighthouse laboratory run.",
          "The measured scores are development-preview lab evidence only, not field Core Web Vitals, real-user performance, live search results or a promise that future deployments will score identically."
        ],
        "links": [
          [
            "Getting started",
            "/docs"
          ]
        ]
      },
      {
        "heading": "What remains before publication",
        "paragraphs": [
          "Production fees, legal terms, privacy claims, verified support contact and domain ownership still require review and approval. Browser tests and source commits do not establish that a feature is deployed or available under final billing terms.",
          "No public launch date is stated here. This changelog will need a separate production release section after the owner approves a deployment and validates its actual outcomes."
        ],
        "links": [
          [
            "Understanding fees",
            "/pricing"
          ],
          [
            "Support and troubleshooting",
            "/support"
          ]
        ]
      }
    ]
  }
] satisfies readonly SupportingPage[]
