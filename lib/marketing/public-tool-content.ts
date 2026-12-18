/** Draft editorial content. Publication is disabled until review and domain verification. */
export type PublicToolContent = { slug: string; title: string; desc: string; tag: string; href?: string; action?: string; ctaTitle?: string; ctaText?: string; crumbLabel?: string; guideLead?: string; guideTitle?: string; sections: string[][]; steps?: string[]; faq: string[][]; refs: string[][]; related: string[] }
export const publicToolContent: readonly PublicToolContent[] = [
  {
    "slug": "solana-token-creator",
    "title": "Create a Solana Token",
    "desc": "Create a Solana SPL token without writing code. Set its name, logo, supply and decimals, choose mint and freeze authority settings, and mint it in a guided workflow.",
    "tag": "CREATE A SOLANA TOKEN",
    "href": "/dashboard/create-token",
    "action": "Create a Solana token",
    "sections": [
      [
        "Create a Solana token without writing code",
        "Start with the name, ticker and artwork for your project. The Solana Token Creator walks you through creating a classic SPL mint, setting its supply and choosing the authorities that control future changes. You don't need to write an on-chain program. You do need a wallet that can authorize the transaction and enough SOL for the required accounts and network fees."
      ],
      [
        "Choose a supply and decimals",
        "Supply answers how many tokens you intend to issue. Decimals determine how finely each token can be divided, not how many displayed tokens exist. For example, one million tokens with six decimals is still one million tokens; the smallest transferable units are simply smaller. Check both settings carefully before submitting because decimals are not a display preference you can change later for the same mint."
      ],
      [
        "Add your name, ticker, logo and description",
        "Enter the details you want holders to see. A unique logo and a clear description help people recognize your token, but neither replaces its mint address. Another token can reuse a name or ticker. Upload artwork you have permission to use, make sure any URL is stable and preview the result before creating the mint. Some wallets may take time to refresh token metadata after launch."
      ],
      [
        "Decide whether to keep mint authority",
        "Mint authority controls whether more tokens can be issued. Keep it if your project needs future issuance; revoke it if you're certain you want no further authorized minting. Revoking the authority is permanent, so check the supply and distribution plan first. A fixed supply is an on-chain permission setting, not a promise that the token will have a particular market value."
      ],
      [
        "Understand freeze authority before selecting it",
        "Freeze authority is separate from mint authority. Where supported, it can stop transfers from individual token accounts until an authorized thaw. That is a significant permission for anyone holding the token. If you retain it, explain why. If you revoke it, verify account state first because an already frozen account can be difficult or impossible to thaw after authority is gone."
      ],
      [
        "Review the cost and create your mint",
        "Confirm the token program, supply, decimals, metadata and authority choices on the final screen. SOL is required for network execution and newly created accounts, and any service charge should be displayed separately. Your token will have an on-chain mint address after a successful creation. That is not the same as listing the token on a marketplace or opening a liquidity pool."
      ],
      [
        "Verify and share the real token address",
        "Save the mint address and creation signature from the result. Check the mint's program owner, supply, decimals and current authorities in a trusted explorer. If a wallet doesn't show the logo immediately, compare the metadata reference rather than creating another token. If the browser times out, check the first transaction before resubmitting."
      ],
      [
        "Want to launch trading afterward?",
        "Mint creation gives you the asset, not an automatic exchange market. If you want people to swap it, look at a compatible Raydium or PumpSwap pool and decide what liquidity you're prepared to add. If you prefer an initial bonding-curve launch rather than a standard mint, compare Pump.fun and Raydium LaunchLab before starting."
      ]
    ],
    "faq": [
      [
        "Can I create an SPL token without coding?",
        "Yes. The token creator guides you through the standard minting fields and signing process."
      ],
      [
        "Can I add a logo and description?",
        "Yes. You can supply token artwork and metadata; the mint address remains the unique on-chain identifier."
      ],
      [
        "Can I change the token's decimals later?",
        "No. Choose the decimals carefully when the mint is created."
      ],
      [
        "Does creating a token make it tradable?",
        "No. A new mint is separate from a bonding-curve launch or liquidity pool."
      ],
      [
        "Is revoking mint authority reversible?",
        "No. Review your supply plan before permanently revoking it."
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
      "Open Create Token and select Classic SPL.",
      "Enter the name, ticker and image, then choose supply and decimals.",
      "Review mint and freeze authority settings and the amount of SOL required.",
      "Create the mint, then save and verify its address and transaction."
    ],
    "crumbLabel": "SPL Token Creator",
    "guideLead": "Choose a supply, add your artwork and decide who can issue or freeze tokens before you create the mint.",
    "ctaTitle": "Have your token details ready?",
    "ctaText": "Create a classic SPL token with a guided review of supply, decimals, artwork and authorities.",
    "guideTitle": "Before you create"
  },
  {
    "slug": "token-2022-creator",
    "title": "Solana Token-2022 Creator",
    "desc": "Create a Token-2022 token with on-mint metadata and optional transfer fees. Choose supported extensions, set the authorities, and mint from a guided form.",
    "tag": "TOKEN-2022 CREATOR",
    "href": "/dashboard/create-token",
    "action": "Create a Token-2022 token",
    "sections": [
      [
        "Create a Token-2022 token with more control",
        "Token-2022 is Solana's token program for mints that need additional features. The creator supports selected options such as on-mint metadata and transfer fees. You can still set a name, ticker, supply and decimals, but you'll also decide which extensions and authorities belong on the mint. Choose this path for a concrete feature you need—not simply because Token-2022 sounds newer."
      ],
      [
        "On-mint metadata or classic metadata?",
        "Classic SPL tokens commonly use a separate metadata account. Token-2022 can store supported metadata directly on the mint through its extension system. That can affect how other applications read the token's name, symbol and URI. Enter information you control and verify the correct update authority; a displayed image is not proof of who controls the mint."
      ],
      [
        "How optional transfer fees work",
        "With the transfer-fee extension, eligible token transfers can withhold a percentage of the transferred token amount, up to a configured maximum. The fee is denominated in the token, not SOL. The withdrawal authority is a separate permission for handling eligible withheld amounts. Make the rate and maximum clear to holders before they transact; transfer fees aren't the same as a platform launch charge."
      ],
      [
        "Choose authorities before signing",
        "Mint authority governs future issuance, freeze authority affects eligible token accounts, metadata authority handles supported field changes and fee authorities control relevant transfer-fee settings. These permissions do different jobs. Check which your project actually needs and who will hold them. Revoking an authority can permanently prevent future changes."
      ],
      [
        "Check wallet and exchange compatibility",
        "Not every wallet, swap program or liquidity pool supports every Token-2022 extension. A standard SPL pool form accepting the same ticker does not prove your Token-2022 mint is supported. Before creating a token intended for trading, verify your chosen venue's exact program and extension compatibility. Some extensions also affect account size and the SOL needed to initialize the mint."
      ],
      [
        "Finish creation and verify the extensions",
        "Review the token program, decimals, supply, extension settings and authorities before authorizing the transaction. After confirmation, inspect the mint on-chain to ensure the Token-2022 program owns it and the expected extensions are present. Record the fee rate, maximum and authority addresses where relevant. An existing classic SPL mint can't be converted in place simply by changing its metadata."
      ],
      [
        "What can you change afterward?",
        "The app includes separate management tools for supported Token-2022 metadata edits and for withdrawing eligible withheld transfer fees. Whether a future change is possible depends on the authority you kept and the extension's rules. Treat these as distinct operations rather than assuming a Token-2022 creator gives you permanent control over every setting."
      ]
    ],
    "faq": [
      [
        "Why choose Token-2022 over classic SPL?",
        "Use it when you need a supported extension, such as on-mint metadata or token-denominated transfer fees."
      ],
      [
        "Does the creator support every Token-2022 extension?",
        "No. Only the options exposed in the actual creator are supported."
      ],
      [
        "Can I convert a classic SPL token into Token-2022?",
        "No. You would need a new mint under the different token program."
      ],
      [
        "Will every Raydium or PumpSwap pool support it?",
        "No. Compatibility depends on the exact pool program and enabled extensions."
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
      "Choose Token-2022 in the Create Token workflow.",
      "Set your token details, supply, decimals and available metadata options.",
      "If needed, configure transfer fees and review every authority.",
      "Confirm the transaction, then verify the owner program and extensions on-chain."
    ],
    "crumbLabel": "Token-2022 Creator",
    "guideLead": "Choose the token extensions you actually need, then check where that token will be supported.",
    "ctaTitle": "Need Token-2022 features?",
    "ctaText": "Choose your supported extensions and review the token's permissions before creating the mint.",
    "guideTitle": "Choose your extensions"
  },
  {
    "slug": "solana-token-burn",
    "title": "Solana Token Burn Tool",
    "desc": "Burn Solana tokens from a wallet you control. Choose the mint and amount, confirm the permanent supply reduction, and verify the transaction on-chain.",
    "tag": "BURN SOLANA TOKENS",
    "href": "/dashboard/burn",
    "action": "Open token burn tool",
    "sections": [
      [
        "Burn tokens from a wallet you control",
        "Burning permanently removes a selected number of tokens from a token account and reduces the mint's total supply. It doesn't send the tokens to another wallet and it cannot be undone by a recovery tool. You can burn some of the available balance or the entire balance, provided your wallet has the right authorization."
      ],
      [
        "Find the right token first",
        "Copy the mint address rather than choosing by logo or ticker alone. Different tokens can share a symbol, and a burn on the wrong mint can't simply be reversed. The burn screen reads the token and eligible source balances so you can review what will be affected before signing."
      ],
      [
        "Choose a partial or full-balance burn",
        "If you want to reduce supply by a particular amount, enter the displayed token quantity and confirm that the decimals match the mint. If you mean to remove everything from that account, use the full-balance option and check the value shown. A large on-chain raw number can represent a much smaller displayed token amount when decimals are involved."
      ],
      [
        "Understand whose tokens you can burn",
        "Holding the mint authority doesn't give you the right to burn tokens from unrelated wallets. A burn requires the appropriate source-account owner or delegate authorization. Check the source account and transaction signer before proceeding. If you manage multiple wallets, make sure you selected the one whose balance is meant to change."
      ],
      [
        "Burning supply doesn't burn liquidity",
        "A token burn reduces circulating or held supply, depending on which account you use. Burning a liquidity-provider token is a different operation that can affect rights to withdraw from a pool. Neither action guarantees a higher token price, more buyers or a safer market. Be precise about which token was burned and what the chain shows."
      ],
      [
        "Confirm the result before moving on",
        "Once the burn transaction is finalized, verify both the source balance and the updated mint supply. Save the transaction signature. If the browser shows an error after signing, look up that original signature before sending another burn—the operation may already have succeeded."
      ]
    ],
    "faq": [
      [
        "Can I burn just part of my tokens?",
        "Yes. Choose a specific amount or the entire available balance."
      ],
      [
        "Can burned tokens be recovered?",
        "No. A finalized burn permanently reduces the token supply."
      ],
      [
        "Can I burn someone else's tokens?",
        "Not without the appropriate authorization over the source account."
      ],
      [
        "Does burning tokens guarantee a price increase?",
        "No. Market value depends on much more than supply."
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
      "Open Burn Tokens and enter the mint address.",
      "Review the source wallet and the tokens available to burn.",
      "Choose a partial quantity or the full balance and confirm the amount.",
      "Approve the burn and verify the resulting supply on-chain."
    ],
    "crumbLabel": "Burn Tokens",
    "guideLead": "Choose a token and quantity, check the wallet you control, and understand what a permanent burn changes.",
    "guideTitle": "Before you burn"
  },
  {
    "slug": "solana-freeze-authority",
    "title": "Solana Freeze Authority",
    "desc": "Freeze or thaw eligible token accounts using the mint’s freeze authority. Find the token, check account status, and submit an authorized change.",
    "tag": "FREEZE & THAW TOKENS",
    "href": "/dashboard/freeze",
    "action": "Open freeze & thaw tool",
    "steps": [
      "Open Freeze Authority and enter the mint address.",
      "Review the recorded authority and eligible account states.",
      "Select the intended freeze or thaw operation and provide an authorized signer.",
      "Confirm the transaction and verify each affected account on-chain."
    ],
    "sections": [
      [
        "Freeze or thaw eligible token accounts",
        "Solana freeze authority lets an authorized signer freeze eligible token accounts or thaw accounts that were previously frozen. When an account is frozen, ordinary token transfers from that account are restricted. A thaw can restore normal transfer behavior. These changes affect token accounts, not the entire Solana network or every wallet that happens to hold a similarly named token."
      ],
      [
        "Start with the exact mint address",
        "Enter the mint address to look up the token and relevant accounts. Don't rely on a ticker: unrelated tokens can share a name or symbol. Check which token program owns the mint and whether a freeze authority is still recorded. If that authority has been revoked, normal freeze or thaw operations may no longer be possible."
      ],
      [
        "Check who has permission to act",
        "The signer must control the mint's actual freeze authority. Owning tokens in a wallet doesn't give that wallet permission to freeze other accounts. The current interface asks for the appropriate authority credential to authorize an operation. Treat that credential like any other private key—don't send it to support or include it in a screenshot."
      ],
      [
        "Choose the accounts and action carefully",
        "Review which eligible accounts are selected and whether each is currently frozen. Freezing can stop an account owner from transferring their tokens, so use the operation only for an authorized, properly disclosed purpose. Thawing an account that has been frozen is a different transaction. Neither action reduces token supply or changes who owns the mint."
      ],
      [
        "Revoking authority isn't the same as thawing",
        "If you permanently revoke freeze authority, you generally can't get it back. That also means accounts already frozen may be left without a signer able to thaw them. Check account states before any revocation, and don't promise that the tool can restore an authority after it has been removed. Freeze, thaw and authority revocation are separate decisions."
      ],
      [
        "Verify the status after submission",
        "When the transaction finalizes, inspect the affected accounts in a trusted explorer to confirm their new state. If the browser times out, check the original signature rather than automatically sending the same command again. Share accurate information about any freeze restrictions your token retains."
      ]
    ],
    "faq": [
      [
        "Does freezing an account destroy its tokens?",
        "No. It restricts eligible transfers; burning is the operation that permanently reduces supply."
      ],
      [
        "Can any token holder freeze accounts?",
        "No. A signer must control the mint's recorded freeze authority."
      ],
      [
        "Can I undo a freeze?",
        "An authorized thaw can reverse a freeze while the required authority remains available."
      ],
      [
        "Can I restore a revoked freeze authority?",
        "No. Permanent revocation can also leave previously frozen accounts unable to be thawed."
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
    ],
    "crumbLabel": "Freeze Authority",
    "guideLead": "Check which accounts can be frozen, who controls that permission and what it takes to thaw them.",
    "guideTitle": "Check your authority"
  },
  {
    "slug": "solana-token-metadata",
    "title": "Token-2022 Metadata Editor",
    "desc": "Update supported Token-2022 name, ticker, and metadata URI fields with the proper authority. See what can be changed and how to verify the update.",
    "tag": "EDIT TOKEN METADATA",
    "href": "/dashboard/token2022/metadata",
    "action": "Open metadata authority tool",
    "sections": [
      [
        "Update your Token-2022 token details",
        "Need to correct a token's name, ticker or metadata link? The editor handles supported metadata fields stored on a Token-2022 mint. You can review the existing values, make an authorized change and confirm the new on-chain record. This is not a universal editor for every classic SPL token, which may use a different metadata program."
      ],
      [
        "Find the mint and update authority",
        "Start with the exact Token-2022 mint address. The metadata update authority—not simply the token owner—must authorize mutable metadata changes. Check which authority is recorded before preparing the edit. If update authority was permanently revoked, the normal authorized update route is no longer available."
      ],
      [
        "Choose what actually needs changing",
        "A name or symbol changes how wallets may label the asset; it doesn't create a new mint or move balances. The URI can point to off-chain information such as the project's description and image. Make sure that destination works, is trustworthy and contains what you intend to publish. If you only need a new image, check whether the URI or the content it serves is what must change."
      ],
      [
        "Know what revocation means",
        "Keeping metadata update authority lets the approved signer make future supported changes. Permanently revoking it can prevent corrections later, even for an accidental typo or broken URI. Finish your review of the fields and linked content before deciding to lock that permission."
      ],
      [
        "Don't confuse metadata with mint controls",
        "Changing a token's displayed name is not the same as changing supply, transfer fees or freeze authority. Each permission has its own rules. The metadata editor is for the supported on-mint fields; use the appropriate token-management tool for any separate operation."
      ],
      [
        "Verify the result in the right place",
        "After submitting, check the transaction and the Token-2022 mint's metadata on-chain. Wallets and explorers may show cached artwork for a while, so a delayed display refresh isn't necessarily a failed update. If the original transaction is still pending, check its status before repeating the change."
      ]
    ],
    "faq": [
      [
        "Can I edit the name of any classic SPL token here?",
        "No. This screen is for supported Token-2022 on-mint metadata."
      ],
      [
        "Will changing the name change the mint address?",
        "No. The mint address remains the token's unique on-chain identifier."
      ],
      [
        "Can I update metadata after revoking authority?",
        "Not through the revoked authority. Treat permanent revocation as irreversible."
      ],
      [
        "Why does my wallet still show the old logo?",
        "Wallets may cache metadata. Check the on-chain URI and allow the display service to refresh."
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
      "Open Token-2022 Metadata and enter the mint address.",
      "Verify the recorded metadata update authority.",
      "Choose the name, ticker or URI change and review the final values.",
      "Confirm the operation and inspect the updated on-chain metadata."
    ],
    "crumbLabel": "Edit Token Metadata",
    "guideLead": "Change supported Token-2022 display details with the correct authority, then check what the chain actually recorded.",
    "guideTitle": "Before you edit"
  },
  {
    "slug": "token-2022-transfer-fees",
    "title": "Token-2022 Transfer Fee Withdrawal",
    "desc": "Check and withdraw withheld Token-2022 transfer fees when you control the required authority. Review the amounts, recipients, and on-chain result.",
    "tag": "TOKEN TRANSFER FEES",
    "href": "/dashboard/token2022/fees",
    "action": "Review withheld fees",
    "sections": [
      [
        "Collect eligible Token-2022 transfer fees",
        "A Token-2022 mint can be configured to withhold a small amount of the token when eligible transfers occur. The withheld amount belongs to the fee mechanism defined by that mint, not to Solana's network fee system. If you control the correct withdrawal authority, the fee tool can help review and withdraw eligible accumulated amounts."
      ],
      [
        "Understand what gets withheld",
        "Transfer fees are calculated in units of the token being transferred, using a configured rate and maximum. That is different from the SOL required to submit a blockchain transaction. For example, a token transfer may result in a smaller amount reaching its recipient because some tokens are withheld under the mint's rules. Don't label these as SOL network charges."
      ],
      [
        "Check the mint and available fees",
        "Enter the exact Token-2022 mint and inspect its transfer-fee configuration. Review the recorded fee amounts and where they are currently held. An ordinary user's token balance isn't the same thing as a fee balance available for withdrawal. If no eligible fees are present, there may be nothing to collect."
      ],
      [
        "Use the right withdrawal authority",
        "Only the configured authority can authorize the applicable fee-withdrawal operation. Holding the token, controlling the mint's display name or being the owner of an unrelated wallet does not automatically grant that permission. Choose an eligible destination token account that matches the mint and review the signer before submitting."
      ],
      [
        "Withdrawing fees doesn't change the rate",
        "A fee withdrawal moves eligible withheld tokens according to the program's rules. It doesn't automatically change the transfer fee charged to future users. Changing fee settings is a separate authority-controlled action. Make the rate and maximum clear to token holders, and check protocol compatibility before relying on transfer fees for any market."
      ],
      [
        "Confirm the withdrawal on-chain",
        "Save the transaction signature and check the updated withheld amount and recipient balance after finalization. If the interface disconnects, verify the original transaction before retrying. A wallet showing no change immediately may simply be waiting for updated on-chain data."
      ]
    ],
    "faq": [
      [
        "Are Token-2022 withheld fees paid in SOL?",
        "No. They are typically withheld in units of the token being transferred; Solana network fees are separate."
      ],
      [
        "Can every token holder withdraw withheld fees?",
        "No. The mint's configured withdrawal authority controls the withdrawal."
      ],
      [
        "Does a withdrawal turn off future transfer fees?",
        "No. Withdrawing withheld tokens and changing a fee configuration are different actions."
      ],
      [
        "Does every token use transfer fees?",
        "No. They apply only when the appropriate Token-2022 extension and settings are present."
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
      "Open the withheld-fee tool and enter the Token-2022 mint.",
      "Review the configured rate, withheld amounts and withdrawal authority.",
      "Choose the eligible destination and authorized signer.",
      "Submit the withdrawal and verify the updated token balances."
    ],
    "crumbLabel": "Withheld Transfer Fees",
    "guideLead": "See how Token-2022 transfer fees accumulate and when an authorized withdrawal is possible.",
    "guideTitle": "Before withdrawing fees"
  },
  {
    "slug": "pump-fun-token-creator",
    "title": "Pump.fun Token Creator",
    "desc": "Create and launch a Solana token on Pump.fun with its name, ticker, image, and description. Review an optional creator buy and launch onto the bonding curve.",
    "tag": "PUMP.FUN TOKEN LAUNCH",
    "sections": [
      [
        "Launch a token on Pump.fun",
        "Have a token idea and artwork ready? Pump.fun lets you create a new Solana token and launch it into its own bonding-curve market. You don't have to create a separate Raydium pool first. Use the Pump.fun launch option to enter the token details, review costs and submit the creation transaction. If you only want to mint a standard SPL token without a launch market, choose the Solana Token Creator instead."
      ],
      [
        "Make your token recognizable",
        "Enter a name, ticker and description, then upload a logo or provide an image URL. You can add project links where the form supports them. Choose an image you have the right to use and check the spelling before signing. The token's mint address will identify it on-chain, even if someone creates another token with the same name or symbol."
      ],
      [
        "How the Pump.fun bonding curve works",
        "New Pump.fun tokens begin on a bonding curve. Instead of depositing both assets into a conventional liquidity pool, trading initially follows the venue's curve rules. The price available for a trade can change as the curve's state changes. This makes token creation and initial trading part of one launch process, but a successful launch does not guarantee that anyone will buy the token."
      ],
      [
        "Choose whether to make a creator purchase",
        "The launch form also offers an optional creator buy. That purchase spends SOL to acquire your own token as part of the supported launch workflow, and it carries the same possibility of loss as any other purchase. You can leave the creator buy at zero if you don't want one. A purchase by the creator is not independent demand, so don't present it as outside investor interest."
      ],
      [
        "Check the amount you'll need",
        "The reviewed development configuration sets the Pump.fun platform launch fee at 0.045 SOL. Network fees, account costs and any creator purchase are additional, and Pump.fun can charge venue fees under its own current rules. The amount you actually authorize matters more than a fee quoted on a marketing page. Check the launch screen's funding estimate and signed transaction before proceeding."
      ],
      [
        "What happens after launch?",
        "When the Pump.fun bonding curve reaches its graduation conditions, the token can migrate to a PumpSwap liquidity pool. Graduation is a later event, not something token creation alone proves. Keep the mint address and creation signature, then check the actual curve state and destination pool address in an explorer before telling people where trading is available."
      ],
      [
        "Pump.fun or Raydium LaunchLab?",
        "Both are ways to launch a new token with an initial bonding-curve market. The difference is the venue and its launch and graduation rules: Pump.fun uses its own curve and PumpSwap transition, while Raydium LaunchLab targets a Raydium CPMM pool upon graduation. Pick the ecosystem that matches your plan rather than creating duplicate launches for one idea."
      ],
      [
        "Finish with an on-chain check",
        "After submitting, save the token's mint address and transaction signature. Verify the transaction finalized and that the metadata displays the correct project. If the page loses connection during submission, check the original transaction first instead of immediately creating another token. A failed image preview and a failed mint transaction are two different problems."
      ]
    ],
    "faq": [
      [
        "Can I add a token logo?",
        "Yes. The form supports uploading an image or supplying an image URL."
      ],
      [
        "Do I need to create a liquidity pool before launching?",
        "No. Pump.fun launches the token onto its bonding curve; a later pool depends on graduation."
      ],
      [
        "Can I launch without buying my own token?",
        "Yes. The creator purchase is optional."
      ],
      [
        "What happens after Pump.fun graduation?",
        "A successful migration moves trading to a PumpSwap pool. Check its actual address and status on-chain."
      ],
      [
        "Does the platform fee include all launch costs?",
        "No. Network fees, venue costs, accounts and any creator purchase are separate."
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
    "action": "Launch on Pump.fun",
    "steps": [
      "Open Pump.fun token creation and choose Launch Token Only.",
      "Add the token name, ticker, description and logo.",
      "Set an optional creator buy, then review the SOL needed and transaction details.",
      "Launch and verify the mint address and bonding-curve status on-chain."
    ],
    "crumbLabel": "Pump.fun Launch",
    "guideLead": "Create your token, choose whether to make a first purchase, and understand what happens on the Pump.fun curve.",
    "ctaTitle": "Ready to launch on Pump.fun?",
    "ctaText": "Bring your token name, ticker and logo. The launch screen lets you review the settings and total SOL needed before you sign.",
    "guideTitle": "Plan your launch"
  },
  {
    "slug": "raydium-launchlab",
    "title": "Create a Token on Raydium LaunchLab",
    "desc": "Launch a Solana token with your name, ticker, and image. Add an optional first buy, review the costs, and launch directly onto Raydium’s bonding curve.",
    "tag": "RAYDIUM TOKEN LAUNCHPAD",
    "href": "/dashboard/launchlab",
    "action": "Launch on Raydium",
    "steps": [
      "Enter your token’s name, ticker, description, and logo.",
      "Choose an optional creator buy of 0–10 SOL, or start without one.",
      "Review the standard SOL-based launch, funding needed, and transaction fees.",
      "Submit your launch and save the mint address to follow its on-chain progress."
    ],
    "sections": [
      [
        "Create a Solana token and launch it in one flow",
        "With Raydium LaunchLab, you can create a new Solana token and open its initial trading market without manually setting up a separate liquidity pool. Add your token details, choose whether to make a creator purchase, and review the transaction before launching. This tool uses LaunchLab’s standard SOL-based curve. It does not offer the advanced custom-curve, supply, or vesting controls available in Raydium’s broader launch platform."
      ],
      [
        "Give your token a name, ticker, and image",
        "Start with the details people will recognize: a token name, short ticker, description, and logo. You can upload artwork or provide an image link using the launch form. Add your website and social profiles if you have them. Check the spelling and artwork carefully, because other tokens can use similar names. The mint address—not the ticker—is the unique identifier you should share after launch."
      ],
      [
        "How LaunchLab’s bonding curve works",
        "When your token launches, buyers and sellers trade against a bonding curve rather than a traditional liquidity pool you fund yourself. The curve sets prices using its trading rules and the SOL collected through purchases. As trading changes the curve’s balances, the price available for the next trade can change too. This gives a new token an initial market, but it does not guarantee buyers, a particular price, or a successful launch."
      ],
      [
        "Want to make the first buy? It’s optional",
        "You can enter a creator purchase between 0 and 10 SOL in this application, or leave it at zero. The standard LaunchLab flow prepares that purchase with token creation in the same signed transaction. The SOL used for a purchase is trading capital, separate from the platform’s service charge. Choose an amount you are comfortable putting at market risk; a purchase from your own wallet is not evidence of demand from other traders."
      ],
      [
        "Know your launch costs before signing",
        "The current development fee configuration lists a 0.045 SOL platform charge for a standard LaunchLab launch. You also need enough SOL for account creation, network fees, and any optional creator buy. The launch screen calculates an estimated funding requirement and shows the platform fee separately. These are development-source figures, not a verified production quote, so check the actual transaction and current fee terms before you approve it."
      ],
      [
        "What happens when the bonding curve completes?",
        "Raydium’s LaunchLab is designed to graduate a token from its bonding curve to a Raydium constant-product (CPMM) liquidity pool once the curve reaches its configured funding threshold. That means the market can move from the launch phase into ordinary pool-based trading. Graduation is conditional—it is not guaranteed to happen. After any migration, verify the destination pool address, token pair, and recorded program on-chain rather than assuming a pool exists just because the mint launched."
      ],
      [
        "LaunchLab, Pump.fun, or a Raydium pool?",
        "Choose LaunchLab when you want to create a new token and begin trading through Raydium’s bonding-curve launch system. Choose Pump.fun if you want to launch through Pump.fun’s own curve and ecosystem. Choose the Raydium CPMM pool creator when you already have a compatible token mint and want to supply both sides of a liquidity pool yourself. They are different launch paths; you do not need to use all three."
      ],
      [
        "After launch, share the right token details",
        "Once your launch is submitted, keep the original transaction signature and new mint address. Use a Solana explorer to verify that creation finalized and check the curve’s current status. If the curve later graduates, verify the actual CPMM pool before linking people to it. If the browser loses the result, check the original transaction or recovery reference before starting another launch. It is safer than creating duplicate tokens by accident."
      ]
    ],
    "faq": [
      [
        "Do I need to create a liquidity pool before using LaunchLab?",
        "No. LaunchLab starts a token on its bonding curve; an eligible token can move to a Raydium CPMM pool if it reaches the graduation threshold."
      ],
      [
        "Can I upload a logo for my LaunchLab token?",
        "Yes. The launch form supports an image upload or image URL alongside the name, ticker, and description."
      ],
      [
        "Can I buy my own token when I launch?",
        "Yes. The standard form supports an optional 0–10 SOL creator purchase. It is funded separately from the platform fee and carries trading risk."
      ],
      [
        "Can I set a custom bonding curve or vesting schedule here?",
        "Not in this standard application flow. Raydium’s broader LaunchLab platform has additional launch modes, but this form uses the standard SOL-based configuration."
      ],
      [
        "How much does a LaunchLab launch cost?",
        "The development configuration lists a 0.045 SOL base service fee. Network fees, account rent, and any creator purchase are extra. Check the live quote before signing."
      ],
      [
        "What happens when a LaunchLab token graduates?",
        "If the curve reaches its threshold and migration finalizes, the token transitions to a Raydium CPMM pool. Confirm the actual destination pool address on-chain."
      ]
    ],
    "refs": [
      [
        "Raydium: Creating a LaunchLab token",
        "https://github.com/raydium-io/raydium-docs-v1/blob/main/user-flows/creating-a-launchlab-token.mdx"
      ],
      [
        "Raydium: LaunchLab overview and graduation",
        "https://github.com/raydium-io/raydium-docs-v1/blob/main/products/launchlab/overview.mdx"
      ],
      [
        "Solana: Token fundamentals",
        "https://solana.com/developers/docs/tokens"
      ]
    ],
    "related": [
      "pump-fun-token-creator",
      "raydium-pool-creator",
      "solana-token-creator"
    ],
    "ctaTitle": "Ready to launch on Raydium?",
    "ctaText": "Have your token name, ticker, and artwork ready? Open LaunchLab to review the launch settings and SOL required before signing.",
    "crumbLabel": "LaunchLab",
    "guideLead": "What happens when you launch, how the first buy works, and when a token can graduate to a Raydium pool.",
    "guideTitle": "Plan your launch"
  },
  {
    "slug": "solana-liquidity-pool",
    "title": "Solana Liquidity Pools",
    "desc": "Learn how Solana liquidity pools work, what sets their starting price, and how to choose a Raydium or PumpSwap market for an existing token.",
    "tag": "SOLANA LIQUIDITY GUIDE",
    "sections": [
      [
        "What does a liquidity pool actually do?",
        "A Solana liquidity pool holds a pair of assets, such as your token and SOL, so traders can swap between them. The pool follows a pricing formula instead of matching a buyer and seller for every trade. Creating a token mint doesn't create a pool automatically. If you want your existing token to trade on an automated market maker, you'll need a compatible pool and assets to fund it."
      ],
      [
        "How does a pool get its starting price?",
        "When you open a pool, the ratio of the two deposited assets helps determine the initial swap quote. Supply more tokens for the same amount of SOL and the starting token/SOL ratio changes. That is a mathematical starting point, not a market valuation or a price guarantee. As people trade, reserves change, and larger trades can move the quoted price significantly in a shallow pool."
      ],
      [
        "Raydium CPMM, AMM V4 or PumpSwap?",
        "These are different pool programs, not interchangeable names for the same feature. The Raydium CPMM pool-only path creates a standard pool for a compatible existing mint. The app also has a separate Raydium AMM V4 launch-and-initial-buy route. PumpSwap is another venue for compatible token pairs, including certain markets associated with Pump.fun. Check the exact route and supported token type before depositing liquidity."
      ],
      [
        "A launchpad curve isn't a normal pool",
        "Pump.fun and Raydium LaunchLab let a new token begin trading on a bonding curve. A token that later meets the venue's graduation conditions can transition to a pool. The launch curve, the token mint and the eventual destination pool are different on-chain records. If your token already graduated, find its actual canonical pool rather than guessing from the token symbol."
      ],
      [
        "How much liquidity should you provide?",
        "There isn't one universal amount suitable for every token. A smaller pool may be easier to fund but can suffer larger price impact and make trading costly. Your deposits are still assets exposed to market movements and the pool's contract rules. They aren't the same as the platform's creation fee, network charges or account rent. Choose a budget based on how much capital you're willing to put at risk."
      ],
      [
        "Check your token's compatibility",
        "The exact mint program matters. A classic SPL token may work with a route that doesn't support every Token-2022 extension. Check the two mint addresses, token program, extension settings and intended pool before funding. A wallet showing a token balance is not proof that your chosen liquidity venue can accept it."
      ],
      [
        "Understand LP ownership and withdrawals",
        "A pool creation can establish a liquidity-provider position with rules for adding or removing liquidity. Find out who owns that position and whether it can be withdrawn, transferred or permanently relinquished. 'Liquidity locked' and 'LP burned' are specific on-chain states, not labels that should be assumed from a success screen. Check them before telling users that reserves are permanent."
      ],
      [
        "Verify the market you created",
        "Once the transaction finalizes, record the pool address, both mint addresses, the pool program and the current reserves. Use an explorer to verify that this is the market you intended to create. Transaction volume by itself doesn't establish deep liquidity or independent demand. A precise pool address is far more helpful to someone trying to find the right market than a screenshot of a price chart."
      ]
    ],
    "faq": [
      [
        "Is a liquidity pool included when I create an SPL token?",
        "No. The mint and trading market are separate unless a specific launch venue creates its own initial market."
      ],
      [
        "Does depositing more SOL guarantee a higher token price?",
        "No. Reserve ratios affect quotes, but prices change with trades and market participation."
      ],
      [
        "Can I use any Token-2022 mint in a pool?",
        "No. Check the venue's compatibility with the mint's exact extensions."
      ],
      [
        "Is liquidity deposited into a pool a platform fee?",
        "No. It is capital exposed to the pool's risks and withdrawal rules."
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
    ],
    "crumbLabel": "Liquidity Pools",
    "guideLead": "Understand how token and SOL reserves create a market, and which pool route suits a token you've already minted.",
    "guideTitle": "Pool basics"
  },
  {
    "slug": "raydium-pool-creator",
    "href": "/dashboard/create-pool?mode=pool",
    "action": "Create a Raydium pool",
    "title": "Raydium CPMM Pool Creator",
    "desc": "Create a Raydium CPMM liquidity pool for an existing Solana token. Choose how much SOL and token supply to add, review the costs, and deploy your pool.",
    "tag": "RAYDIUM POOL CREATOR",
    "sections": [
      [
        "Create a market for the token you already have",
        "A Raydium CPMM pool lets people swap between your existing token and a quote asset such as SOL. Unlike LaunchLab or Pump.fun, this path starts with a token mint you've already created. You choose the assets and starting liquidity, then deploy the pool. Use the separate token creator first if you don't yet have a mint address."
      ],
      [
        "Prepare the mint and a funding wallet",
        "Copy the token's exact mint address; a ticker isn't enough to identify it. The current pool-only route is built for compatible classic SPL tokens. Don't assume a Token-2022 mint with extensions will work here. Use a wallet you control with the tokens and SOL needed for liquidity, account creation and fees. Check the token program before you start."
      ],
      [
        "Choose how much liquidity to add",
        "You supply the token side and the SOL side of the pool. Those assets become trading reserves rather than a payment to the website. Think about how much you can afford to keep in the pool and the withdrawal rights you will retain. A small initial pool can experience substantial price impact when someone trades against it."
      ],
      [
        "How the starting pool price is established",
        "A constant-product market maker uses a reserve relationship to quote swaps. Your initial token-to-SOL ratio influences the starting exchange rate. For example, supplying twice as many tokens for the same amount of SOL changes the initial ratio; it doesn't magically create more value. Future swaps change the balances and therefore the quoted price. There is no guarantee that traders will agree with the starting price."
      ],
      [
        "Understand the platform fee and other costs",
        "The reviewed development source lists a 0.09 SOL service charge for CPMM pool-only creation. Pool deposits, Solana network fees, account rent and possible Raydium protocol charges are separate. Read the actual estimate in the application before signing. The quoted pool deposit is capital at risk; it is not a nonrefundable site fee."
      ],
      [
        "Keep pool-only separate from initial-buy workflows",
        "The pool-only route creates the CPMM market without arranging an opening series of buys. A separate Raydium AMM V4 pool-and-initial-buy workflow has different requirements and costs. Don't select a different pool type simply because it sounds newer or faster. Choose the route supported by your token and the way you want to provide liquidity."
      ],
      [
        "Check ownership and withdrawal rights",
        "After creation, save the pool address and confirm the token pair and Raydium program. Check where any liquidity-provider position is held and what is required to withdraw. Locking or burning LP tokens changes those rights; neither should be assumed from a pool creation success message. Liquidity is not a promise of a guaranteed exit price."
      ],
      [
        "Verify the pool before sharing it",
        "Confirm the transaction finalized and that both reserves were deposited as expected. Check the exact pool address in a trusted explorer, then use that address when sharing the market. If the interface timed out, look up the original transaction before resubmitting—creating a second pool is not the same as recovering the first."
      ]
    ],
    "faq": [
      [
        "Can I create a Raydium pool without creating the token first?",
        "Not with this pool-only route. Start with an existing compatible mint."
      ],
      [
        "Does a Raydium CPMM pool include an automatic first buy?",
        "No. Pool Only and the separate AMM V4 initial-buy flow are different options."
      ],
      [
        "Is 0.09 SOL all I need?",
        "No. That's the development platform fee; liquidity, rent and network or protocol costs are additional."
      ],
      [
        "Will creating a pool set a guaranteed price?",
        "No. Initial reserves affect the starting quote, and trading can move that price."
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
      "Open the Raydium pool creator in Create Pool Only mode.",
      "Enter the existing classic SPL mint and check the wallet that will fund the pool.",
      "Set token and SOL liquidity amounts, then review the full estimate.",
      "Create the pool and verify its address, token pair and LP ownership."
    ],
    "crumbLabel": "Raydium Pool",
    "guideLead": "Already minted your token? Learn what goes into its first Raydium liquidity pool and how the starting price is set.",
    "ctaTitle": "Have your token ready for a pool?",
    "ctaText": "Enter the mint and compare the SOL and token deposits before you create a Raydium CPMM market.",
    "guideTitle": "Plan your pool"
  },
  {
    "slug": "pumpswap-pool-creator",
    "title": "PumpSwap Pool Creator",
    "desc": "Create a PumpSwap liquidity pool for a compatible SPL token you already own. Set the SOL and token deposits, review fees, and verify your new pool.",
    "tag": "PUMPSWAP LIQUIDITY",
    "href": "/dashboard/pumpswap",
    "action": "Create a PumpSwap pool",
    "steps": [
      "Open PumpSwap Pool Creator with your existing token mint.",
      "Choose the wallet and enter the SOL and token liquidity you want to add.",
      "Review the liquidity, platform fee and account or network costs separately.",
      "Create the pool and verify the confirmed address and reserves."
    ],
    "sections": [
      [
        "Create a PumpSwap pool for an existing token",
        "Already minted a token and want to add a PumpSwap market? The pool creator takes a compatible classic SPL mint, plus the SOL and tokens you plan to supply as liquidity. It is not a token-minting form. If your token has not been created yet, begin with a token creator or the appropriate launchpad."
      ],
      [
        "Use the mint address, not the symbol",
        "Paste the exact mint address and verify the program before funding anything. A name or ticker can be copied by another token, while the mint address points to the on-chain asset. The current form targets compatible classic SPL mints; do not assume it accepts every Token-2022 extension. Confirm the source wallet has access to the assets it will contribute."
      ],
      [
        "Decide how much SOL and token supply to provide",
        "A new pool needs reserves that traders can swap against. You choose the amount of SOL and tokens placed into the market. That balance influences the initial quoted exchange rate and how sharply the price can move on larger swaps. These deposits remain exposed to the market and the pool's withdrawal rules; they aren't simply a creation fee."
      ],
      [
        "Understand the difference from Pump.fun graduation",
        "A standalone PumpSwap pool for an existing mint is not automatically the same market created when a Pump.fun bonding curve graduates. If you're checking a graduated token, use the canonical pool reported by the launch venue. Creating another pool with the same token doesn't turn it into the original graduation destination."
      ],
      [
        "Know the costs before you approve",
        "The development fee configuration lists a 0.045 SOL base platform charge for this PumpSwap creation route. You also need liquidity deposits, network fees and any required accounts or protocol charges. The venue's own fees can change, so check its current documentation and the application's transaction review. Keep fee payments separate from SOL you are choosing to deposit as liquidity."
      ],
      [
        "What happens to your liquidity position?",
        "After creation, verify where the pool's ownership or liquidity-provider position is recorded. Do not assume the reserves are locked, permanently burned or available to withdraw without checking the actual account rules. Changes in market prices or thin liquidity can reduce what the position is worth. The amount you deposit is not a guaranteed amount you can later take out."
      ],
      [
        "Make sure the pool actually exists",
        "Save the creation signature, pool address and both mint addresses. Check the transaction's final status and actual reserves in an explorer before sharing a trading link. If the application reports an uncertain result, check the original signature before trying again."
      ]
    ],
    "faq": [
      [
        "Can PumpSwap create a token for me?",
        "This particular tool creates a pool for an existing compatible token, not the mint itself."
      ],
      [
        "Is a new PumpSwap pool the same as a Pump.fun graduation pool?",
        "Not necessarily. Check the canonical pool address associated with the original launch."
      ],
      [
        "Do I get my liquidity back automatically?",
        "No. Withdrawal rights and the amount available depend on the actual pool position and market conditions."
      ],
      [
        "Does the 0.045 SOL platform fee cover pool deposits?",
        "No. That's a development-source service charge, separate from the liquidity you provide."
      ]
    ],
    "refs": [
      [
        "Pump.fun official fees",
        "https://pump.fun/docs/fees"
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
    ],
    "crumbLabel": "PumpSwap Pool",
    "guideLead": "Start with a compatible mint, set the assets you want to provide, and learn how to verify the resulting PumpSwap pool.",
    "ctaTitle": "Ready to add PumpSwap liquidity?",
    "ctaText": "Use your token's mint address to review the pool funding and costs before approving creation.",
    "guideTitle": "Plan your pool"
  },
  {
    "slug": "solana-wallet-tools",
    "title": "Solana Wallet and Session Tools",
    "desc": "See the wallets in each trading session, check SOL and token balances, and manage eligible distributions and collections from one dashboard.",
    "tag": "SOLANA WALLET MANAGEMENT",
    "href": "/dashboard/wallets",
    "action": "Manage session wallets",
    "steps": [
      "Open Wallets and choose the session you want to check.",
      "Review the admin and trading wallet balances, then refresh as needed.",
      "Open the full wallet address or transaction in a Solana explorer.",
      "Use distribution or collection only when the session is eligible and settled."
    ],
    "sections": [
      [
        "See the wallets in your trading session",
        "The Wallets dashboard groups addresses by session, so you can see which admin wallet and trading wallets belong to the token you're working with. Choose a session to review its addresses, roles and balances. If you haven't created a session yet, there won't be a wallet list to show. A session code identifies application state; it isn't a wallet private key."
      ],
      [
        "What the balance cards tell you",
        "The dashboard summarizes admin SOL, SOL held by trading wallets, token holdings and recorded swaps. Use these figures to monitor the session, not as a final accounting receipt. Available funds can be lower than the raw SOL balance because of network reserves or accrued fees. A swap count is simply a number of trades, not a count of different people."
      ],
      [
        "Refresh when a balance looks wrong",
        "Transactions and RPC responses don't always update at the same moment. The Refresh balances button requests a new reading, while the dashboard can show an unavailable state if the lookup fails. An unavailable balance isn't proof that an address has zero SOL. When a transfer matters, compare the wallet address and transaction signature with a trusted blockchain explorer."
      ],
      [
        "Know the difference between wallet types",
        "A session can involve generated temporary wallets and credentials imported by their owner. They don't necessarily have identical custody, retention or recovery rules. Protect your signing keys and review the relevant recovery terms before funding a generated wallet. Don't send a secret key, session access code or recovery credential through a support chat."
      ],
      [
        "Distribute and collect SOL deliberately",
        "Distribution moves funds from the admin side to eligible trading wallets. Collection returns assets through the configured session flow. These are real transfers, not read-only dashboard controls. The current Wallets screen restricts distribution and collection during active or unsettled sessions. Review the selected session and destination carefully before using either action."
      ],
      [
        "Check the full address and transaction",
        "A shortened wallet address is useful for scanning a list, but it can't prove two records are the same. Copy or open the complete address when verifying funding and collection. After a transfer, use the signed transaction and final on-chain balances to confirm what happened. If a request times out, check the original transaction before repeating it."
      ]
    ],
    "faq": [
      [
        "Why don't I see any wallets?",
        "The Wallets page shows addresses for existing sessions. Choose a session or create one first."
      ],
      [
        "Does a dash next to SOL mean the wallet is empty?",
        "Not necessarily. The balance may be unavailable until the RPC lookup succeeds."
      ],
      [
        "Can I collect SOL while a session is still trading?",
        "Some collection and distribution actions are restricted until the session has stopped and settled."
      ],
      [
        "Is a session code my private key?",
        "No. Session access and wallet signing credentials are different."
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
    ],
    "crumbLabel": "Wallet Management",
    "guideLead": "Pick the right trading session, check wallet balances and understand which actions move funds.",
    "guideTitle": "Your session wallets"
  },
  {
    "slug": "wallet-recovery",
    "title": "Solana Session and Wallet Recovery",
    "desc": "Find an existing trading session, restore access, and recover eligible remaining SOL or account rent with the required permissions.",
    "tag": "SESSION & WALLET RECOVERY",
    "href": "/dashboard/recover",
    "action": "Recover a session",
    "steps": [
      "Open Recovery and select the original session.",
      "Check whether it can be resumed or needs a settled-wallet operation.",
      "Review source balances, permissions and the intended destination.",
      "Confirm the operation and verify the resulting on-chain balances."
    ],
    "sections": [
      [
        "Lost the page? Start with your original session",
        "Closing a browser tab doesn't undo a blockchain transaction. Before creating another session, open Recovery and look for the original one. Check its token, status, wallet count and admin address. You may be able to resume the existing session without changing any funds. If a transaction is still confirming, its outcome won't depend on whether the original tab remains open."
      ],
      [
        "Restoring access and recovering SOL are different",
        "A session restore returns you to the same application state. Recovering SOL or closing eligible accounts is an on-chain operation that may need signatures and settlement checks. One action doesn't automatically do the other. The right next step depends on whether you lost the session view, a transfer is pending, or assets remain in eligible wallets."
      ],
      [
        "Check whether the session has settled",
        "Some recovery actions are unavailable while trading is active or transfers are still being reconciled. Review the session status and any outstanding transaction references. This protects against sending another transfer while the first one might still complete. Don't interpret a timeout or disconnected RPC response as proof that the funds vanished."
      ],
      [
        "Recover rent from eligible empty accounts",
        "Some empty token accounts can be closed to return the SOL held as a rent-exempt deposit. The token balance must meet the program's closure rules and the signer must have permission. Closing an eligible empty token account is not the same as burning tokens or reversing a past trade. Check the affected accounts and recipient before authorizing the operation."
      ],
      [
        "Review exactly where funds will go",
        "A sweep is a real transfer. Confirm that you control or are authorized to act for the source wallet, and that the destination is the intended recovery or admin address. Generated temporary wallets and owner-imported wallets can have different terms. Don't assume all assets automatically belong to the platform or that recovery happens without consent."
      ],
      [
        "After an interrupted request",
        "Use the original signature or recovery reference to see whether the operation landed. Compare the current wallet balances to the recorded transfer, and only retry when the original state is understood. Repeated clicks won't reverse an irreversible transaction and can create confusing duplicates. If you're stuck, keep the public transaction details—never a private key—for any support discussion."
      ],
      [
        "Confirm the final balances",
        "When recovery finishes, check the actual recipient address and finalized transaction. Review remaining balances in the relevant wallets and save receipts you may need later. A recovery screen can help you follow the process, but an on-chain confirmation is what establishes that a transfer occurred."
      ]
    ],
    "faq": [
      [
        "Does restoring a session reverse its trades?",
        "No. Trades that finalized on-chain remain finalized."
      ],
      [
        "Can an empty token account return its SOL rent?",
        "Some eligible accounts can be closed to recover a rent deposit, subject to account and authority rules."
      ],
      [
        "Should I retry a recovery after a timeout?",
        "Check the original transaction or recovery status first. It may already have been submitted."
      ],
      [
        "Can recovery tools undo a burned token?",
        "No. A finalized token burn is irreversible."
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
    ],
    "crumbLabel": "Session Recovery",
    "guideLead": "Find your original session first, then decide whether you need access restored or an authorized funds-recovery action.",
    "guideTitle": "Find the right recovery"
  },
  {
    "slug": "solana-volume-bot",
    "title": "Solana Volume Bot: How Trading Sessions Work",
    "desc": "Explore Solana Volume Bot sessions, Jupiter Metis and DFlow routing, PumpSwap and Raydium markets, and on-chain trading records.",
    "tag": "SOLANA VOLUME BOT GUIDE",
    "sections": [
      [
        "What the Volume Bot is designed to show",
        "The Volume Bot dashboard brings together a token chart, session status, wallet information and a feed of buy and sell events. It's a way to monitor the transactions associated with an automated session. The screen can show which token the session is trading, which wallets are involved and how activity changes over time. It isn't a substitute for a blockchain explorer or a guarantee of trade execution."
      ],
      [
        "Jupiter swap routes, Meteora and Orca liquidity",
        "The trading engine uses Jupiter Swap V2 with eligible Metis and DFlow routes. Through Jupiter, token swaps may access liquidity on Raydium, Meteora DLMM and Orca Whirlpools markets. The same existing application also supports direct Pump.fun, PumpSwap and Raydium trading routes. Each transaction follows its selected executable route; the platform does not require a separate trading product for each liquidity venue."
      ],
      [
        "Follow a session from start to finish",
        "A session has settings, a status and a sequence of trading events. The interface reports progress such as elapsed time, wallet activity, buys and sells. Depending on the selected settings, a session may pause, stop or return assets through its wallet settlement flow. The event history helps explain what the application attempted and recorded; check transaction signatures for final confirmation."
      ],
      [
        "How volume and transaction counts are measured",
        "Trading volume describes the amount exchanged over a period, not a project's sales or profit. Market data providers may include different pairs, routes and intervals, so two sites can display different totals. The app's buy and sell counters describe its session activity. They aren't a measure of unique outside investors or a promise of any ranking on a charting website."
      ],
      [
        "One person can control many wallets",
        "A session can use multiple wallets without involving multiple people. That means wallet count, transaction count and holder count answer different questions. Someone evaluating a token should look beyond the headline numbers to actual liquidity, ownership concentration and independently observable participation. Presenting coordinated activity as unrelated buyers can be misleading."
      ],
      [
        "Understand trading costs and execution risk",
        "Every real swap can involve fees, price movement, network charges or slippage. A transaction that is broadcast isn't necessarily finalized, and a filled trade may receive a different price from an early quote. The dashboard's available SOL may account for accrued fees or reserved balances. Successful on-chain activity can still result in financial loss."
      ],
      [
        "How to interpret the live chart and feed",
        "Use the chart to identify the selected token and observe market data, then compare individual entries with their on-chain signatures. A delayed RPC response can make the feed or wallet balance stale. If a balance or status seems inconsistent, check the source transaction instead of assuming the first display is correct. More activity on the screen doesn't establish genuine independent demand."
      ],
      [
        "What makes a market worth evaluating",
        "For a fuller picture, check pool reserves, token permissions, concentrated ownership and transparent project information. Those details help explain the risks that a volume graph alone can't show. No dashboard number guarantees liquidity, third-party interest, exchange visibility or future returns. This page explains the feature and the data without presenting automated trades as organic popularity."
      ]
    ],
    "faq": [
      [
        "Does a higher trade count mean more people bought the token?",
        "No. A single operator or session may generate many transactions across several wallets."
      ],
      [
        "Is displayed volume the same as profit?",
        "No. Volume measures amounts traded, while profit depends on execution prices and costs."
      ],
      [
        "Can the dashboard prove that a transaction finalized?",
        "A status can help, but the transaction signature and on-chain record provide the confirmation."
      ],
      [
        "Does automated trading guarantee trending or outside demand?",
        "No. Activity alone does not establish independent market interest."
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
    ],
    "crumbLabel": "Volume Bot",
    "guideLead": "Understand session setup, trading events and wallet activity—and what the displayed numbers actually mean.",
    "guideTitle": "Session basics"
  }
,
{
  "slug": "solana-token-checker",
  "title": "Free Solana Token & DEX Checker",
  "tag": "FREE SOLANA TOKEN SCANNER",
  "desc": "Check any Solana token mint, supply, authorities and indexed PumpSwap, Raydium, Meteora or Orca markets. Free SPL and Token-2022 token scanner.",
  "sections": [
    [
      "Check a token by its real mint address",
      "Paste an SPL or Token-2022 mint address to view program ownership, total supply, decimals, mint authority and freeze authority. These facts come from the on-chain mint account, not a token name or ticker that another project could copy."
    ],
    [
      "Explore indexed PumpSwap, Raydium and Jupiter liquidity markets",
      "The checker lists supported Solana markets reported by DexScreener and sorts them by indexed liquidity. Market labels may include PumpSwap, Raydium, Meteora and Orca. Jupiter can route through supported underlying liquidity, but a listed pool is not a guaranteed executable quote."
    ],
    [
      "Discover the appropriate next tool",
      "If you are preparing a new token, use the Solana Token Creator. If you have a compatible classic SPL mint and want to open a liquidity market, explore the existing Raydium or PumpSwap pool creators. Do not assume that a Token-2022 mint is compatible. The checker itself never signs a transaction."
    ]
  ],
  "faq": [
    [
      "Can I check a token without connecting a wallet?",
      "Yes. Enter a mint address or supported Pump.fun coin link. The checker only reads public information."
    ],
    [
      "Does a DEX pair result prove I can swap on Jupiter?",
      "No. A market listing is informational. Jupiter's available executable route depends on live liquidity and the token's swap requirements."
    ],
    [
      "Does revoked mint authority mean the token is safe?",
      "No. Authority state is one useful on-chain fact, not a security or investment rating."
    ]
  ],
  "refs": [
    [
      "Solana Token documentation",
      "https://solana.com/developers/docs/tokens"
    ],
    [
      "DEX Screener API documentation",
      "https://docs.dexscreener.com/api/reference"
    ]
  ],
  "related": [
    "pump-fun-graduation-checker",
    "solana-token-metadata-checker",
    "raydium-pool-creator"
  ]
},
{
  "slug": "pump-fun-graduation-checker",
  "title": "Pump.fun Graduation Checker",
  "tag": "FREE PUMP.FUN CHECKER",
  "desc": "Check a Pump.fun token's bonding-curve status and verify its canonical PumpSwap migration using public on-chain accounts. No wallet connection required.",
  "sections": [
    [
      "Check if the bonding curve is active",
      "Paste the Pump.fun coin mint address. The checker derives its on-chain bonding-curve account, verifies ownership by the Pump.fun program and reads the curve's recorded completion state. You can review the remaining curve token balance without guessing a graduation percentage."
    ],
    [
      "Understand completion versus PumpSwap migration",
      "Completing the Pump.fun curve and verifying its canonical PumpSwap destination are separate on-chain events. The checker reports completion independently and only marks migration confirmed when the relevant canonical pool and cleared reserves are verified."
    ],
    [
      "Use the right launch or liquidity tools",
      "If you are creating a token, explore the existing Pump.fun launch flow. If you have a compatible mint and need a separate liquidity pool, review PumpSwap pool creation. A token that already migrated does not need a duplicate pool created just to prove graduation."
    ]
  ],
  "faq": [
    [
      "Can I verify Pump.fun graduation for free?",
      "Yes. A token mint is enough for a public read-only check; no secret keys are required."
    ],
    [
      "Why does a completed curve show migration unverified?",
      "The bonding curve can finish before the destination pool is confirmed. The checker won't infer the migration from a token price chart."
    ],
    [
      "Does a PumpSwap pool automatically mean the token graduated?",
      "No. Different pools can exist for the same mint. The checker verifies the canonical destination instead of accepting any similarly named pair."
    ]
  ],
  "refs": [
    [
      "Pump.fun official public docs",
      "https://github.com/pump-fun/pump-public-docs"
    ],
    [
      "PumpSwap SDK",
      "https://www.npmjs.com/package/@pump-fun/pump-swap-sdk"
    ]
  ],
  "related": [
    "solana-token-checker",
    "pump-fun-token-creator",
    "pumpswap-pool-creator"
  ]
},
{
  "slug": "solana-token-metadata-checker",
  "title": "Solana Token Metadata & Logo Checker",
  "tag": "FREE METADATA & LOGO CHECK",
  "desc": "Check a Solana token's on-chain name, symbol, metadata URI, update authority and logo availability for supported metadata hosts.",
  "sections": [
    [
      "Find the actual token metadata source",
      "For a classic SPL token, the checker reads the Metaplex metadata account when it exists. For eligible Token-2022 mints, it reads the on-mint metadata pointer and token metadata. A wallet's cached name or icon may differ from the chain's current record."
    ],
    [
      "Troubleshoot missing token artwork",
      "The checker inspects the on-chain metadata URI and, for a limited set of trusted public gateways, checks the referenced image's response. It distinguishes a missing image URL from one that cannot be verified automatically. It does not promise when a wallet or listing site will refresh its cache."
    ],
    [
      "Choose the next action based on token permissions",
      "If you control an eligible Token-2022 metadata update authority, you can continue to the existing metadata management tool with the mint prefilled. Otherwise, review the token-creation guidance or contact the service that displays outdated metadata."
    ]
  ],
  "faq": [
    [
      "Why isn't my Solana token logo showing in wallets?",
      "A wallet may cache metadata, and an image URI may be missing or temporarily inaccessible. Compare the on-chain URI and image status first."
    ],
    [
      "Can the free checker change my token's logo?",
      "No. It is read-only. Supported metadata edits require the appropriate authority in the existing application."
    ],
    [
      "Does this checker support SPL and Token-2022?",
      "It validates both mint programs and reads supported Metaplex or on-mint Token-2022 metadata when available."
    ]
  ],
  "refs": [
    [
      "Solana metadata guide",
      "https://solana.com/developers/cookbook/tokens/fetch-token-metadata"
    ],
    [
      "Token-2022 metadata extensions",
      "https://www.solana-program.com/docs/token-2022/extensions"
    ]
  ],
  "related": [
    "solana-token-checker",
    "solana-token-metadata",
    "solana-token-creator"
  ]
},
{
  "slug": "solana-token-cost-calculator",
  "title": "Solana Token Launch Cost Calculator",
  "tag": "FREE SOL LAUNCH BUDGET ESTIMATOR",
  "desc": "Estimate SOL budgets for SPL and Token-2022 creation, Pump.fun and LaunchLab launches, Raydium CPMM and AMM V4 pools, and PumpSwap liquidity.",
  "sections": [
    [
      "Compare fees from the actual launch tools",
      "Choose an action to see its service charge from the existing Solana Launch Tools pricing definitions. Standalone token creation, bonding-curve launches and pool creation have different fee models. This estimator does not add a separate tool fee."
    ],
    [
      "Include initial purchases and liquidity",
      "Add any planned creator purchase and SOL to provide as initial pool liquidity. Those amounts are not interchangeable with network fees or platform service charges. Only Pump.fun and the Raydium AMM V4 pool-and-initial-buy path include launch buyer wallets; standard LaunchLab supports a creator purchase only."
    ],
    [
      "Budget for network charges and account rent",
      "Enter your own allowance for Solana network fees, rent and venue-level charges. Values are estimates, not a live Solana transaction simulation. The existing tool displays the actual amounts and necessary authorizations before any transaction."
    ]
  ],
  "faq": [
    [
      "Is the launch cost estimate a final payment quote?",
      "No. Platform charges are drawn from development pricing code; network and protocol charges depend on the final transaction and venue."
    ],
    [
      "Does creating an SPL token automatically create liquidity?",
      "No. Token minting and providing pool liquidity are separate actions with different costs."
    ],
    [
      "Can I use this calculator without a wallet?",
      "Yes. All calculations happen in your browser without RPC calls or a wallet connection."
    ]
  ],
  "refs": [
    [
      "Solana fee documentation",
      "https://solana.com/docs/core/fees"
    ],
    [
      "Raydium pool documentation",
      "https://docs.raydium.io/"
    ]
  ],
  "related": [
    "solana-token-creator",
    "pump-fun-token-creator",
    "raydium-pool-creator"
  ]
}
]
export function getPublicTool(slug: string): PublicToolContent { const item=publicToolContent.find(p=>p.slug===slug); if(!item) throw new Error("Unregistered public tool: "+slug); return item }
