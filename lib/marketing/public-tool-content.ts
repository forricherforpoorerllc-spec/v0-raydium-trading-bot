/** Draft editorial content. Publication is disabled until review and domain verification. */
export type PublicToolContent = { slug: string; title: string; desc: string; tag: string; href: string; action: string; sections: string[][]; faq: string[][]; refs: string[][]; related: string[] }
export const publicToolContent: readonly PublicToolContent[] = [
  {
    "slug": "solana-token-creator",
    "title": "Solana Token Creator",
    "desc": "Understand classic SPL token creation, metadata, supply, decimals and authority choices before creating a token.",
    "tag": "TOKEN CREATION",
    "href": "/dashboard/create-token",
    "action": "Open token creator",
    "sections": [
      [
        "What you configure",
        "A classic SPL mint records the token's decimals, supply and authorities. Name, symbol and artwork are metadata; the mint address is the on-chain identifier. The creator supports token details, authority choices and a review step. Check the spelling and units before signing, since some fields cannot be changed later."
      ],
      [
        "Before creating a token",
        "Choose a meaningful name and symbol, a total supply and the number of decimal places. Use artwork you have permission to publish. Prepare SOL for account creation and transaction fees, and verify any separate service charge. A new mint does not automatically have a market or liquidity pool."
      ],
      [
        "Understand your authorities",
        "Mint authority permits further issuance; freeze authority can restrict transfers from individual token accounts. Retaining either authority creates ongoing responsibilities. Revoking an authority is permanent. Do not promise a fixed supply or unrestricted transfers if the corresponding authority remains active."
      ],
      [
        "Verify the result",
        "Check the actual mint address and transaction status in a Solana explorer. Confirm the program, supply, decimals and authority settings independently. A token name or logo is not proof of identity or value. If an operation is interrupted, verify its status before retrying."
      ],
      [
        "SPL or Token-2022?",
        "Classic SPL is the established token program. Token-2022 supports additional extensions, but compatibility depends on the wallet, exchange and exact extension. Use the separate Token-2022 overview to review those differences. Do not assume every token is compatible with every liquidity venue."
      ]
    ],
    "faq": [
      [
        "Does creation automatically make a token tradable?",
        "No. A mint is not a market; liquidity and exchange compatibility are separate."
      ],
      [
        "Can a revoked authority be restored?",
        "No. Review authority settings before making an irreversible change."
      ]
    ],
    "refs": [
      [
        "Solana token documentation",
        "https://solana.com/developers/docs/tokens"
      ],
      [
        "Metaplex metadata documentation",
        "https://solana.com/developers/docs/tokens/metaplex"
      ]
    ],
    "related": [
      "token-2022-creator",
      "solana-token-metadata",
      "solana-token-burn"
    ]
  },
  {
    "slug": "token-2022-creator",
    "title": "Token-2022 Creator",
    "desc": "Compare Token-2022 on-mint metadata, transfer fees and authority options with classic SPL before choosing a standard.",
    "tag": "TOKEN STANDARDS",
    "href": "/dashboard/create-token",
    "action": "Open token creator",
    "sections": [
      [
        "How Token-2022 differs",
        "Token-2022 is a separate token program with extensions. The current creator includes on-mint metadata and configurable transfer fees. It does not mean every possible extension is supported. Choose the program based on the needs of the token and its intended integrations."
      ],
      [
        "Metadata and transfer fees",
        "On-mint metadata can hold token information directly. Transfer fees may be charged when tokens move, subject to the configured basis points and maximum amount. Make these conditions clear to anyone interacting with the token. A transfer-fee extension is not a guarantee of revenue."
      ],
      [
        "Compatibility comes first",
        "Check support for the exact extensions with wallets and protocols. The existing classic SPL pool creator must not be presented as a verified Token-2022 pool creator. Some protocol programs support particular extensions while others do not; application support can differ from protocol support."
      ],
      [
        "Authority review",
        "Review mint, freeze, metadata and fee authorities before signing. Revocation can permanently disable a future action. Keep records of the mint address and the permissions you actually hold."
      ],
      [
        "Verify on-chain state",
        "After creation, check the mint's owner program, decimals, supply and initialized extensions. Confirm fee settings and metadata separately from the display shown in a wallet."
      ]
    ],
    "faq": [
      [
        "Are all Token-2022 extensions available here?",
        "No. The current form supports specific metadata and transfer-fee options."
      ],
      [
        "Can a classic SPL mint be converted in place?",
        "The token program is part of the mint's identity; do not treat selecting another standard as editing an existing mint."
      ]
    ],
    "refs": [
      [
        "Solana Token-2022 extension guide",
        "https://www.solana-program.com/docs/token-2022/extensions"
      ]
    ],
    "related": [
      "solana-token-creator",
      "solana-token-metadata",
      "token-2022-transfer-fees"
    ]
  },
  {
    "slug": "solana-token-burn",
    "title": "Burn Solana Tokens",
    "desc": "Learn how authorized SPL and Token-2022 burns reduce token supply and why confirmed burns cannot be reversed.",
    "tag": "TOKEN MANAGEMENT",
    "href": "/dashboard/burn",
    "action": "Open token burn tool",
    "sections": [
      [
        "What a burn does",
        "A token burn decreases a token account's balance and the mint's total supply. It is different from sending a token to an address that nobody controls. Burning tokens does not create price appreciation or independent demand."
      ],
      [
        "Required authorization",
        "You need permission over the source account and a sufficient token balance. A mint authority alone does not necessarily authorize burning tokens held in someone else's account. Verify the mint and source account before approving a transaction."
      ],
      [
        "Review the amount",
        "Amounts displayed in wallets depend on decimals. Confirm the displayed quantity, the source balance and the effect on supply. Burning an entire balance is permanent and can have unintended consequences if the wrong mint or account is selected."
      ],
      [
        "Confirm the transaction",
        "A submitted transaction is not the same as a successful burn. Check the finalized transaction and the updated balance and supply. Do not repeat a submitted burn without checking its status."
      ],
      [
        "Token burns versus LP burns",
        "Burning a token reduces its supply. Burning liquidity provider tokens may have separate consequences for rights to withdraw liquidity. Review the pool's actual rules rather than treating the two operations as interchangeable."
      ]
    ],
    "faq": [
      [
        "Can burned tokens be recovered?",
        "A confirmed burn cannot be reversed."
      ],
      [
        "Does a burn guarantee a higher price?",
        "No. Supply and market demand are different; price can fall even when supply falls."
      ]
    ],
    "refs": [
      [
        "Solana burn instruction reference",
        "https://solana.com/developers/docs/tokens/basics/burn-tokens"
      ]
    ],
    "related": [
      "solana-token-creator",
      "solana-freeze-authority"
    ]
  },
  {
    "slug": "solana-freeze-authority",
    "title": "Solana Freeze Authority",
    "desc": "Understand authorized token-account freeze and thaw operations, their effect on transfers and permanent authority revocation.",
    "tag": "TOKEN MANAGEMENT",
    "href": "/dashboard/freeze",
    "action": "Review freeze authority",
    "sections": [
      [
        "What freeze authority controls",
        "A mint's freeze authority may freeze or thaw supported token accounts. A frozen account cannot perform normal transfers until it is thawed. This is an account-level state, not a general pause of the Solana network."
      ],
      [
        "Authorization matters",
        "Only use an authority you are entitled to control, for a documented purpose. Do not use freezes to mislead purchasers, confiscate assets or prevent legitimate exits. A token account's owner and the mint's freeze authority are distinct roles."
      ],
      [
        "Review before an operation",
        "Check the mint address, token program, recorded freeze authority and account state. Understand the consequences for affected users. A freeze must not be represented as revoking freeze authority; those are different operations."
      ],
      [
        "Thawing and permanent revocation",
        "An authorized thaw can restore normal transfers to a frozen account. Revoking the freeze authority is permanent and can leave already-frozen accounts unable to be thawed. Review account states before revocation."
      ],
      [
        "Verify and disclose",
        "Use a trusted explorer or protocol reference to check account status after confirmation. Clearly disclose retained freeze permissions and any actual restrictions to token users."
      ]
    ],
    "faq": [
      [
        "Is freezing an account the same as burning tokens?",
        "No. Freezing restricts account actions; burning reduces supply."
      ],
      [
        "Can the tool restore a revoked authority?",
        "No. Revocation is permanent."
      ]
    ],
    "refs": [
      [
        "Solana freeze account reference",
        "https://solana.com/developers/docs/tokens/basics/freeze-account"
      ]
    ],
    "related": [
      "solana-token-creator",
      "solana-token-burn"
    ]
  },
  {
    "slug": "solana-token-metadata",
    "title": "Token-2022 Metadata Authority",
    "desc": "Review supported on-mint metadata updates and the permissions needed to change or revoke Token-2022 metadata authority.",
    "tag": "TOKEN MANAGEMENT",
    "href": "/dashboard/token2022/metadata",
    "action": "Open metadata authority tool",
    "sections": [
      [
        "Identify the metadata model",
        "Solana token metadata may be held by a separate metadata program or directly on a Token-2022 mint. The existing metadata authority tool is specifically for supported on-mint Token-2022 operations. It is not a general classic SPL metadata editor."
      ],
      [
        "Check the update authority",
        "Only the correct authorized account may update mutable metadata. The mint address, update authority and token account ownership are separate concepts. Verify the authority before preparing a change."
      ],
      [
        "Review public information",
        "Names, symbols, URIs and descriptions may be displayed by other applications. Use accurate project identifiers and artwork you have rights to use. Do not impersonate another token, team or project."
      ],
      [
        "Permanent revocation",
        "Revoking metadata update authority can prevent future changes. Confirm that current metadata and its referenced resources are correct before taking an irreversible action."
      ],
      [
        "Verification",
        "Verify the on-chain record and transaction result. Wallets and explorers may cache displayed metadata, so the updated record and a refreshed user interface can appear at different times."
      ]
    ],
    "faq": [
      [
        "Does changing a name change the mint address?",
        "No. A mint address is the token's on-chain identifier."
      ],
      [
        "Can all SPL metadata be updated here?",
        "No. This page covers the supported Token-2022 on-mint metadata tool."
      ]
    ],
    "refs": [
      [
        "Solana Token-2022 metadata reference",
        "https://solana.com/developers/docs/tokens/extensions/metadata"
      ]
    ],
    "related": [
      "token-2022-creator",
      "solana-token-creator"
    ]
  },
  {
    "slug": "token-2022-transfer-fees",
    "title": "Token-2022 Transfer Fees",
    "desc": "Understand withheld Token-2022 transfer fees, withdrawal authority and the difference between token fees and SOL network costs.",
    "tag": "TOKEN MANAGEMENT",
    "href": "/dashboard/token2022/fees",
    "action": "Review withheld fees",
    "sections": [
      [
        "How withheld fees work",
        "The Token-2022 transfer-fee extension can withhold part of a transfer in token units. Fee parameters include a rate and a maximum. The withheld amount is not the same as a Solana network fee paid in SOL."
      ],
      [
        "Withdrawal authority",
        "Withheld-fee withdrawal is restricted to the authority configured for that purpose. Only collect fees you are authorized to withdraw. Token ownership alone does not grant this authority."
      ],
      [
        "Review the source and recipient",
        "Confirm the mint, eligible source accounts and intended recipient. Check that fees exist and the recorded authority matches before approving any operation. Do not mistake customer balances for withdrawable fees."
      ],
      [
        "Confirm results",
        "Review the confirmed transaction and resulting account balances. If an operation is pending, check its on-chain status before retrying. A successful withdrawal of withheld fees does not change the configured rate by itself."
      ],
      [
        "Disclose token fees",
        "Users should know whether transfers are subject to fees and what limits apply. The presence of a transfer-fee extension does not guarantee compatibility with every pool or wallet."
      ]
    ],
    "faq": [
      [
        "Are withheld fees SOL?",
        "They are denominated in the affected token, not necessarily SOL."
      ],
      [
        "Can anybody withdraw withheld fees?",
        "No. A valid configured withdrawal authority is required."
      ]
    ],
    "refs": [
      [
        "Solana transfer fee extension reference",
        "https://solana.com/developers/docs/tokens/extensions/transfer-fees"
      ]
    ],
    "related": [
      "token-2022-creator",
      "solana-token-metadata"
    ]
  }
]
export function getPublicTool(slug: string): PublicToolContent { const item=publicToolContent.find(p=>p.slug===slug); if(!item) throw new Error("Unregistered public tool: "+slug); return item }
