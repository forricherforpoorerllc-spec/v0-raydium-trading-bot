import type { PublicGuide } from "./guide-types"

/** Creation and cost guides: answer educational intent, not tool landing-page intent. */
export const creationGuides = [
  {
    "slug": "how-to-create-a-solana-token",
    "title": "How to Create a Solana Token",
    "seoTitle": "How to Create a Solana Token: Step-by-Step",
    "description": "Learn how to create a Solana SPL token, choose supply and decimals, set mint and freeze authority, add metadata, and verify the new mint on-chain.",
    "category": "Create",
    "summary": "A practical walkthrough from token idea to verified SPL mint.",
    "intro": "You can create a Solana token without writing your own smart contract. The harder part is making the right decisions before you sign: what program the mint will use, how much supply to issue, which permissions to keep and whether you actually need a trading market. Here is the order that makes those decisions easier.",
    "takeaways": [
      "Creating a mint is different from launching a market or adding liquidity.",
      "Supply, decimals and mint authority deserve a final check before signing.",
      "Save the mint address and transaction signature; names and logos are not unique identifiers."
    ],
    "sections": [
      {
        "heading": "1. Decide whether you want a token or a launch",
        "paragraphs": [
          "Start by separating the asset itself from the market where it might trade. A basic Solana token has a mint address, a supply, decimals and authority settings. A Pump.fun or Raydium LaunchLab launch adds a venue-specific trading process. A Raydium CPMM pool is yet another step for a mint that already exists.",
          "If your goal is to distribute a token to your community, a standard SPL mint may be enough initially. If your goal is a bonding-curve launch, use the appropriate launchpad rather than creating a second standalone token first. Writing down the intended result prevents unnecessary fees and duplicate mints."
        ]
      },
      {
        "heading": "2. Choose classic SPL or Token-2022",
        "paragraphs": [
          "Solana has an original Token Program and an extension-enabled Token-2022 program. Classic SPL covers the normal mint, transfer and burn lifecycle and is widely used. Token-2022 adds optional behavior such as on-mint metadata and transfer fees, but the combination of extensions can affect wallet and pool compatibility.",
          "For a straightforward fungible token, classic SPL is a simpler default. Choose Token-2022 when there is a specific feature you require, and confirm the programs where people will actually use it. A classic SPL mint cannot become a Token-2022 mint merely by updating its ticker or metadata later."
        ]
      },
      {
        "heading": "3. Prepare the name, ticker and logo",
        "paragraphs": [
          "Choose a recognizable name and a short ticker, write a clear description and prepare artwork you have permission to publish. A square image that remains legible at small sizes is more useful than a detailed illustration that turns into a blur inside a wallet. Check every project link before storing it in metadata.",
          "Names, symbols and logos help people recognize a token; they do not prove that a token is authentic. Other mints can use the same name or ticker. When you eventually publish your project information, include the exact mint address so a reader can distinguish your asset from similarly named tokens."
        ]
      },
      {
        "heading": "4. Set supply and decimals without mixing them up",
        "paragraphs": [
          "Supply is the number of displayed tokens you intend to issue. Decimals tell the token program how finely one displayed token can be divided. One million tokens with six decimals are still one million displayed tokens: each whole token simply has one million base units available for accounting and transfers.",
          "Choose a supply that matches the purpose and distribution plan rather than copying another launch. Confirm whether the creation form expects whole tokens or base units before signing. Decimals are set at mint initialization and are not a cosmetic wallet setting you can casually change afterward."
        ]
      },
      {
        "heading": "5. Understand the two main authorities",
        "paragraphs": [
          "Mint authority can create more units after the original supply is issued. If you want a permanently fixed supply, consider whether and when that permission should be revoked. Removing it is irreversible. A fixed mint supply does not guarantee market demand, a listing or an increase in price.",
          "Freeze authority is a separate permission. When retained, it can be used to restrict eligible token accounts, which affects whether their owners can transfer tokens. Decide whether that power is appropriate and disclose it. If you later remove freeze authority, check whether any accounts are already frozen before losing the ability to thaw them."
        ]
      },
      {
        "heading": "6. Review the wallet funding and transaction",
        "paragraphs": [
          "A token creation transaction needs SOL for execution and the accounts it initializes. Metadata storage and any additional account creation can affect the funding requirement. A third-party interface may also charge a separate service fee. Those costs are not the same as money you might later deposit into a trading pool.",
          "On the token creator screen, verify the program selection, name, ticker, image, supply, decimals and authorities one last time. Pay particular attention to permanent permission choices. Check the actual transaction estimate presented by the application rather than assuming the price on an informational page is the final mainnet quote."
        ]
      },
      {
        "heading": "7. Create the token and save its address",
        "paragraphs": [
          "Submit the operation through a wallet or signing method you are authorized to control. A successful submission should produce a transaction signature and, once creation finalizes, a mint address. The mint identifies the asset; the associated token account is where a holder's balance for that mint is stored.",
          "Keep the signature and mint address in a secure project record. If your browser disconnects while the transaction is pending, check the original signature before trying again. An interrupted page is not proof that the on-chain instructions failed, and repeating creation can leave you with two different mints."
        ]
      },
      {
        "heading": "8. Verify the token before announcing it",
        "paragraphs": [
          "Open a trusted Solana explorer and inspect the mint's program, total supply, decimals and current authority addresses. Confirm that initial issuance went to the intended token account. If a wallet does not display the logo immediately, investigate the metadata URI and indexing delay instead of creating a replacement token.",
          "Only after those checks should you decide on trading access. A mint can exist without any liquidity pool. If you want to open a market for an existing compatible token, compare the relevant Raydium or PumpSwap pool routes, estimate the capital required and confirm the resulting pool address separately."
        ]
      }
    ],
    "faq": [
      {
        "question": "Can I create a Solana token without coding?",
        "answer": "Yes. A guided minting interface can prepare the standard token instructions for you; you still need an authorized signer and enough SOL to cover the actual operation."
      },
      {
        "question": "Does creating a token automatically list it on an exchange?",
        "answer": "No. A mint and a trading venue are separate. A bonding-curve launch or liquidity pool requires its own supported workflow."
      },
      {
        "question": "Can I change the decimals after creation?",
        "answer": "Decimals are fixed when the mint is initialized. Review them before signing."
      },
      {
        "question": "How do I prove which token I created?",
        "answer": "Share the exact mint address and verify the confirmed creation transaction on-chain."
      }
    ],
    "refs": [
      {
        "label": "Solana documentation: Tokens and token accounts",
        "url": "https://solana.com/developers/docs/tokens"
      },
      {
        "label": "Solana documentation: Create a mint",
        "url": "https://solana.com/developers/docs/tokens/basics/create-mint"
      },
      {
        "label": "Solana documentation: Token extensions",
        "url": "https://solana.com/developers/docs/tokens/extensions"
      }
    ],
    "relatedTools": [
      "solana-token-creator",
      "token-2022-creator",
      "raydium-pool-creator"
    ],
    "relatedGuides": [
      "solana-token-creation-cost",
      "spl-vs-token-2022",
      "how-to-create-a-solana-meme-coin"
    ],
    "action": {
      "href": "/dashboard/create-token",
      "label": "Create a Solana token",
      "description": "Use the existing guided form to set the token details, supply and authorities."
    }
  },
  {
    "slug": "solana-token-creation-cost",
    "title": "How Much Does It Cost to Create a Solana Token?",
    "seoTitle": "Solana Token Creation Costs Explained",
    "description": "Understand what Solana token creation really costs: network fees, rent, metadata, optional service charges, creator purchases and liquidity deposits.",
    "category": "Create",
    "summary": "Separate mint fees from network costs, creator buys and liquidity.",
    "intro": "A token mint, a launchpad launch and a funded liquidity pool are three different purchases or transactions. Quoting a single 'Solana token creation price' without explaining which one you mean can make a project budget look much smaller than it is. Here is how to separate the costs before committing SOL.",
    "takeaways": [
      "Mint-account funding and network fees are not the same as a service charge.",
      "Creator purchases and pool liquidity are assets at trading risk, not setup fees.",
      "A development fee table is not a substitute for the actual signed mainnet transaction."
    ],
    "sections": [
      {
        "heading": "Start with the operation you want",
        "paragraphs": [
          "Creating a basic SPL token can be a smaller transaction than creating the token and launching a market. A Pump.fun or LaunchLab launch may initialize venue-specific accounts and optionally include an initial purchase. Creating a Raydium or PumpSwap pool typically requires an existing mint and liquidity deposits on both sides.",
          "Before comparing prices, decide whether you want a standalone mint, a bonding-curve launch, a market for an existing token or a combined pool-and-initial-buy workflow. Different interfaces charge for different services, and the lowest advertised creation fee does not tell you what the whole project will cost."
        ]
      },
      {
        "heading": "Network transaction fees",
        "paragraphs": [
          "Solana charges transaction fees when instructions are processed. Some workflows also add priority fees to improve the chance of timely inclusion. The amount depends on the instructions, transaction size, compute settings and current network conditions. If a launch requires more than one transaction, each submission can create additional execution costs.",
          "Do not confuse a transaction signature with a fee quote. A transaction can fail while still using network resources, and a read-only preview that never broadcasts cannot verify what the eventual mainnet execution will cost. Keep enough SOL for the transaction itself rather than committing every last lamport to a purchase or pool."
        ]
      },
      {
        "heading": "Account creation and rent",
        "paragraphs": [
          "A mint, token account, metadata account or other program account requires an on-chain balance appropriate to its size. A Token-2022 mint with certain extensions may need more space than an ordinary mint. The SOL placed in those accounts is often described as a rent-exempt deposit rather than a payment collected by the website.",
          "Some eligible token accounts can later be closed and return their remaining SOL deposit to an authorized recipient. That is conditional: the account must satisfy the program's closure rules. You should not assume every account can be closed, that a mint can always be closed or that network transaction fees will be returned."
        ]
      },
      {
        "heading": "Metadata and artwork",
        "paragraphs": [
          "A name, symbol, description and token image may require hosting a metadata document or initializing supported metadata fields. A separate metadata account and Token-2022 on-mint metadata can have different storage requirements. Large images should be hosted and referenced appropriately rather than treated as data stored inside an ordinary mint account.",
          "Artwork costs depend on how the creator supplies and hosts it, not on the number of tokens issued. Check whether a service provides the image-hosting step and whether the metadata link remains accessible after launch. A cheap mint is not especially useful if its logo or project metadata points to a broken resource."
        ]
      },
      {
        "heading": "Platform service charges",
        "paragraphs": [
          "A third-party application can charge its own platform fee in addition to protocol and network costs. The development pricing code for this application lists distinct base fees for Raydium CPMM, AMM V4, PumpSwap, Pump.fun and LaunchLab workflows. Those values are an implementation reference, not a verified production checkout offer.",
          "Do not confuse the application service fee with the launch venue's own published fee schedule. For example, Pump.fun documents its direct coin-creation charge separately from trading and migration fees. Confirm the price in the actual application's review screen and read the current venue rules before authorizing a transaction."
        ]
      },
      {
        "heading": "Creator purchases and extra wallets",
        "paragraphs": [
          "An optional creator purchase spends SOL to buy the token when the supported launch route permits it. The SOL is traded and the acquired tokens can change in value. That is not equivalent to a service charge for registering a token name. Slippage, venue charges and transaction costs can add to the purchase's effective cost.",
          "Some combined launch flows support optional additional buyer wallets and may charge for those extras separately. Multiple addresses controlled by one person are not independent market demand. Budget the SOL sent to those wallets as funded capital, and any separate service charge as an expense; the distinction matters when you reconcile balances."
        ]
      },
      {
        "heading": "Liquidity is capital at risk",
        "paragraphs": [
          "A liquidity pool needs both assets in the pair. If you seed a SOL/token pool, the tokens and SOL are committed to reserves that other traders interact with. That is very different from paying a fixed fee to an application provider. The position can change in value and can be subject to market, impermanent-loss and program risks.",
          "The amount of liquidity is a project decision rather than a universal minimum that works for every asset. Depositing more assets changes depth and price impact, but it does not create outside demand or guarantee that a pool will retain its value. Know what withdrawal rights you keep and how LP ownership is recorded."
        ]
      },
      {
        "heading": "Build a budget that survives the final review",
        "paragraphs": [
          "Write down separate line items for network fees, priority fees, required account deposits, metadata hosting, the application service charge, venue charges, optional initial purchases and pool liquidity. Mark which figures are expenses, which are conditionally recoverable deposits and which are assets exposed to market movements.",
          "Keep a small SOL buffer for follow-up transactions and account management. Recalculate the budget if you switch token programs, choose a different launch venue or enable extra options. The final source of truth before signing is the actual transaction and current terms, not an article's example or an old screenshot."
        ]
      }
    ],
    "faq": [
      {
        "question": "Is creating a Solana token completely free?",
        "answer": "Not when a transaction creates on-chain accounts. Network fees and account funding apply even if an interface has no separate creation service fee."
      },
      {
        "question": "Does a liquidity deposit count as the token creation fee?",
        "answer": "No. It is capital placed into a trading pool and exposed to that pool's risks."
      },
      {
        "question": "Can I reclaim account rent later?",
        "answer": "Some eligible empty token accounts can return their rent deposit when closed by an authorized signer. Not every account qualifies."
      },
      {
        "question": "Are application fees the same as Pump.fun or Raydium fees?",
        "answer": "No. Check the application service quote and each venue's published rules separately."
      }
    ],
    "refs": [
      {
        "label": "Solana: Account and token fundamentals",
        "url": "https://solana.com/developers/docs/tokens"
      },
      {
        "label": "Solana: Close a token account",
        "url": "https://solana.com/developers/docs/tokens/basics/close-account"
      },
      {
        "label": "Pump.fun: Official fee schedule",
        "url": "https://pump.fun/docs/fees"
      }
    ],
    "relatedTools": [
      "solana-token-creator",
      "pump-fun-token-creator",
      "raydium-pool-creator"
    ],
    "relatedGuides": [
      "how-to-create-a-solana-token",
      "how-to-create-a-solana-meme-coin",
      "how-to-create-a-raydium-liquidity-pool"
    ],
    "action": {
      "href": "/pricing",
      "label": "Review the fee breakdown",
      "description": "Compare the development fee reference with network costs and liquidity requirements."
    }
  },
  {
    "slug": "spl-vs-token-2022",
    "title": "SPL Token vs. Token-2022: Which Should You Use?",
    "seoTitle": "SPL vs Token-2022: Features & Compatibility",
    "description": "Compare classic SPL tokens with Token-2022 for Solana creation, metadata, transfer fees, wallet support, pool compatibility and authority management.",
    "category": "Create",
    "summary": "Choose a token program based on features and real compatibility.",
    "intro": "Both the original Solana Token Program and Token-2022 can represent fungible tokens. The difference is not that one makes a token 'better': Token-2022 introduces optional extensions that change how certain accounts or transfers behave. Those features are useful in the right project, but they can also complicate integrations.",
    "takeaways": [
      "Classic SPL is a practical choice when standard minting and broad compatibility are enough.",
      "Token-2022 adds extensions, not automatic support for every wallet or pool.",
      "A token program is attached to the mint and cannot be switched afterward by editing metadata."
    ],
    "sections": [
      {
        "heading": "What classic SPL gives you",
        "paragraphs": [
          "The original Token Program supports the normal token lifecycle: creating a mint, issuing supply, transferring balances, approving delegates, freezing eligible token accounts and burning units. Its familiar account structure and broad adoption make it a reasonable choice for projects that do not need special token behavior.",
          "Classic SPL does not mean the token has no controls. A mint can retain issuance authority, and a freeze authority may still exist. Review those permissions separately from the token program name. A widely compatible program is not a substitute for transparent supply and authority disclosures."
        ]
      },
      {
        "heading": "What Token-2022 adds",
        "paragraphs": [
          "Token-2022 implements the core token model and supports additional extensions. Examples include metadata pointers, on-mint token metadata, transfer fees and several specialized account or transfer behaviors. Extensions are selected for particular mints and accounts rather than applied to every Token-2022 token automatically.",
          "The meaningful question is which exact extensions you want and why. A transfer-fee token, a token with on-mint metadata and a plain Token-2022 mint may behave differently in a wallet or liquidity venue. Check whether your chosen creator exposes the feature you need before assuming all available extensions are supported."
        ]
      },
      {
        "heading": "Metadata: separate account or on the mint",
        "paragraphs": [
          "Classic SPL projects often use a metadata program to associate a token name, ticker and image URI with the mint. Token-2022 can use metadata pointer and token metadata extensions to store supported information on the mint. Either way, a display name or image is not the unique on-chain identity of the asset.",
          "If your plan includes changing a description or artwork later, consider who controls the metadata update authority. Removing that authority can make updates impossible. A wallet might cache a logo, so confirm the actual metadata location and permission state rather than using a stale image as proof that an update failed."
        ]
      },
      {
        "heading": "Transfer fees are a specific extension",
        "paragraphs": [
          "A Token-2022 transfer-fee mint can withhold an amount from eligible token transfers using a configured basis-point rate and maximum. The withheld amount is in the transferred token, not the SOL paid for network execution. Separate authorities can control fee configuration and authorized withdrawal of withheld amounts.",
          "If holders will pay a transfer fee, explain it before they transact. Check whether your intended pool or swap route can correctly process that exact extension. The presence of a fee extension does not guarantee earnings or make the token compatible with every market."
        ]
      },
      {
        "heading": "Wallet and exchange support matters more than labels",
        "paragraphs": [
          "An address can own a Token-2022 token without every exchange, bridge or AMM supporting all of its extensions. A venue may accept some Token-2022 mints and reject others with particular settings. Compatibility can also differ between the underlying protocol and the specific application form you are using.",
          "If you plan to seed a pool, verify the mint owner program, enabled extensions and route before spending SOL. The existing classic SPL Raydium CPMM pool-only form is not a blanket promise that every extension-bearing Token-2022 mint will work. Ask for program-specific evidence rather than trusting the word 'supported' without details."
        ]
      },
      {
        "heading": "Supply, decimals and authorities still matter",
        "paragraphs": [
          "Both token programs use mint addresses to identify assets and token accounts to hold balances. Supply and decimals have the same basic meaning: units issued and the fraction size. Mint and freeze authorities retain distinct jobs, and wrong choices can outlast the creation screen.",
          "Token-2022 can add other permission types, so an authority audit should list all enabled extensions and their owners. A token with revoked mint authority could still have separate powers under another configured extension. Describe the powers that remain rather than telling holders that 'ownership is renounced' without evidence."
        ]
      },
      {
        "heading": "Which program fits common projects?",
        "paragraphs": [
          "For a straightforward fungible token that needs wide support for transfers and typical pool creation, classic SPL is often the simpler route. For a token where on-mint metadata or a supported token-denominated transfer fee is essential, Token-2022 may be the better fit. Neither choice makes trading profitable or guarantees adoption.",
          "Decide from your real requirements, then test compatibility with the exact wallets and venues your holders will use. If your token has already been minted under one program, changing its name will not migrate the token program. Any replacement mint is a different asset with its own distribution considerations."
        ]
      },
      {
        "heading": "A practical pre-creation checklist",
        "paragraphs": [
          "Write down the token's purpose, target venues, supply, decimals, intended metadata model and every authority you want to keep. For Token-2022, add the exact extensions and any fee configuration. Verify which fields the chosen creation form supports and what account funding each option requires.",
          "After creation, verify the mint's owner program on-chain rather than inferring it from the ticker. Check enabled extensions and authority addresses, and share the canonical mint address in your project materials. That verification matters more than whether the token happens to display correctly in a single wallet immediately."
        ]
      }
    ],
    "faq": [
      {
        "question": "Is Token-2022 newer and automatically better?",
        "answer": "No. It offers optional features; the best choice depends on project requirements and compatibility."
      },
      {
        "question": "Can a classic SPL token be converted into Token-2022?",
        "answer": "Not in place. A new mint under the other program is a different asset."
      },
      {
        "question": "Does Token-2022 require a transfer fee?",
        "answer": "No. Transfer fees are an optional extension, not a default feature of every Token-2022 mint."
      },
      {
        "question": "Do all pools accept Token-2022?",
        "answer": "No. Check the exact program and enabled extensions with the intended route."
      }
    ],
    "refs": [
      {
        "label": "Solana: Token Programs",
        "url": "https://solana.com/developers/docs/tokens"
      },
      {
        "label": "Solana: Token extension overview",
        "url": "https://solana.com/developers/docs/tokens/extensions"
      },
      {
        "label": "Solana: Transfer fee extension",
        "url": "https://solana.com/developers/docs/tokens/extensions/transfer-fees"
      }
    ],
    "relatedTools": [
      "solana-token-creator",
      "token-2022-creator",
      "solana-token-metadata"
    ],
    "relatedGuides": [
      "how-to-create-a-solana-token",
      "solana-token-creation-cost",
      "token-2022-transfer-fees-explained"
    ],
    "action": {
      "href": "/dashboard/create-token",
      "label": "Choose your token program",
      "description": "The creation form lets you review classic SPL and supported Token-2022 options."
    }
  },
  {
    "slug": "how-to-create-a-solana-meme-coin",
    "title": "How to Create a Meme Coin on Solana",
    "seoTitle": "How to Create a Solana Meme Coin: Launch Guide",
    "description": "Plan a Solana meme coin launch: choose Pump.fun, LaunchLab or an SPL mint, prepare metadata, understand bonding curves and verify launch costs and pool status.",
    "category": "Create",
    "summary": "Pick a launch route, prepare the token and understand what follows.",
    "intro": "Creating a meme coin is technically similar to creating other fungible tokens. What changes is the launch experience: some creators start with a standalone SPL mint and later provide liquidity, while others choose a launchpad with an initial bonding curve. The route matters more than the label 'meme coin.'",
    "takeaways": [
      "Decide on the launch venue before creating a standalone mint.",
      "A memorable ticker and image help recognition; the mint address proves identity.",
      "A creator purchase, bonding-curve trade or chart does not guarantee independent demand."
    ],
    "sections": [
      {
        "heading": "1. Start with a project idea people can identify",
        "paragraphs": [
          "Choose a clear theme, a name you are entitled to use and a ticker that is easy to distinguish in a wallet. Prepare a square image and a short description explaining what the coin represents. You do not need to promise investment returns or invent a complex utility to explain a simple community token.",
          "Check whether another team already uses the name, artwork or account links. A copied brand can confuse holders and create avoidable disputes. The eventual mint address is the unique identifier, so plan to put it in your own official posts after the token is created."
        ]
      },
      {
        "heading": "2. Choose between a mint and a launchpad",
        "paragraphs": [
          "A standard SPL token creator initializes a mint and can issue supply without opening a trading market. A bonding-curve launchpad is designed to create a token and make it tradable through the venue's initial mechanism. These approaches solve different problems; neither is inherently the right choice for every project.",
          "If you want a token for controlled distribution or testing, a plain mint can be sufficient. If you want an initial market with a venue-managed curve and potential graduation, compare Pump.fun and Raydium LaunchLab. Do not mint once in a standard creator and then assume the same asset can be 'created' again in a launchpad flow."
        ]
      },
      {
        "heading": "3. Understand how Pump.fun launches",
        "paragraphs": [
          "Pump.fun accepts a name, symbol, description and artwork and starts the token on its bonding-curve market when creation finalizes. The venue describes its own coin-creation fee schedule, network costs and conditions for migration to PumpSwap. Its current rules can change, so use the official documentation and the actual transaction preview.",
          "Some third-party applications offer a Pump.fun creation interface and may charge their own service fee even if the venue's direct coin creation has no platform creation charge. Keep those two charges separate. If the creator chooses to buy tokens at launch, that purchase also has its own trade and execution costs."
        ]
      },
      {
        "heading": "4. Understand the Raydium LaunchLab alternative",
        "paragraphs": [
          "Raydium LaunchLab also offers a launch-curve approach, with its standard configuration designed to progress to a Raydium liquidity pool if graduation conditions are reached. The existing LaunchLab form supports token metadata and an optional creator purchase, but that does not mean every advanced curve or vesting setting offered by the wider Raydium ecosystem is exposed.",
          "Pick the launch venue based on its rules, expected destination market, compatibility and your intended community. A promise that a token will graduate by a certain time would be misleading: trading demand, venue rules and completed on-chain migration determine whether the transition happens."
        ]
      },
      {
        "heading": "5. Prepare the token details carefully",
        "paragraphs": [
          "Before opening a launch screen, settle on the exact ticker, name, image and description. Small errors matter when the result is an immutable mint address and a token page that other people may bookmark. Verify the destination of any social link so it does not point to an unrelated or unverified account.",
          "Use artwork that still looks clear at icon size. Keep a copy of the description and the final mint address in your project records. A similar token symbol is not enough to authenticate the asset, and a social post announcing a token should never force readers to guess which mint is legitimate."
        ]
      },
      {
        "heading": "6. Know what a bonding curve does",
        "paragraphs": [
          "A bonding curve quotes trades from its own state and pricing rules. Buys and sells change that state, so the next quoted price can differ from the last one. This is not the same as a standalone constant-product pool you seed with arbitrary token and SOL deposits.",
          "An initial market can be available immediately without proving a large or deep external market exists. Price changes on thin or early markets can be sharp. Avoid interpreting a small number of operator-controlled trades as independent interest or telling holders that a particular return is likely."
        ]
      },
      {
        "heading": "7. Decide whether a creator buy makes sense",
        "paragraphs": [
          "Some launch forms allow an optional first purchase by the creator. That is a real funded trade: SOL is exchanged for tokens and the holdings can lose value. It is not a requirement to prove authenticity or a substitute for creating an honest project description.",
          "If you choose an initial buy, review the price impact, fees, capital required and transaction structure. Multiple wallets you control do not represent unrelated buyers. Report your own holdings and material authority settings accurately rather than relying on trading activity to imply outside adoption."
        ]
      },
      {
        "heading": "8. Verify the launch and any later migration",
        "paragraphs": [
          "When creation completes, save the mint address and transaction signature. Check the on-chain record and official launch status before posting a trading link. If the browser disconnects, look up the original transaction instead of immediately launching a duplicate token.",
          "If the venue later graduates the token, verify the destination pool and program. Pump.fun and Raydium LaunchLab have different venue-specific transition routes. A visible token page or chart is not proof that a new pool is finalized, and you should not announce migration until its destination can be identified independently."
        ]
      }
    ],
    "faq": [
      {
        "question": "Can I make a Solana meme coin without writing code?",
        "answer": "Yes. Guided token creators and supported launchpad interfaces can prepare the necessary transactions."
      },
      {
        "question": "Do I have to launch on Pump.fun?",
        "answer": "No. A standard SPL mint or Raydium LaunchLab may be a better route depending on what you want the token to do."
      },
      {
        "question": "Does Pump.fun charge a coin-creation fee?",
        "answer": "Pump.fun documents its direct venue creation pricing separately. Third-party tools can add their own platform charges, and network costs still apply."
      },
      {
        "question": "Does a first buy make a token successful?",
        "answer": "No. A creator purchase is a trade by the creator, not evidence of independent demand or a guarantee of future value."
      }
    ],
    "refs": [
      {
        "label": "Pump.fun: Create a coin",
        "url": "https://pump.fun/docs/create-coin"
      },
      {
        "label": "Pump.fun: Fees",
        "url": "https://pump.fun/docs/fees"
      },
      {
        "label": "Solana: Tokens",
        "url": "https://solana.com/developers/docs/tokens"
      }
    ],
    "relatedTools": [
      "pump-fun-token-creator",
      "raydium-launchlab",
      "solana-token-creator"
    ],
    "relatedGuides": [
      "pump-fun-vs-raydium-launchlab",
      "how-to-create-a-solana-token",
      "solana-token-creation-cost"
    ],
    "action": {
      "href": "/tools#launch",
      "label": "Compare Solana launch tools",
      "description": "Review Pump.fun and Raydium LaunchLab before creating your token."
    }
  }
] satisfies readonly PublicGuide[]
