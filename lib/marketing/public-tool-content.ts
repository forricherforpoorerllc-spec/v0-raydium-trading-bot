/** Draft editorial content. Publication is disabled until review and domain verification. */
export type PublicToolContent = { slug: string; title: string; desc: string; tag: string; href?: string; action?: string; sections: string[][]; faq: string[][]; refs: string[][]; related: string[] }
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
  },
  {
    "slug": "pump-fun-token-creator",
    "title": "Understanding Pump.fun Token Creation",
    "desc": "Learn how bonding-curve token launches differ from ordinary token minting, including metadata, fees and graduation.",
    "tag": "LAUNCH INFORMATION",
    "sections": [
      [
        "A launch is not just a token mint",
        "A bonding-curve launch combines token creation with a venue-specific trading mechanism. The curve and its account state govern how purchases and sales occur before graduation. Creating a mint through a standard SPL tool is a separate operation."
      ],
      [
        "Metadata and identity",
        "Token names, symbols, images and descriptions are public information. Check that they identify your own project and do not impersonate an existing asset. The mint address is the durable identifier even when other tokens have similar names."
      ],
      [
        "Fees and launch costs",
        "A launch can involve platform fees, protocol charges, account creation and network fees. A quoted service fee is not the total amount required. Review the actual venue and application terms before committing funds."
      ],
      [
        "What graduation means",
        "Graduation is a protocol-specific transition from the bonding curve to a destination market. Confirm the actual pool, mint pair and program through a trusted explorer. A successful token launch does not prove that a destination pool exists or that trading will be available."
      ],
      [
        "Market activity and risk",
        "Transaction activity does not establish independent demand. Do not use coordinated transactions to misrepresent a token's popularity, price or liquidity. Token buyers can lose their entire investment."
      ]
    ],
    "faq": [
      [
        "Does a new mint guarantee a liquid market?",
        "No. Venue rules and actual pool state determine availability."
      ],
      [
        "Are launch fees the same as network fees?",
        "No. Platform, protocol and network costs are separate."
      ]
    ],
    "refs": [
      [
        "Pump.fun",
        "https://pump.fun/"
      ],
      [
        "Solana token documentation",
        "https://solana.com/developers/docs/tokens"
      ]
    ],
    "related": [
      "solana-token-creator",
      "raydium-launchlab",
      "solana-liquidity-pool"
    ]
  },
  {
    "slug": "raydium-launchlab",
    "title": "Raydium LaunchLab Explained",
    "desc": "Compare standard bonding-curve launches, token program compatibility and the distinction between creation and pool graduation.",
    "tag": "LAUNCH INFORMATION",
    "sections": [
      [
        "How LaunchLab differs from a mint",
        "LaunchLab is a venue-specific launch mechanism rather than a standalone SPL minting instruction. The launch program defines the curve configuration and associated accounts. The current application contains a standard LaunchLab form; it is not evidence that all custom curve configurations are supported."
      ],
      [
        "Token program compatibility",
        "A token's owner program and enabled extensions determine its compatibility. Check the launch venue's actual requirements. Do not assume a Token-2022 extension works simply because a classic SPL token does."
      ],
      [
        "Graduation and pool verification",
        "A bonding curve reaching its threshold does not by itself identify the final pool address. Check the finalized on-chain state and destination pool program. A receipt that confirms mint creation may not confirm the destination market."
      ],
      [
        "Cost and permissions",
        "Distinguish the service charge from network and protocol costs. Read the recorded authority settings and understand whether future minting, freezing or metadata changes are permitted."
      ],
      [
        "Responsible launch information",
        "Explain the project, supply and permissions accurately. Do not present generated trade counts or activity controlled by one operator as proof of broad adoption."
      ]
    ],
    "faq": [
      [
        "Is LaunchLab identical to Pump.fun?",
        "No. They are different launch venues and may use different rules, programs and destination pools."
      ],
      [
        "Does creation establish a token value?",
        "No. Creation alone does not establish independent demand or market value."
      ]
    ],
    "refs": [
      [
        "Raydium documentation",
        "https://docs.raydium.io/"
      ],
      [
        "Solana token documentation",
        "https://solana.com/developers/docs/tokens"
      ]
    ],
    "related": [
      "pump-fun-token-creator",
      "raydium-pool-creator",
      "solana-token-creator"
    ]
  },
  {
    "slug": "solana-liquidity-pool",
    "title": "Solana Liquidity Pools",
    "desc": "Understand pool types, initial reserves, LP ownership and the costs involved in adding liquidity.",
    "tag": "LIQUIDITY INFORMATION",
    "sections": [
      [
        "What a liquidity pool is",
        "A liquidity pool holds assets used by an automated market maker. Its reserves and pricing rules affect the price available to a swap. A token mint and a pool are distinct on-chain accounts."
      ],
      [
        "Compare pool types",
        "Constant-product pools and other AMM designs use different account structures and pricing models. A venue can support multiple designs. Verify the actual program and pool type instead of treating all Raydium or PumpSwap pools as identical."
      ],
      [
        "Initial liquidity and ownership",
        "Assets deposited into a pool become liquidity, not simply a service fee. Understand how LP ownership and withdrawal rights work, and disclose those rights accurately. Initial reserve ratios can influence the displayed starting price; they do not establish fair value."
      ],
      [
        "Pool costs and risks",
        "Network charges, account rent, protocol fees and platform fees are different from the liquidity itself. Liquidity providers may experience losses, including price changes, impermanent loss and program risk."
      ],
      [
        "Read on-chain records",
        "Check the pool account, mint pair, vaults, LP ownership and current program. Transaction volume and wallet counts are not reliable stand-alone measures of independent demand."
      ]
    ],
    "faq": [
      [
        "Is initial liquidity a platform charge?",
        "No. It is capital deposited into the pool and subject to its rules."
      ],
      [
        "Can all token extensions be used in every pool?",
        "No. Compatibility depends on the program, token and extensions."
      ]
    ],
    "refs": [
      [
        "Raydium documentation",
        "https://docs.raydium.io/"
      ],
      [
        "Solana token documentation",
        "https://solana.com/developers/docs/tokens"
      ]
    ],
    "related": [
      "raydium-pool-creator",
      "pumpswap-pool-creator",
      "token-2022-creator"
    ]
  },
  {
    "slug": "raydium-pool-creator",
    "href": "/dashboard/create-pool?mode=pool",
    "action": "Open CPMM pool creator",
    "title": "Raydium Liquidity Pool Types",
    "desc": "Understand the distinction between Raydium CPMM and AMM V4 and review the requirements for ordinary pool creation.",
    "tag": "LIQUIDITY INFORMATION",
    "sections": [
      [
        "CPMM and AMM V4",
        "Raydium offers different pool implementations. The application currently has a classic SPL CPMM pool-only path. AMM V4 is a separate integration with different account requirements; do not assume all features are interchangeable."
      ],
      [
        "Classic SPL compatibility",
        "The existing creator explicitly states that Token-2022 pool deployment is unverified. A token's extensions and recorded program matter. Confirm compatibility before allocating liquidity."
      ],
      [
        "Platform fee and total cost",
        "The reviewed fee configuration lists 0.09 SOL for CPMM pool-only creation. Network costs, pool and vault rent, protocol charges and actual liquidity are separate. Production pricing must be confirmed before publication."
      ],
      [
        "Liquidity ownership and withdrawal",
        "Review LP token ownership and the rules of the actual pool. If withdrawal rights are permanently relinquished, that can prevent recovery of deposited assets. Do not describe liquidity as locked or burned unless the relevant transaction has been verified."
      ],
      [
        "Pool identification",
        "Verify the actual mint pair, pool address and owner program after creation. Check the confirmed status before retrying an uncertain operation."
      ]
    ],
    "faq": [
      [
        "Does this mean Token-2022 pools are supported?",
        "No. The current classic SPL pool path does not establish verified Token-2022 support."
      ],
      [
        "Are pool fees and liquidity the same?",
        "No. Liquidity is a deposit into the pool; platform and protocol fees are charges."
      ]
    ],
    "refs": [
      [
        "Raydium documentation",
        "https://docs.raydium.io/"
      ]
    ],
    "related": [
      "solana-liquidity-pool",
      "pumpswap-pool-creator",
      "solana-token-creator"
    ]
  },
  {
    "slug": "pumpswap-pool-creator",
    "title": "PumpSwap Liquidity Pools",
    "desc": "Review PumpSwap pool fundamentals, compatible token mints and the distinction between initial liquidity and fees.",
    "tag": "LIQUIDITY INFORMATION",
    "sections": [
      [
        "A market for an existing token",
        "PumpSwap pools represent a trading market rather than a new mint. A standalone pool can have different requirements from a pool created by graduation. The application contains a venue-specific form for existing compatible classic SPL mints."
      ],
      [
        "Token and account compatibility",
        "Check the token mint, token program and accounts before using a pool. An existing token name is not enough to identify the intended asset. Token-2022 support is not inferred from SPL support."
      ],
      [
        "Cost categories",
        "A pool may require token reserves, SOL reserves, account rent, network charges and a platform fee. The reviewed source has a base PumpSwap service charge of 0.045 SOL; this is not an all-in quote or independently verified production price."
      ],
      [
        "Pool ownership and risk",
        "Understand the withdrawal rules, LP ownership and possible losses before providing liquidity. A reserve balance is not a guarantee that a user can exit at the displayed price."
      ],
      [
        "Verification",
        "Confirm the exact pool address, mint pair, vaults and protocol program through a trusted explorer. Do not infer independent trading demand from transaction activity alone."
      ]
    ],
    "faq": [
      [
        "Is a PumpSwap pool identical to a bonding curve?",
        "No. A liquidity pool and a launch bonding curve are distinct mechanisms."
      ],
      [
        "Does pool creation prove the token is safe?",
        "No. Users must evaluate authority settings, ownership, liquidity and market risk independently."
      ]
    ],
    "refs": [
      [
        "Pump.fun",
        "https://pump.fun/"
      ],
      [
        "Solana token documentation",
        "https://solana.com/developers/docs/tokens"
      ]
    ],
    "related": [
      "solana-liquidity-pool",
      "raydium-pool-creator",
      "pump-fun-token-creator"
    ]
  },
  {
    "slug": "solana-wallet-tools",
    "title": "Solana Wallet and Session Safety",
    "desc": "Understand imported and temporary wallets, verified balances and why ownership and recovery terms matter.",
    "tag": "WALLET INFORMATION",
    "sections": [
      [
        "Wallets and session references",
        "A wallet controls assets through signing credentials. A session reference identifies application state; it is not a substitute for independent control of a wallet. Protect both and never share private keys in support messages."
      ],
      [
        "Imported and generated wallets",
        "Imported wallets and temporary platform-generated wallets have different custody and recovery arrangements. Review the actual service terms and consent prompts before using either. Do not assume the platform is fully noncustodial."
      ],
      [
        "Balance verification",
        "The dashboard reads balances for existing sessions. RPC failures can make values unavailable or stale; an unavailable value is not a zero balance. Confirm important balances on-chain."
      ],
      [
        "Costs and reserves",
        "Spendable SOL can differ from the raw balance because of fees and account requirements. A pending transfer may not be finalized. Review the actual status before taking another action."
      ],
      [
        "Protect your access",
        "Store access and wallet credentials securely, understand retention and recovery conditions, and verify the recipient of any transfer. No recovery process should redirect assets away from their rightful owner without authorization."
      ]
    ],
    "faq": [
      [
        "Is a session code a wallet private key?",
        "No. They serve different purposes."
      ],
      [
        "Does an unavailable balance mean the wallet is empty?",
        "No. Confirm current on-chain data."
      ]
    ],
    "refs": [
      [
        "Solana accounts documentation",
        "https://solana.com/developers/docs/core/accounts"
      ]
    ],
    "related": [
      "wallet-recovery",
      "solana-token-creator"
    ]
  },
  {
    "slug": "wallet-recovery",
    "title": "Solana Wallet Recovery and Access",
    "desc": "Learn how to distinguish session restoration, owned-wallet recovery, rent refunds and confirmed transaction reconciliation.",
    "tag": "WALLET INFORMATION",
    "sections": [
      [
        "Restore access versus recover assets",
        "Restoring a session opens existing application state. Recovering funds is a distinct operation that can involve on-chain transactions. A session reference does not itself establish ownership of all associated wallets."
      ],
      [
        "Check outstanding transactions",
        "Before repeating an operation, verify any previously submitted transaction and its final status. An interruption in the interface does not establish that a transaction failed."
      ],
      [
        "Understand temporary wallet terms",
        "Generated wallets may have a temporary retention and recovery policy. Imported wallets should remain under their rightful owner's control. Read the actual consent and recovery terms before using the service; do not rely on an assumed time window or an unconditional recovery promise."
      ],
      [
        "Rent and account closure",
        "Closing an eligible empty token account can recover its rent deposit. It is different from burning a token. Ensure the account is eligible, that the action is authorized and the recipient is correct."
      ],
      [
        "Verify recovery results",
        "Review the final transaction receipt and destination address. A recovery operation must be authorized by the rightful owner and must not result in an undisclosed transfer. Never send your private key to someone offering support."
      ]
    ],
    "faq": [
      [
        "Can a confirmed token burn be reversed through recovery?",
        "No. Token burns and wallet recovery are separate."
      ],
      [
        "Should I repeat a recovery when the interface times out?",
        "Check the original transaction and session status before retrying."
      ]
    ],
    "refs": [
      [
        "Solana accounts documentation",
        "https://solana.com/developers/docs/core/accounts"
      ]
    ],
    "related": [
      "solana-wallet-tools",
      "solana-token-burn"
    ]
  },
  {
    "slug": "solana-volume-bot",
    "title": "Solana Volume Bot: Feature Information",
    "desc": "The existing Volume Bot includes automated transaction sessions. Learn what reported trading volume measures and why self-controlled activity does not establish independent demand.",
    "tag": "MARKET EDUCATION",
    "sections": [
      [
        "What reported volume measures",
        "Trading volume measures executed activity during a given time window. Different data services may aggregate venues and pairs differently. It does not directly measure how many independent people want to buy a token."
      ],
      [
        "Activity is not independent demand",
        "Transactions among wallets controlled by the same person can inflate activity without creating genuine independent demand. More transactions, addresses or reported makers are not proof of a wider user base."
      ],
      [
        "Wash trading and market integrity",
        "Trading against oneself or coordinating trades to create misleading market signals may violate applicable rules or laws. Do not use automated activity to misrepresent a token's popularity, liquidity or value."
      ],
      [
        "Interpreting charts responsibly",
        "Compare actual liquidity, ownership and concentration, disclosures, and independently observable activity. Even on-chain data can be misleading when the same operator controls multiple wallets. No metric by itself guarantees investment quality."
      ],
      [
        "Risk",
        "Automated transactions can incur fees, slippage and losses. They do not guarantee trending positions, returns or exit liquidity."
      ]
    ],
    "faq": [
      [
        "Does high reported volume prove broad adoption?",
        "No. The origin and independence of activity matter."
      ],
      [
        "Do more wallet addresses mean more people?",
        "Not necessarily. One person can control multiple addresses."
      ]
    ],
    "refs": [
      [
        "Solana transaction documentation",
        "https://solana.com/developers/docs/core/transactions"
      ]
    ],
    "related": [
      "solana-liquidity-pool",
      "solana-wallet-tools"
    ]
  }
]
export function getPublicTool(slug: string): PublicToolContent { const item=publicToolContent.find(p=>p.slug===slug); if(!item) throw new Error("Unregistered public tool: "+slug); return item }
