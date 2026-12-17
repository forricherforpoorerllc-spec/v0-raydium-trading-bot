import type { PublicGuide } from "./guide-types"

/** Authority, fee and market-metric education. Avoid promotional demand claims. */
export const managementGuides = [
  {
    "slug": "how-to-burn-solana-tokens",
    "title": "How to Burn Solana Tokens",
    "seoTitle": "How to Burn Solana Tokens Safely",
    "description": "Learn how Solana token burns work, who can authorize one, how to choose a partial or full balance, and how to verify the reduced supply on-chain.",
    "category": "Manage",
    "summary": "Understand the difference between burning supply and locking liquidity.",
    "intro": "Burning a token is an irreversible on-chain action. It decreases a token account's balance and the mint's total supply; it is not the same as sending tokens to an inaccessible address or locking liquidity. Before making a burn, check the exact mint, the wallet authorized to sign and the amount you intend to remove.",
    "takeaways": [
      "A normal burn requires authority over the token account, not just ownership of the mint.",
      "Decimals change how raw units are displayed, so check the human-readable amount.",
      "Token burns and LP-token burns affect different assets and rights."
    ],
    "sections": [
      {
        "heading": "What happens when a Solana token is burned?",
        "paragraphs": [
          "The token program's burn instructions remove tokens from an eligible account and reduce the mint's recorded total supply. For example, burning 10,000 units from a wallet with 50,000 leaves 40,000 in that source account, assuming no other balance changes. The mint supply decreases by the same amount.",
          "A burn is permanent once finalized. It does not send the tokens to a wallet where someone can later retrieve them, and a recovery interface cannot reverse it. The chain records what occurred, but how holders interpret the change is a separate question."
        ]
      },
      {
        "heading": "Who has permission to burn?",
        "paragraphs": [
          "Ordinarily, the source token account owner or an approved delegate authorizes the burn. The mint authority controls additional issuance and is not automatically entitled to burn balances held by unrelated accounts. Specialized extensions can add other permissions, so inspect the exact program and authority state for your mint.",
          "Before entering a key or approving a transaction, identify which account holds the balance to be burned. If you operate several generated or imported wallets, don't assume the interface selected the intended one. An unauthorized or wrongly signed burn should fail, but an authorized burn of the wrong amount can still cause permanent loss."
        ]
      },
      {
        "heading": "Identify the token by its mint address",
        "paragraphs": [
          "Different Solana tokens can use the same name, ticker or image. Copy the full mint address from a trusted record and confirm that the source wallet actually holds a balance of that mint. The correct address matters much more than the logo displayed in a wallet list.",
          "Check the token program as well. A tool may support classic SPL and certain Token-2022 burns, but a particular extension can affect permissions. Don't proceed simply because a label looks familiar or another mint was burned successfully last week."
        ]
      },
      {
        "heading": "Choose partial or full-balance burn",
        "paragraphs": [
          "A partial burn removes the quantity you specify, leaving the remainder in the selected account. A full-balance burn removes the eligible balance displayed for that source account. Neither action affects tokens held in other wallets unless additional authorized instructions explicitly target those accounts.",
          "Review the displayed decimal precision carefully. Raw on-chain token amounts use integer base units, while most user interfaces display whole tokens with a decimal point. A mistake in unit conversion can change the burn amount by orders of magnitude. Use the actual final transaction amount rather than a rough mental estimate."
        ]
      },
      {
        "heading": "Burning supply is not locking a liquidity pool",
        "paragraphs": [
          "Burning your project's fungible tokens reduces their total supply. Liquidity-provider tokens, or an equivalent LP ownership position, represent rights associated with pool deposits. Burning or locking LP ownership can affect whether liquidity can later be withdrawn, but those are separate assets and instructions.",
          "Don't say liquidity is locked because you burned some supply. Conversely, don't claim total token supply fell because LP tokens were destroyed. Check which mint was affected and what rights the particular pool program attaches to LP positions."
        ]
      },
      {
        "heading": "Does a burn increase a token's price?",
        "paragraphs": [
          "Burns change supply, not independent demand. Market prices depend on what buyers and sellers actually do, available liquidity and many other factors. A burn may be meaningful for a project's supply policy, but it cannot guarantee a price increase or new trading interest.",
          "If you publish a burn announcement, provide the transaction signature, original mint and amount removed. Explain whether mint authority is still active, because future issuance could affect the supply after the burn. Transparent context is more useful than a promotional percentage without an on-chain reference."
        ]
      },
      {
        "heading": "Confirm before signing",
        "paragraphs": [
          "Open the supported burn tool and check the selected mint, source token account, spendable balance, displayed units and final quantity. Verify that the signer is authorized for that source. An irreversible-action confirmation deserves careful reading even if you have done the operation before.",
          "Keep enough SOL for the network transaction. A successful click is not yet a finalized burn. If the interface times out after signing, do not automatically retry the same amount; the first transaction may still finalize and reduce the available balance."
        ]
      },
      {
        "heading": "Verify the burn on-chain",
        "paragraphs": [
          "Once the operation finalizes, check the transaction's burn instruction, affected source account and new supply in a trusted explorer. Save the signature so anyone can distinguish the confirmed result from an unsubmitted intention or mockup.",
          "If the displayed wallet balance remains stale, refresh from the chain rather than sending a second burn. Remember that empty-token-account closure is a separate operation to return eligible rent; it does not undo the burn or recreate the removed supply."
        ]
      }
    ],
    "faq": [
      {
        "question": "Can I burn just part of my balance?",
        "answer": "Yes. A partial burn reduces the account balance and mint supply by the specified authorized quantity."
      },
      {
        "question": "Can I recover burned tokens?",
        "answer": "No. A finalized burn permanently removes those units from supply."
      },
      {
        "question": "Can mint authority burn tokens held by anyone?",
        "answer": "No. Ordinary burns need source-account authority or another explicitly granted program permission."
      },
      {
        "question": "Is burning LP tokens the same as burning my token?",
        "answer": "No. LP tokens represent liquidity ownership rights; the effect is different from reducing the underlying token mint supply."
      }
    ],
    "refs": [
      {
        "label": "Solana: Burn token instruction",
        "url": "https://solana.com/developers/docs/tokens/basics/burn-tokens"
      },
      {
        "label": "Solana: Token accounts and authorities",
        "url": "https://solana.com/developers/docs/tokens"
      },
      {
        "label": "Solana: Close token account",
        "url": "https://solana.com/developers/docs/tokens/basics/close-account"
      }
    ],
    "relatedTools": [
      "solana-token-burn",
      "solana-freeze-authority",
      "wallet-recovery"
    ],
    "relatedGuides": [
      "solana-mint-vs-freeze-authority",
      "how-to-create-a-solana-token",
      "solana-token-creation-cost"
    ],
    "action": {
      "href": "/solana-token-burn",
      "label": "Explore the token burn tool",
      "description": "Review eligible balances and irreversible burns before opening the application."
    }
  },
  {
    "slug": "solana-mint-vs-freeze-authority",
    "title": "Solana Mint Authority vs. Freeze Authority",
    "seoTitle": "Solana Mint vs Freeze Authority Explained",
    "description": "Understand mint authority, freeze authority, token account freezes, irreversible revocation and what each permission means for Solana token holders.",
    "category": "Manage",
    "summary": "Know which powers can issue more supply and restrict transfers.",
    "intro": "A token's mint authority and freeze authority do different things, even though both appear near each other in a mint's settings. One can create additional token units. The other can change whether eligible token accounts are allowed to transfer. Understanding those powers is important before you issue a token or tell holders that it is fixed-supply or unrestricted.",
    "takeaways": [
      "Mint authority controls authorized new supply; freeze authority acts on token accounts.",
      "Revoking an authority is permanent and can have unintended consequences.",
      "Inspect on-chain state rather than relying on labels such as 'renounced' or 'safe'."
    ],
    "sections": [
      {
        "heading": "What is mint authority?",
        "paragraphs": [
          "A Solana mint stores an optional mint-authority address. When present, that authority can authorize the creation of new units under the program's rules. The current circulating or issued supply is a separate number: a token can have millions of units issued while its mint authority remains active.",
          "If a creator intends the supply never to increase through ordinary minting, revoking mint authority is one relevant step. That action does not destroy existing tokens and does not guarantee that buyers will value the asset. Review the issued supply before removing the permission."
        ]
      },
      {
        "heading": "What is freeze authority?",
        "paragraphs": [
          "Freeze authority is an optional power that can freeze eligible token accounts for a given mint. A frozen token account cannot perform ordinary token transfers and some other restricted actions until an authorized thaw. The rule applies to accounts, not to every Solana account on the network.",
          "Having freeze authority doesn't automatically make the token a scam, but it is a material control that should be described accurately. A creator might use it for a particular operational policy, while holders may prefer a mint that cannot freeze their balances. The right decision depends on the actual purpose and disclosures."
        ]
      },
      {
        "heading": "Can a mint authority freeze holders?",
        "paragraphs": [
          "Not merely by being the mint authority. Issuing more units and freezing an eligible account require different permissions. They may be assigned to the same signer, different signers or disabled independently, depending on mint initialization.",
          "A wallet that holds a large balance is not automatically entitled to freeze another holder's account. Before using a freeze tool, verify the mint's recorded freeze authority and the exact account state. Token ownership, mint ownership and account authority are not interchangeable terms."
        ]
      },
      {
        "heading": "Freezing and thawing a token account",
        "paragraphs": [
          "A freeze changes the status of a particular eligible token account, restricting normal operations. A thaw is a separate instruction that can restore the account to its ordinary state when an authorized freeze signer remains available. Neither instruction burns tokens or changes who owns their mint.",
          "Review the affected token accounts before submitting. If an account is already frozen, don't assume removing the authority will automatically thaw it. That assumption can leave a holder with an account that cannot be restored through the normal route."
        ]
      },
      {
        "heading": "What revocation really means",
        "paragraphs": [
          "Revoking mint authority removes the normal permission to create future units under that authority. Revoking freeze authority removes the normal permission to freeze or thaw eligible accounts. Those revocations cannot be undone by simply reconnecting the original wallet.",
          "The order matters when frozen accounts exist. Thaw eligible accounts before revocation if you intend them to return to normal transfer behavior, because revocation can make an existing freeze impossible to reverse. Write down which authority you plan to remove and why before signing."
        ]
      },
      {
        "heading": "What about Token-2022 authorities?",
        "paragraphs": [
          "Token-2022 supports additional extensions that may introduce metadata, transfer-fee or other specialized authorities. A project can have revoked mint authority while still retaining permissions under an enabled extension. That is why a one-line 'all authority revoked' claim can be misleading.",
          "Check the program owner, initialized extensions and addresses separately. A full audit should include every material permission affecting balances, transfers, metadata or fees. Don't assume two Token-2022 tokens behave identically because both use the same program."
        ]
      },
      {
        "heading": "How to verify current authority state",
        "paragraphs": [
          "Open the exact mint address in a trusted explorer. Read its mint-authority and freeze-authority fields, then inspect any relevant token-account status. When a field is disabled, confirm that the on-chain record actually shows no current authority rather than relying on a website badge.",
          "Keep the original mint address and revocation signatures in project records. If you tell holders your token has fixed supply or cannot freeze accounts, those statements should be supported by the current recorded state and any extension-specific controls, not by intentions alone."
        ]
      },
      {
        "heading": "Choose permissions before token creation",
        "paragraphs": [
          "Plan who will hold each authority, whether that signer needs to remain active and how the project will explain its permissions to users. Consider operational recovery needs before permanently revoking a power. You should know which future tasks become impossible without it.",
          "After creating the mint, check the exact addresses and conduct any intended changes in a deliberate order. An irreversible authority action is a poor place to experiment. If the browser times out, verify the original transaction before repeating the operation."
        ]
      }
    ],
    "faq": [
      {
        "question": "Does mint authority let me freeze token accounts?",
        "answer": "No. Minting and freezing are separate privileges unless the same signer was separately assigned both."
      },
      {
        "question": "Does revoking mint authority burn existing tokens?",
        "answer": "No. It stops ordinary future issuance through that authority but does not remove existing supply."
      },
      {
        "question": "Can I thaw after permanently revoking freeze authority?",
        "answer": "Usually not through that authority. Check and thaw relevant accounts before revoking if needed."
      },
      {
        "question": "Does Token-2022 only use mint and freeze authorities?",
        "answer": "No. Enabled extensions may add other independent permissions."
      }
    ],
    "refs": [
      {
        "label": "Solana: Token Program and mint fields",
        "url": "https://solana.com/developers/docs/tokens"
      },
      {
        "label": "Solana: Freeze token account",
        "url": "https://solana.com/developers/docs/tokens/basics/freeze-account"
      },
      {
        "label": "Solana: Token extensions",
        "url": "https://solana.com/developers/docs/tokens/extensions"
      }
    ],
    "relatedTools": [
      "solana-freeze-authority",
      "solana-token-creator",
      "token-2022-creator"
    ],
    "relatedGuides": [
      "how-to-create-a-solana-token",
      "spl-vs-token-2022",
      "how-to-burn-solana-tokens"
    ],
    "action": {
      "href": "/solana-freeze-authority",
      "label": "Review freeze and thaw operations",
      "description": "Learn what the existing tool requires before signing an authority-controlled change."
    }
  },
  {
    "slug": "token-2022-transfer-fees-explained",
    "title": "Token-2022 Transfer Fees Explained",
    "seoTitle": "Token-2022 Transfer Fees: Setup & Withdrawal",
    "description": "Learn how Token-2022 transfer fees work, what basis points and maximum fees mean, who can withdraw withheld tokens and what to verify before using a pool.",
    "category": "Manage",
    "summary": "Understand token-denominated transfer fees and authority-controlled collection.",
    "intro": "A Token-2022 transfer fee is not the same thing as a platform service fee or a Solana network fee. It is behavior configured on the token's mint: eligible transfers can withhold a portion of the transferred token amount. The details matter for both the issuer and anyone sending or receiving the token.",
    "takeaways": [
      "Withheld fees are token units, not SOL network charges.",
      "Configuration authority and withheld-fee withdrawal authority can be separate.",
      "Pool and wallet compatibility must be checked for the exact extension."
    ],
    "sections": [
      {
        "heading": "What the transfer-fee extension does",
        "paragraphs": [
          "Token-2022 can initialize a transfer-fee configuration on a mint. When eligible transfers occur, the program calculates an amount to withhold based on the configured rate and maximum. The recipient may receive less spendable token balance than the gross transfer amount.",
          "Not all Token-2022 mints have transfer fees. The extension must be present and configured. A classic SPL token cannot gain this exact Token-2022 behavior simply by changing a URL or symbol."
        ]
      },
      {
        "heading": "Basis points and maximum fee",
        "paragraphs": [
          "A basis point is one hundredth of a percent. For example, 100 basis points is 1%. If a transfer fee is set to 50 basis points, an eligible transfer of 1,000 displayed tokens would have a nominal fee of five tokens before applying the configured maximum and the program's rounding rules.",
          "A maximum fee limits what the extension may withhold on a single eligible transfer. Always check both the rate and maximum together: a percentage by itself can give holders an incomplete impression of the actual cost. Display units and mint decimals also matter when interpreting raw chain values."
        ]
      },
      {
        "heading": "Where withheld tokens are stored",
        "paragraphs": [
          "Withheld fees accumulate under the Token-2022 program's accounting rules. Fee amounts can be associated with recipient token accounts and may be harvested or withdrawn through authorized instructions. They remain units of the token mint rather than SOL reserved for network execution.",
          "Don't mistake every holder's token balance for accumulated fees the issuer can withdraw. The program separates ordinary spendable balances from eligible withheld amounts. A withdrawal tool must operate against the correct accounts and fee state, not transfer tokens out of unrelated wallets."
        ]
      },
      {
        "heading": "Two separate fee authorities",
        "paragraphs": [
          "The transfer-fee configuration can designate an authority for certain settings and a withdrawal authority for collecting eligible withheld tokens. Those duties need not belong to the same wallet. Mint authority, metadata authority and freeze authority are additional permissions with their own scope.",
          "Before creating the token, decide who should control fee configuration and withdrawals. Keep the permission structure understandable to your team and holders. Permanent changes can limit what can be done later, so do not treat authority selection as a purely cosmetic option."
        ]
      },
      {
        "heading": "How an authorized withdrawal works",
        "paragraphs": [
          "An eligible withdrawal checks the mint, accrued withheld amounts, destination token account and the configured withdrawal authority. The transaction moves the fee amount permitted by the program's rules. It does not automatically change the rate that future transfers will pay.",
          "The destination must use the correct mint, and the signer must have the recorded permission. After confirmation, verify both the change in withheld accounting and the recipient's token balance. If a request times out, check the original signature before repeating it."
        ]
      },
      {
        "heading": "A token fee is not a trading platform fee",
        "paragraphs": [
          "Fees on a Token-2022 transfer are denominated in the token itself. Solana network execution uses SOL, and a third-party creator or trading service can charge separate application fees. A swap venue may also have its own market fees. These charges should not be combined under one vague label.",
          "If you explain costs to holders, give the transfer-fee rate, maximum, possible venue charges and the token's intended use. Avoid saying that transfer fees guarantee revenue. Activity, fee collection and token value can all fluctuate."
        ]
      },
      {
        "heading": "Check wallets and liquidity venues",
        "paragraphs": [
          "Some swap programs and wallets correctly account for transfer-fee mints; others support only certain Token-2022 extensions. Even within one protocol, compatibility can depend on the exact extension combination and the route selected by the application.",
          "Before funding a pool, confirm the Token-2022 mint owner program and active extensions. A classic SPL-only pool form should not be assumed to work merely because the token is visible in your wallet. Test compatibility with the actual intended venue."
        ]
      },
      {
        "heading": "What to verify after configuring fees",
        "paragraphs": [
          "Inspect the mint's transfer-fee configuration on-chain, including the basis points, maximum, configuration authority and withdrawal authority. Record the settings so holders can understand how transfers behave. Check that any UI labels agree with the actual token-denominated values.",
          "After a real withdrawal, compare the transaction signature, withheld amount remaining and destination account balance. Do not equate a displayed 'collected' notice with proof that the blockchain finalized, and do not confuse withheld fees with funds belonging to a user's ordinary balance."
        ]
      }
    ],
    "faq": [
      {
        "question": "Are Token-2022 transfer fees paid in SOL?",
        "answer": "The withholding amount is in units of the transferred token. Solana execution fees are separate and paid in SOL."
      },
      {
        "question": "Does every Token-2022 token have transfer fees?",
        "answer": "No. The transfer-fee extension is optional."
      },
      {
        "question": "Can any holder collect the withheld fees?",
        "answer": "No. The configured withdrawal authority must authorize eligible fee withdrawals."
      },
      {
        "question": "Does withdrawing withheld fees stop future fees?",
        "answer": "No. Withdrawing and changing the fee configuration are distinct operations."
      }
    ],
    "refs": [
      {
        "label": "Solana: Token-2022 transfer fees",
        "url": "https://solana.com/developers/docs/tokens/extensions/transfer-fees"
      },
      {
        "label": "Solana: Token extensions",
        "url": "https://solana.com/developers/docs/tokens/extensions"
      },
      {
        "label": "Solana: Token account fundamentals",
        "url": "https://solana.com/developers/docs/tokens"
      }
    ],
    "relatedTools": [
      "token-2022-creator",
      "token-2022-transfer-fees",
      "solana-token-metadata"
    ],
    "relatedGuides": [
      "spl-vs-token-2022",
      "solana-mint-vs-freeze-authority",
      "solana-token-creation-cost"
    ],
    "action": {
      "href": "/token-2022-transfer-fees",
      "label": "Explore withheld-fee withdrawals",
      "description": "Check what a valid authority and a token-denominated balance mean in the app."
    }
  },
  {
    "slug": "solana-trading-volume-explained",
    "title": "Solana Trading Volume and Automated Activity",
    "seoTitle": "Solana Trading Volume: Bots, Wallets & Metrics",
    "description": "Understand Solana trading volume, transaction counts, automated trading sessions, wallet activity, liquidity and why on-chain trades are not proof of independent demand.",
    "category": "Manage",
    "summary": "Read on-chain activity carefully without confusing trade count and demand.",
    "intro": "A token chart can show many trades and still tell you very little about how many unrelated people want the asset. Trading volume measures amounts exchanged, while a session dashboard describes the activity of its own wallets and orders. Understanding those differences helps creators and readers avoid misleading conclusions.",
    "takeaways": [
      "Volume is not profit and is not a count of unique traders.",
      "Several wallet addresses can belong to the same operator.",
      "Only on-chain signatures establish which attempted transactions finalized."
    ],
    "sections": [
      {
        "heading": "What trading volume means",
        "paragraphs": [
          "Trading volume usually measures the value or number of units exchanged over a period. Data providers can calculate totals across a single pair, multiple pools or several venues. They may convert tokens into SOL or a fiat currency using different price observations. Two charts can therefore disagree even when both are reporting real chain activity.",
          "Volume is not revenue or profit. A token might record large buy and sell totals while traders lose money after fees and price impact. To interpret a volume figure, check the time window, pool addresses, units and data provider method instead of assuming the biggest number is the best."
        ]
      },
      {
        "heading": "Transaction count is a different metric",
        "paragraphs": [
          "Transaction count tells you how many recorded blockchain transactions met a provider's criteria. One swap can involve multiple instructions, and some instructions may not be successful trades. A session interface can also count attempted events before every transaction is finalized.",
          "Always distinguish submitted, confirmed and finalized outcomes. A live feed is useful for monitoring a session, but an individual transaction signature and explorer record are stronger evidence of what happened on-chain. A rapid sequence of entries does not automatically imply successful execution of every one."
        ]
      },
      {
        "heading": "Why wallet count is not holder count",
        "paragraphs": [
          "One person can control multiple Solana addresses, and one custodial service can control addresses used by many people. A bot session may create several wallets for its own operational purposes. Therefore a dashboard's number of wallets is not a count of independent buyers or community members.",
          "Likewise, a token's owner or holder count requires context about token accounts, authorities and shared custody. A change in the number of accounts can occur without an equivalent change in unique human participation. Be careful when using wallet metrics as promotional evidence."
        ]
      },
      {
        "heading": "How automated sessions appear on-chain",
        "paragraphs": [
          "An automated trading session can submit real swaps, produce transaction signatures and change balances. Its dashboard may show buys, sells, elapsed time, wallet funding and a live chart for the selected mint. Those are operational records for that session.",
          "On-chain execution alone does not establish why the trades occurred or whether the accounts belong to different participants. Transactions between related or coordinated wallets can create a misleading appearance of outside demand. Do not present operator-controlled activity as organic adoption."
        ]
      },
      {
        "heading": "Fees and slippage can overwhelm activity",
        "paragraphs": [
          "Real swaps may incur Solana network fees, venue charges, application fees and price impact. Slippage settings limit or influence acceptable execution relative to a quote, but they do not guarantee that a transaction lands or fills at a desired price. Repeat trading can consume capital even when prices look unchanged.",
          "A session wallet's raw SOL balance can differ from funds available for the next trade once costs and reserves are accounted for. A volume graph cannot tell you whether the strategy made a profit. Look at receipts, net balances and real costs before interpreting the result."
        ]
      },
      {
        "heading": "Liquidity depth matters",
        "paragraphs": [
          "A token can have a conspicuous chart while trading against a shallow pool. Thin reserves can cause large price changes on modest trades. To understand market quality, inspect the real pool address, token pair, reserves and any liquidity withdrawal permissions.",
          "Liquidity is not identical to turnover. A pool might see repeated buying and selling yet still offer poor depth to new participants. Conversely, a deep pool may record little activity over a short period. Evaluate each signal on its own terms."
        ]
      },
      {
        "heading": "What a Volume Bot dashboard can and cannot tell you",
        "paragraphs": [
          "The existing application shows session status, trades, wallets and chart context to help an authorized operator monitor activity. Its records can be useful for troubleshooting an execution failure, understanding how fees accrue and identifying which wallet took part in a submitted trade.",
          "It does not verify outside demand, guarantee a charting-site ranking or establish that automated activity was created by independent traders. Use the tool's operational readings for their actual purpose. If a session pauses or an RPC request fails, check the transaction signatures before estimating what happened."
        ]
      },
      {
        "heading": "Build a transparent market summary",
        "paragraphs": [
          "If you publish market metrics, state the source, measurement window, token mint and pool addresses. Separate observed exchange data from transactions initiated by your own operation or related wallets. Explain material mint and freeze permissions, liquidity ownership and where anyone can verify them.",
          "Readers can then make their own evaluation without relying on inflated claims. More transactions, more wallets or a striking chart pattern never guarantees a return. Accuracy and clear provenance matter more than trying to make one number look impressive."
        ]
      }
    ],
    "faq": [
      {
        "question": "Does a high trading volume guarantee a valuable token?",
        "answer": "No. Volume measures turnover and says nothing by itself about profit, token value or future demand."
      },
      {
        "question": "Does a bot with 20 wallets represent 20 buyers?",
        "answer": "No. Multiple wallets can be owned or controlled by one operator."
      },
      {
        "question": "Can a real on-chain trade still be misleading as a marketing claim?",
        "answer": "Yes. A real trade does not mean the counterparty or wallet is independent of the project."
      },
      {
        "question": "How can I verify an individual swap?",
        "answer": "Inspect the transaction signature, token mint, pool and finalized balance changes in a trusted explorer."
      }
    ],
    "refs": [
      {
        "label": "Solana: Transactions and confirmations",
        "url": "https://solana.com/developers/guides/advanced/confirmation"
      },
      {
        "label": "Solana: Token account fundamentals",
        "url": "https://solana.com/developers/docs/tokens"
      },
      {
        "label": "Raydium: CPMM pool mechanics",
        "url": "https://github.com/raydium-io/raydium-docs-v1/blob/main/products/cpmm/overview.mdx"
      }
    ],
    "relatedTools": [
      "solana-volume-bot",
      "solana-wallet-tools",
      "solana-liquidity-pool"
    ],
    "relatedGuides": [
      "raydium-cpmm-vs-amm-v4",
      "how-to-create-a-raydium-liquidity-pool",
      "solana-mint-vs-freeze-authority"
    ]
  }
] satisfies readonly PublicGuide[]
