/** Draft editorial content. Publication is disabled until review and domain verification. */
export type PublicToolContent = { slug: string; title: string; desc: string; tag: string; href?: string; action?: string; sections: string[][]; steps?: string[]; faq: string[][]; refs: string[][]; related: string[] }
export const publicToolContent: readonly PublicToolContent[] = [
  {
    "slug": "solana-token-creator",
    "title": "Solana Token Creator — SPL Token Maker",
    "desc": "Create a Solana SPL token with name, symbol, image, supply and decimals. Review mint and freeze authorities before signing in the existing token creator.",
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
      ],
      [
        "From draft details to an on-chain mint",
        "Start with the token program, then enter the name, ticker, description and image. The next screen is where supply, decimals and authorities deserve a second look. Don't rush through those settings: a typo in the display name is inconvenient, but an incorrect authority choice can affect what you are able to do later. Review the actual transaction cost before signing. Once the operation confirms, copy the mint address from the result rather than relying on the token name to find it."
      ],
      [
        "Why a token image may not show up immediately",
        "The image and symbol help people recognize a token, but they are not part of its unique identity. Wallets and explorers read metadata from their own services and may cache what they have already seen. If the image looks wrong, first check the metadata URI and the mint address in the transaction record; repeatedly creating new tokens will not fix a broken image reference. Use a stable asset URL and artwork you have the right to publish."
      ],
      [
        "Supply and decimals, with a practical example",
        "If you create one million tokens with nine decimal places, the supply is still one million displayed tokens; nine decimals simply allows smaller fractional transfers. Decimals do not multiply the number of tokens shown to users. Think through both settings before the mint is initialized, and decide whether anyone should retain mint authority to issue more later. A token with a fixed supply still needs an actual use case and market participants; supply alone tells you nothing about demand."
      ],
      [
        "Next step after creating a mint",
        "Check the transaction and mint address independently. If you need extensions such as on-mint metadata or transfer fees, compare the separate Token-2022 creator. To provide liquidity later, first confirm the chosen token program is supported by the intended pool route."
      ]
    ],
    "faq": [
      [
        "Can I create an SPL token without coding?",
        "The existing browser form provides a token creation workflow; a successful on-chain operation still requires proper authorization and transaction funding."
      ],
      [
        "Can I upload a Solana token image?",
        "Yes, the current form includes image upload or URI inputs. Verify that finalized metadata references the intended image."
      ],
      [
        "Does creating a token create liquidity?",
        "No. Mint creation and liquidity pool creation are separate operations."
      ]
    ],
    "refs": [
      [
        "Create a mint — Solana",
        "https://solana.com/developers/docs/tokens/basics/create-mint"
      ],
      [
        "Token programs — Solana",
        "https://solana.com/developers/docs/tokens"
      ]
    ],
    "related": [
      "token-2022-creator",
      "solana-token-metadata",
      "solana-token-burn"
    ],
    "steps": [
      "Open Create Token and select Classic SPL in the token-program step.",
      "Enter the token name, ticker and description, and upload a token image or use a supported image URI.",
      "Set supply and decimals. Review mint and freeze authority choices, then check the total cost.",
      "After confirmation, verify the mint address, program, supply and authorities on-chain."
    ]
  },
  {
    "slug": "token-2022-creator",
    "title": "Solana Token-2022 Creator",
    "desc": "Create a Solana Token-2022 mint with supported on-mint metadata and optional transfer fees. Check extension compatibility and authority settings first.",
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
      ],
      [
        "Pick the extensions before creating the mint",
        "Token-2022 is useful when a project genuinely needs an extension, not simply because it is newer. For example, on-mint metadata and transfer-fee configuration solve different problems and require different authority decisions. Choose only the options this creator actually exposes, then check whether your intended wallet, exchange or pool supports that exact combination. After creation, verify the owner program and initialized extensions on-chain. You cannot turn an existing classic SPL mint into a Token-2022 mint by changing its metadata."
      ],
      [
        "On-mint metadata versus classic SPL metadata",
        "Classic SPL tokens typically use a separate Metaplex metadata account. Token-2022 can instead initialize metadata directly on the mint through extensions. The app has a separate Token-2022 metadata-authority tool for supported on-mint edits, not a generic editor for all classic SPL tokens."
      ],
      [
        "What a Token-2022 transfer fee means for holders",
        "A Token-2022 transfer fee is configured on the token itself, not added by this website each time someone visits a page. Eligible transfers can withhold part of the transferred tokens under the configured basis-point rate and maximum; that amount is denominated in the token, not SOL. Holders should be able to understand the rule before transacting. Withdrawing accumulated withheld amounts is a separate authorized operation, and a token fee should never be confused with the platform's own creation or launch charge."
      ],
      [
        "Check wallet and pool compatibility",
        "Not every exchange or AMM accepts each Token-2022 extension. In particular, a classic SPL Raydium CPMM form should not be assumed to support an extension-bearing Token-2022 mint. Verify the exact protocol and extension combination before funding a launch or pool."
      ]
    ],
    "faq": [
      [
        "Can a classic SPL token be converted to Token-2022 in place?",
        "No. Its token program is part of the mint's identity."
      ],
      [
        "Does this creator include every Token-2022 extension?",
        "No. It supports selected metadata and transfer-fee features."
      ],
      [
        "Do all Solana pools support Token-2022?",
        "No. Compatibility depends on the protocol and specific extensions."
      ]
    ],
    "refs": [
      [
        "Token-2022 extensions — Solana",
        "https://solana.com/developers/docs/tokens/extensions"
      ],
      [
        "Transfer fees — Solana",
        "https://solana.com/developers/docs/tokens/extensions/transfer-fees"
      ]
    ],
    "related": [
      "solana-token-creator",
      "solana-token-metadata",
      "token-2022-transfer-fees"
    ],
    "steps": [
      "Open Create Token and select Token-2022 instead of Classic SPL.",
      "Enter token details, supply, decimals and supported on-mint metadata.",
      "If needed, configure the transfer-fee rate, maximum fee and available authorities.",
      "Review costs and verify the mint program and enabled extensions after confirmation."
    ]
  },
  {
    "slug": "solana-token-burn",
    "title": "Solana Token Burn Tool",
    "desc": "Burn SPL or Token-2022 tokens in an authorized wallet. Review partial or full-balance burns and irreversible supply changes.",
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
      ],
      [
        "Walk through a burn before signing",
        "The burn screen starts with the mint address and a source wallet you control. Once the token and balance have loaded, choose a specific quantity or the entire available balance. The important final check is not the button label; it is whether the mint, source account, displayed units and intended amount all match your decision. A successful burn removes those units permanently. Save the transaction signature and confirm the new token balance and mint supply before attempting another operation."
      ],
      [
        "Avoid the two most common burn mistakes",
        "First, check decimals. A token balance displayed in whole units may have a much larger raw integer amount on-chain, so the interface and token program must agree about the quantity. Second, check which token account is selected: similar tickers and images can refer to completely different mints. A partial burn leaves remaining tokens in the account, while a full-balance burn consumes the selected available amount. Neither can be undone by the wallet-recovery screen."
      ],
      [
        "Burning tokens is not burning LP tokens",
        "Token supply and pool ownership are different. An ordinary token burn does not automatically lock pool liquidity or change LP withdrawal permissions. Burning supply also does not guarantee an increase in token price. After a burn, verify the on-chain supply and source balance."
      ]
    ],
    "faq": [
      [
        "Can I burn Token-2022 tokens?",
        "The existing burn screen supports eligible SPL and Token-2022 burns with valid account authorization."
      ],
      [
        "Can burned tokens be recovered?",
        "No. A confirmed token burn is irreversible."
      ],
      [
        "Does burning tokens guarantee price appreciation?",
        "No. Supply and market demand are distinct."
      ]
    ],
    "refs": [
      [
        "Burn tokens — Solana",
        "https://solana.com/developers/docs/tokens/basics/burn-tokens"
      ]
    ],
    "related": [
      "solana-token-creator",
      "solana-freeze-authority"
    ],
    "steps": [
      "Open Burn Tokens and enter the exact mint address.",
      "Review the source account and balance you are authorized to control.",
      "Select a partial amount or Burn Entire Balance and confirm decimals.",
      "Confirm the transaction and check the resulting supply. Burns are irreversible."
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
    "title": "Token-2022 Metadata Editor",
    "desc": "Update supported on-mint Token-2022 name, symbol or URI fields with the current metadata authority; review irreversible revocation.",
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
      ],
      [
        "Before changing a token's public details",
        "The existing metadata screen is for supported Token-2022 on-mint fields. If you need to correct a name, symbol or URI, begin by confirming the mint and current update authority, then check what the new URI actually serves. An image or description hosted somewhere else may change independently of the on-chain pointer. After the update, inspect the transaction and on-mint data rather than assuming every wallet will refresh immediately. Revoking update authority is a separate, permanent decision and should come only after those details are checked."
      ],
      [
        "Authority and permanence",
        "An update requires the correct metadata update authority. Token ownership does not automatically grant this permission. Permanent authority revocation prevents later metadata edits. Verify the URI points to valid project information before revoking the ability to change it."
      ]
    ],
    "faq": [
      [
        "Can this edit any classic SPL token?",
        "No. This specific tool covers supported Token-2022 on-mint metadata."
      ],
      [
        "Does a name change alter the mint address?",
        "No."
      ],
      [
        "Can a revoked metadata update authority be restored?",
        "No. Revocation is permanent."
      ]
    ],
    "refs": [
      [
        "On-mint metadata — Solana",
        "https://solana.com/developers/docs/tokens/extensions/metadata"
      ]
    ],
    "related": [
      "token-2022-creator",
      "solana-token-creator"
    ],
    "steps": [
      "Open the Token-2022 Metadata Authority tool and enter the mint.",
      "Provide the current authorized metadata update wallet.",
      "Choose name, symbol or URI to update, or review permanent revocation.",
      "Verify the finalized on-mint metadata state."
    ]
  },
  {
    "slug": "token-2022-transfer-fees",
    "title": "Token-2022 Transfer Fee Withdrawal",
    "desc": "Inspect withheld Token-2022 transfer fees and review authorized withdrawal to an eligible token account.",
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
      ],
      [
        "What are Token-2022 withheld transfer fees?",
        "The Token-2022 transfer-fee extension can withhold part of a transfer in units of the token being transferred. This is distinct from the Solana network fee, which is paid in SOL. Fee rate, maximum fee and withheld amounts are separately recorded on token-program accounts."
      ],
      [
        "Who can withdraw withheld fees?",
        "Only the configured withdrawal authority may authorize fee withdrawal. Moving withheld fees is not the same as changing the fee rate, and it is not permission to withdraw ordinary holder balances. The app exposes an authorized Token-2022 withheld-fee workflow."
      ]
    ],
    "faq": [
      [
        "Are withheld fees denominated in SOL?",
        "Not generally. They are withheld in units of the affected token."
      ],
      [
        "Can any holder withdraw them?",
        "No, the configured fee withdrawal authority must authorize withdrawal."
      ]
    ],
    "refs": [
      [
        "Transfer fees — Solana",
        "https://solana.com/developers/docs/tokens/extensions/transfer-fees"
      ]
    ],
    "related": [
      "token-2022-creator",
      "solana-token-metadata"
    ],
    "steps": [
      "Identify the Token-2022 mint with the transfer-fee extension.",
      "Inspect the withheld amount and configured withdrawal authority.",
      "Review the destination token account and the authorized operation.",
      "Confirm and check resulting balances on-chain."
    ]
  },
  {
    "slug": "pump-fun-token-creator",
    "title": "Pump.fun Token Creator",
    "desc": "Open the actual Pump.fun token creation form. Review token name, symbol, image upload, bonding-curve launch costs and on-chain confirmation.",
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
      ],
      [
        "What you'll enter on the Pump.fun launch screen",
        "The current launch form collects token details such as a name, symbol, description and artwork before moving to review and confirmation. You can prepare these details without sending a transaction. Use that review step to confirm the image, spelling and intended launch settings; changing a name later does not change which mint was created. The launch path is separate from the generic SPL creator, so use the Pump.fun workflow when you actually want to launch through that venue."
      ],
      [
        "Pump.fun bonding curves versus a standard mint",
        "A Pump.fun token launch follows the venue's bonding-curve process rather than only initializing a standalone SPL mint. The mint address, curve and any later destination pool are distinct on-chain states. Confirm each record rather than assuming a token has graduated just because its creation completed."
      ],
      [
        "Check the real cost and the resulting market",
        "A launch can involve a platform charge, Solana transaction fees, account rent and venue-specific costs. Those are not interchangeable, and a quoted base fee does not necessarily describe the final amount. Before approving, verify the cost displayed by the application and the token details being submitted. After confirmation, check the minted token and venue state independently. Creating a token or executing an initial buy does not establish organic demand, a guaranteed listing or a predictable graduation date."
      ]
    ],
    "faq": [
      [
        "Does this tool include token image upload?",
        "The existing Pump.fun token-details form includes an image field."
      ],
      [
        "Does token creation guarantee a liquidity pool?",
        "No. Bonding-curve state and any later graduation must be verified separately."
      ],
      [
        "Is the base platform fee the total cost?",
        "No. Network, protocol and other requirements may add to it."
      ]
    ],
    "refs": [
      [
        "Pump.fun official platform",
        "https://pump.fun/"
      ],
      [
        "Solana mint documentation",
        "https://solana.com/developers/docs/tokens/basics/create-mint"
      ]
    ],
    "related": [
      "solana-token-creator",
      "raydium-launchlab",
      "solana-liquidity-pool"
    ],
    "href": "/dashboard/pumpfun",
    "action": "Open Pump.fun token form",
    "steps": [
      "Open the Pump.fun form and choose Launch Token Only.",
      "Enter the name, symbol, description and a token image.",
      "Review venue, network and platform costs for the intended token launch.",
      "Verify the confirmed mint and launch records after any authorized submission."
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
    "title": "Raydium CPMM Pool Creator",
    "desc": "Create a Raydium CPMM liquidity pool using the existing pool-only form. Review token compatibility, initial liquidity and costs.",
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
      ],
      [
        "What the CPMM pool-only screen actually does",
        "The dedicated pool-only path begins by identifying the token, checking the relevant pool inputs and reviewing the amounts to be supplied. It is not the same workflow as creating a token, and it is not an instruction to bundle first buys. Pay particular attention to the token program and mint addresses before continuing: a pool route that supports a classic SPL token should not be assumed to accept every Token-2022 extension. Once a transaction confirms, verify the pool address and the resulting liquidity position, not only the success message."
      ],
      [
        "Separate funds committed to the pool from charges",
        "When you seed a pool, the token and SOL amounts you contribute are liquidity assets, not a flat payment to the website. They can fluctuate in value and may be exposed to trading and smart-contract risk. The platform's pool-creation fee, network transaction fee, account rent and any protocol-specific charge are separate categories. Review the entire transaction before signing and retain records of the pool address and liquidity ownership. This distinction matters much more than a single advertised fee number."
      ],
      [
        "Pool price and LP ownership",
        "A constant-product pool calculates swaps from its reserves. The initial reserve ratio affects the starting exchange rate but does not establish fair value. Review who receives liquidity-provider ownership, the destination vaults and withdrawal permissions. Verify the actual pool address rather than relying only on a launch receipt."
      ],
      [
        "CPMM versus AMM V4 and PumpSwap",
        "These are distinct programs with different requirements. A token supported in one pool does not automatically work in another. Review protocol compatibility and the intended mint pair before depositing liquidity."
      ]
    ],
    "faq": [
      [
        "Is the Raydium CPMM form already in the app?",
        "Yes. The linked dashboard route opens the existing pool-only wizard."
      ],
      [
        "Is 0.09 SOL the whole pool cost?",
        "No. It is the reviewed base application fee, not liquidity, protocol costs or network charges."
      ],
      [
        "Are Token-2022 pools universally supported here?",
        "No general Token-2022 compatibility is claimed for the classic SPL CPMM path."
      ]
    ],
    "refs": [
      [
        "Raydium documentation",
        "https://docs.raydium.io/"
      ],
      [
        "Solana tokens",
        "https://solana.com/developers/docs/tokens"
      ]
    ],
    "related": [
      "solana-liquidity-pool",
      "pumpswap-pool-creator",
      "solana-token-creator"
    ],
    "steps": [
      "Open the CPMM Create Pool Only form.",
      "Enter the mint address of an existing compatible token and check its program.",
      "Review initial token and SOL liquidity, service charge and account costs.",
      "Verify the confirmed pool address, token pair and LP ownership after creation."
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
