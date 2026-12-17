/** Draft editorial content. Publication is disabled until review and domain verification. */
export type PublicToolContent = { slug: string; title: string; desc: string; tag: string; href?: string; action?: string; ctaTitle?: string; ctaText?: string; crumbLabel?: string; guideLead?: string; sections: string[][]; steps?: string[]; faq: string[][]; refs: string[][]; related: string[] }
export const publicToolContent: readonly PublicToolContent[] = [
  {
    "slug": "solana-token-creator",
    "title": "Solana Token Creator — SPL Token Maker",
    "desc": "Create a Solana SPL token without writing code. Set its name, logo, supply and decimals, choose mint and freeze authority settings, and mint it in a guided workflow.",
    "tag": "CREATE A SOLANA TOKEN",
    "href": "/dashboard/create-token",
    "action": "Create a Solana token",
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
    "desc": "Create a Token-2022 token with on-mint metadata and optional transfer fees. Choose supported extensions, set the authorities, and mint from a guided form.",
    "tag": "TOKEN-2022 CREATOR",
    "href": "/dashboard/create-token",
    "action": "Create a Token-2022 token",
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
    "desc": "Burn Solana tokens from a wallet you control. Choose the mint and amount, confirm the permanent supply reduction, and verify the transaction on-chain.",
    "tag": "BURN SOLANA TOKENS",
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
    "desc": "Freeze or thaw eligible token accounts using the mint’s freeze authority. Find the token, check account status, and submit an authorized change.",
    "tag": "FREEZE & THAW TOKENS",
    "href": "/dashboard/freeze",
    "action": "Open freeze & thaw tool",
    "steps": [
      "Open Freeze Authority and enter the exact mint address.",
      "Inspect the authority and eligible token accounts before making a selection.",
      "Use only your own authorized freeze-authority credential and review the intended freeze or thaw.",
      "Confirm the transaction and recheck the affected account's on-chain state."
    ],
    "sections": [
      [
        "Start with the token, not the ticker",
        "Open the freeze tool with the mint address, not a token name copied from a chat or screenshot. Two tokens can share a symbol, but their mint addresses are different. The interface checks the token and its associated accounts before you choose an operation. Confirm the token program and recorded authority before entering any signing credentials."
      ],
      [
        "What actually gets frozen",
        "Freeze authority applies to eligible token accounts, not to the blockchain or an entire exchange. When a token account is frozen, ordinary transfers from that account are restricted until an authorized thaw. Other accounts may have a different status. Review exactly which account or set of accounts you are selecting, rather than assuming that a mint-wide action applies identically to everyone."
      ],
      [
        "Use the authority you are entitled to control",
        "The existing screen asks for the key corresponding to the mint's freeze authority. Possessing the token or holding its supply does not automatically make you the freeze authority. Only use credentials you are authorized to use; never paste them into support chat or send them to someone offering help. The interface's account lookup is useful for reviewing state, but signing and permissions still matter."
      ],
      [
        "A sensible review before a freeze or thaw",
        "Check the mint address, current account status, intended account selection, and why the change is necessary. Freezing an account may prevent its owner from transferring tokens. Thawing can restore normal eligible transfers. Both actions are separate from burning a token, editing metadata, or revoking an authority. Explain retained freeze powers transparently to anyone relying on the token."
      ],
      [
        "Revocation has a different consequence",
        "Permanently revoking freeze authority does not thaw accounts that are already frozen. Once that authority is gone, those accounts can become impossible to thaw through the normal authority route. Inspect account state first and do not describe freeze, thaw and revocation as interchangeable actions. The current public page explains the distinction; it does not advertise a separate revocation tool that the dashboard has not verified."
      ],
      [
        "Confirm the result",
        "A clicked button or pending signature is not a finalized on-chain change. Check the transaction status and affected token-account state in a trusted explorer before attempting another action. If an RPC request times out, establish whether the first operation landed rather than sending the same command repeatedly."
      ]
    ],
    "faq": [
      [
        "Is a frozen token burned?",
        "No. Freezing restricts an account's transfers; burning permanently reduces the token balance and mint supply."
      ],
      [
        "Can I freeze any holder using my ordinary wallet?",
        "No. The operation requires the recorded freeze authority and the token program's required permissions."
      ],
      [
        "Can authority revocation undo a freeze?",
        "No. Revocation is permanent and may prevent already-frozen accounts from being thawed."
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
    "desc": "Update supported Token-2022 name, ticker, and metadata URI fields with the proper authority. See what can be changed and how to verify the update.",
    "tag": "EDIT TOKEN METADATA",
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
    "desc": "Check and withdraw withheld Token-2022 transfer fees when you control the required authority. Review the amounts, recipients, and on-chain result.",
    "tag": "TOKEN TRANSFER FEES",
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
    "ctaText": "Bring your token name, ticker and logo. The launch screen lets you review the settings and total SOL needed before you sign."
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
    "guideLead": "What happens when you launch, how the first buy works, and when a token can graduate to a Raydium pool."
  },
  {
    "slug": "solana-liquidity-pool",
    "title": "Solana Liquidity Pools",
    "desc": "Learn how Solana liquidity pools work, what sets their starting price, and how to choose a Raydium or PumpSwap market for an existing token.",
    "tag": "SOLANA LIQUIDITY GUIDE",
    "sections": [
      [
        "Start by deciding what you need",
        "Creating a mint and creating a market are two separate operations. If your token already exists, decide whether you need a standalone liquidity pool or a venue-specific launch. Your choice affects the accounts, required assets and the form you should use. The Solana pool guide links to the Raydium CPMM creator and the PumpSwap overview instead of pretending all liquidity routes are interchangeable."
      ],
      [
        "How the reserves determine a quoted price",
        "A pool holds two assets and uses its own mathematical rules to quote swaps. The initial ratio of those assets can influence the starting price, but it does not establish a fair market value or guarantee that someone can trade a large amount at that price. As swaps alter reserves, quoted prices and price impact change. Consider how much liquidity is actually available on both sides."
      ],
      [
        "CPMM, AMM V4 and launch venues",
        "Raydium CPMM and AMM V4 have different pool programs and creation paths. A launchpad's bonding curve is a different stage of a token's lifecycle, and a subsequent graduated pool may have its own identity. The existing dashboard keeps the CPMM pool-only route separate from the AMM V4 pool-and-initial-buy route. Check the exact venue and pool type before depositing funds."
      ],
      [
        "Compatibility is specific, not universal",
        "Check the token program of each mint and any enabled Token-2022 extensions. A form that accepts a classic SPL mint is not automatically compatible with every extension-bearing Token-2022 token. Verify the intended protocol's current requirements and what this particular application form actually supports. Do not assume that a wallet displaying the token means every liquidity venue can use it."
      ],
      [
        "Liquidity is not the same thing as a fee",
        "Deposited SOL and tokens become capital in the liquidity position and can change in value. Separate those assets from the application's platform fee, on-chain account rent, network transaction charges and any protocol fees. Before approval, look at the total assets leaving your wallet and the rights you retain. Liquidity provision can involve market-price changes, impermanent loss and program risk."
      ],
      [
        "Verify the pool instead of relying on a success banner",
        "After a transaction confirms, record the pool address, the two mint addresses, the owning program and the withdrawal or LP position if one exists. Check the vaults and current reserves using independent chain data. A transaction count or a token's displayed volume alone will not tell you whether the market has independent participants or deep liquidity."
      ]
    ],
    "faq": [
      [
        "Is a token automatically tradable after minting?",
        "Not necessarily. A mint and a liquidity market are separate, unless a particular launch venue provides its own trading route."
      ],
      [
        "Are liquidity deposits a one-time service charge?",
        "No. They are assets committed to a pool and exposed to the pool's rules and market risks."
      ],
      [
        "Can I use a Token-2022 mint in every pool?",
        "No. Check the exact token extensions, protocol program and application support."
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
    "ctaText": "Enter the mint and compare the SOL and token deposits before you create a Raydium CPMM market."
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
    "ctaText": "Use your token's mint address to review the pool funding and costs before approving creation."
  },
  {
    "slug": "solana-wallet-tools",
    "title": "Solana Wallet and Session Tools",
    "desc": "See the wallets in each trading session, check SOL and token balances, and manage eligible distributions and collections from one dashboard.",
    "tag": "SOLANA WALLET MANAGEMENT",
    "href": "/dashboard/wallets",
    "action": "Manage session wallets",
    "steps": [
      "Open Wallets and choose the correct existing session.",
      "Review the admin and trading wallet roles, then refresh reported balances.",
      "Verify significant transfers and account details in a trusted Solana explorer.",
      "Use distribution or collection only for an eligible settled session after reviewing its transaction details."
    ],
    "sections": [
      [
        "Begin with the session you're looking for",
        "The Wallets screen groups balances by existing trading session. Choose the appropriate session before comparing anything. The interface shows its associated admin and trading wallets, the token being tracked and session-level totals. If there is no session yet, the screen explains that there are no wallets to display. A session identifier organizes application data; it is not a wallet private key."
      ],
      [
        "What the balance cards mean",
        "The dashboard reports admin SOL, trading SOL, token holdings and a swap count based on the latest data it has. Those figures are useful for monitoring a session but are not a substitute for a finalized blockchain receipt. Some funds may be committed to fees or account reserves, so a raw address balance and immediately spendable amount may differ."
      ],
      [
        "When you should refresh",
        "Balances can be delayed by an RPC error, a pending transaction or a temporary connection problem. The existing screen has a Refresh balances action and an error state for unavailable readings. A dash or failed lookup does not mean the wallet is empty. For a significant funding or recovery decision, confirm the address and recent transactions directly on-chain."
      ],
      [
        "Generated and imported wallets are not equivalent",
        "The application handles session-generated wallets and imported credentials in different ways. Understand who controls each signing key, what temporary recovery terms apply and what happens after a session ends. Do not assume the service is fully noncustodial. Never post secret keys, seed phrases or access credentials to a public support channel."
      ],
      [
        "Distribution and collection require extra care",
        "The wallet screen also exposes funding and collection actions for eligible sessions. These move assets, unlike refreshing a read-only balance. The application restricts some actions while a session is active. Review the selected session, recipient, total and settlement status before approving a transfer. If a previous action is still pending, establish its final state before repeating it."
      ],
      [
        "Use explorer links for important checks",
        "The on-screen wallet rows can link to the corresponding address in a blockchain explorer. Compare the displayed address, balance and latest transaction signature, especially after funding or collection. Copy the complete address rather than relying on the first few characters. Wallet counts or swap counts are not equivalent to a count of independent users."
      ]
    ],
    "faq": [
      [
        "Do I need a session before wallets appear?",
        "Yes. This screen displays wallets associated with existing application sessions."
      ],
      [
        "Does an unavailable SOL balance mean zero SOL?",
        "No. Recheck RPC connectivity and confirm the address on-chain."
      ],
      [
        "Can I move funds while trading is running?",
        "The existing screen restricts some distribution and collection actions during active or unsettled sessions. Check the current status."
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
    "title": "Solana Session and Wallet Recovery",
    "desc": "Find an existing trading session, restore access, and recover eligible remaining SOL or account rent with the required permissions.",
    "tag": "SESSION & WALLET RECOVERY",
    "href": "/dashboard/recover",
    "action": "Recover a session",
    "steps": [
      "Open Recovery and identify the original session and its status.",
      "Review whether you need session restoration, settlement, or eligible empty-account closure.",
      "Check ownership, authority, source balances and intended recipient before any transfer.",
      "Verify the resulting transaction and updated account balances independently."
    ],
    "sections": [
      [
        "Two different meanings of recovery",
        "Restoring access means reopening the same application session and its settings. Recovering funds is a separate, authorized blockchain operation. One does not automatically accomplish the other. The existing dashboard provides session selection and recovery actions, and some workflows require the session to be stopped and settled before assets can be moved or empty accounts closed."
      ],
      [
        "Find the original session first",
        "Open the session recovery screen and select the relevant session. Review its status, wallet count and admin address rather than creating a replacement session immediately. If a browser tab closed or the interface timed out, the previous transaction may still be pending or confirmed. Checking the original record prevents duplicate requests and confusion over which wallet holds the assets."
      ],
      [
        "Understand closing empty token accounts",
        "Eligible token accounts that have zero token balance may be closed to reclaim a rent deposit. Closing an account does not burn its tokens and does not reverse a completed token burn. The recovery screen has a distinct close operation with prerequisites. Check whether accounts are empty, who is authorized to close them and where any recovered SOL will be sent."
      ],
      [
        "Inspect the destination before recovering funds",
        "A sweep is a real transfer. Review the wallet owner, intended destination and any required session state before authorizing it. Imported wallets should not be treated as platform-owned temporary wallets. Generated-wallet retention and settlement terms need to match the actual service disclosures. Do not rely on a marketing page to override consent or custody rules."
      ],
      [
        "What to do after an interrupted operation",
        "Look for the original transaction signature or launch/session recovery reference. Compare the current balances with the application receipts and use the existing status checks. If the first operation already succeeded, trying the same transfer again can produce errors or unexpected results. An unavailable RPC reading is not proof of missing funds."
      ],
      [
        "Confirm the final state",
        "Use an explorer to verify the transaction's finalized status and recipient address. Compare the remaining balances on any relevant wallets and the record shown by the application. Save your recovery code securely where applicable, but never send a private key or seed phrase to someone claiming they can retrieve lost assets."
      ]
    ],
    "faq": [
      [
        "Can restoring a session reverse a confirmed trade?",
        "No. Session restoration does not undo finalized blockchain transactions."
      ],
      [
        "Will closing an empty token account burn tokens?",
        "No. Eligible account closure is different from burning token supply."
      ],
      [
        "Should I start recovery again after a timeout?",
        "First check the original status or transaction signature; the operation may already have been submitted."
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
    "desc": "See what a Solana volume bot does, how transaction counts and wallet metrics are measured, and why trading activity is not the same as independent demand.",
    "tag": "SOLANA VOLUME BOT GUIDE",
    "sections": [
      [
        "What the application tracks",
        "The Volume Bot interface has session status, wallet activity, buys, sells, elapsed time and trade-event information. Those readings describe activity processed or observed for the selected session. They are not a statement about how many unrelated traders exist in a market. A live feed is also subject to RPC delays, unavailable quotes and pending transaction status."
      ],
      [
        "How trading volume is counted",
        "A market data service usually adds the amounts exchanged over an interval, sometimes combining multiple pairs or venues. Buy and sell activity may both contribute to reported totals. Different dashboards can disagree because they use different markets, intervals and asset conversions. A volume figure is not a revenue figure and is not a measure of profit."
      ],
      [
        "Wallet count is not holder count",
        "One person or organization can control many addresses, and one person can own tokens in multiple wallets. The number of session wallets therefore cannot be interpreted as the number of independent token holders. Even a chain explorer's owner count needs context about account ownership, custody and how the dataset was assembled."
      ],
      [
        "Automated activity and independent demand",
        "An automated session can submit genuine on-chain transactions without demonstrating that unrelated users want the token. Trades among related accounts can create a misleading impression of activity. Market participants should not represent operator-controlled transactions or their resulting chart movements as organic adoption or third-party interest."
      ],
      [
        "Understanding the costs",
        "Automated swaps can incur trading fees, network charges, priority fees and price impact. A session's raw wallet balance may differ from available funds once reserved costs and accrued fees are considered. Slippage can change the fill amount, and execution is never guaranteed. Treat these as real operating costs, not an automatic way to increase token value."
      ],
      [
        "What offers better context",
        "To understand a token market, examine verified pool liquidity, independent ownership evidence, authority settings, transparent disclosures and the transaction history. None of those signals proves future returns on its own. If data is unavailable, use the actual explorer records rather than filling the gaps with estimates or fabricated performance figures."
      ],
      [
        "Where the session screen fits",
        "The working dashboard is where an authorized user configures and observes their session. This public page is deliberately an explanation of the feature and its limits—not an invented performance showcase or a promise of trending placement. Actual operations remain in the existing application, subject to its controls and applicable rules."
      ]
    ],
    "faq": [
      [
        "Is a higher swap count proof of more traders?",
        "No. One operator may control multiple wallets and execute many transactions."
      ],
      [
        "Does a session's reported volume equal profit?",
        "No. Volume measures activity, not trading profitability."
      ],
      [
        "Does a bot guarantee market attention or trending placement?",
        "No. Market data, venue rules and independent participation determine what others see, and no outcome is guaranteed."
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
