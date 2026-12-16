"use client"

import { useEffect, useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { CircleHelp } from "lucide-react"

/**
 * Single dashboard help affordance for pointer, keyboard and touch.
 * Portals avoid clipping inside cards, modals, tables and sidebars.
 * Text is informational only: opening help never changes form values.
 */
export function HelpTooltip({ text, label = "this setting", compact = false }: { text: string; label?: string; compact?: boolean }) {
  const tooltipId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ left: 12, top: 48, above: false, width: 288 })
  // Signal readiness to browser tests; this does not affect rendering or form values.
  useEffect(() => { buttonRef.current?.setAttribute("data-help-ready", "true") }, [])

  useEffect(() => {
    if (!open) return
    const place = () => {
      const box = buttonRef.current?.getBoundingClientRect()
      if (!box) return
      const width = Math.min(288, window.innerWidth - 24)
      const left = Math.max(12, Math.min(window.innerWidth - width - 12,
        box.left + box.width / 2 - width / 2))
      const above = window.innerHeight - box.bottom < 154 && box.top > 154
      setPosition({
        left, top: above ? box.top - 8 : box.bottom + 8, above, width,
      })
    }
    const dismiss = (event: PointerEvent) => {
      if (!buttonRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    place()
    window.addEventListener("resize", place)
    window.addEventListener("scroll", place, true)
    document.addEventListener("pointerdown", dismiss)
    document.addEventListener("keydown", escape)
    return () => {
      window.removeEventListener("resize", place)
      window.removeEventListener("scroll", place, true)
      document.removeEventListener("pointerdown", dismiss)
      document.removeEventListener("keydown", escape)
    }
  }, [open])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Help: ${label}`}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        className={`inline-flex shrink-0 items-center justify-center rounded-full text-muted-foreground/80 hover:text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 transition-colors ${compact ? "h-4 w-4" : "h-6 w-6"}`}
        onPointerEnter={(event) => { if (event.pointerType === "mouse") setOpen(true) }}
        onPointerLeave={(event) => { if (event.pointerType === "mouse") setOpen(false) }}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) setOpen(true)
        }}
        onBlur={() => setOpen(false)}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          // A touch tap may also synthesize mouse/focus events. Opening is
          // idempotent; outside pointerdown, blur and Escape dismiss it.
          setOpen(true)
        }}
      >
        <CircleHelp className={compact ? "h-[12px] w-[12px]" : "h-[15px] w-[15px]"} aria-hidden="true" strokeWidth={1.8} />
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div
          id={tooltipId}
          role="tooltip"
          className="pointer-events-none max-h-[40vh] overflow-auto rounded-lg border border-primary/25 bg-card px-3 py-2.5 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-foreground shadow-2xl shadow-black/40"
          style={{
            position: "fixed",
            zIndex: 10000,
            left: position.left,
            top: position.top,
            width: position.width,
            transform: position.above ? "translateY(-100%)" : undefined,
          }}
        >
          {text}
        </div>,
        document.body,
      )}
    </>
  )
}

/** Page-specific fallbacks for fields whose original UI had no explanation. */
export const FIELD_HELP: Record<string, string> = {
  Twitter: "Optional social profile shown with the token metadata. Leave blank if you do not have one.",
  Telegram: "Optional Telegram community link published with token details.",
  Website: "Optional project website link published with token details.",
  "Quote Liquidity SOL": "SOL you deposit as the quote side of the new pool. It becomes pool liquidity, not a platform fee.",
  "Token % of Supply": "Share of your token supply added to the pool. Tokens not deposited remain in your wallet.",
  "Trading wallets": "Number of temporary wallets allocated to this session. More wallets require more SOL for funding and network fees.",
  "Total SOL to distribute": "Total SOL allocated across trading wallets. The review step should show the funding amount and charges before submission.",
  "Existing trading strategy": "Session behavior used after the launch is complete; it does not change how the token or pool is created.",
  "SOL per Snipe Wallet": "SOL assigned to each selected initial-buy wallet. The review must include the total cost and transaction fees.",
  "Dev Buy SOL": "SOL allocated to an initial purchase by your launch wallet, separate from the liquidity and network fees.",
  "Creator Purchase (SOL)": "Optional initial purchase submitted with token creation. Set to zero to create without that purchase.",
  "Initial Liquidity (SOL)": "SOL committed to the initial trading pool. Confirm the total alongside rent and network fees before launch.",
  "Admin SOL": "SOL held in the admin wallet. It funds sessions, network fees and optional automatic wallet refills.",
  "Session Time": "Elapsed time for the current trading session. This is not the session spending limit.",
  Wallets: "How many trading wallets are assigned to the current session.",
  Buys: "Number of recorded buy transactions in the current session.",
  Sells: "Number of recorded sell transactions in the current session.",
  "Auto Top-Up": "When enabled, the bot can replenish eligible trading wallets from the admin wallet, within your total refill budget.",
  "Refill below (SOL)": "A refill is considered when available SOL for buying, after reserves and accrued fees, falls below this threshold.",
  "Refill to (SOL)": "Target spendable SOL to restore in each eligible wallet. The system transfers only the amount needed.",
  "Total refill budget (SOL)": "Combined maximum automatic refill spending for every wallet in this session, including the existing distribution fee.",
  "Wallet Balances & Actions": "Review each wallet's spendable SOL, holdings, confirmed transactions and available management actions.",
}

export const PAGE_HELP: Record<string, string> = {
  "/dashboard": "Start with an available tool or return to your current sessions and wallet activity.",
  "/dashboard/pumpswap": "Add liquidity to an existing compatible SPL token on PumpSwap.",
  "/dashboard/launchlab": "Create a new token using the Raydium LaunchLab bonding curve.",
  "/dashboard/create-token": "Create a new Solana token in steps: token details, permissions, final review, then on-chain result.",
  "/dashboard/create-pool": "Select an existing token, choose pool configuration, review SOL and token liquidity, then submit the pool.",
  "/dashboard/pumpfun": "Create a token through the pump.fun launch flow. Your choices and launch costs are reviewed before submission.",
  "/dashboard/launch": "Choose the appropriate launch venue, configure the token or pool, review funding and network costs, then submit.",
  "/dashboard/volume": "Configure and supervise a trading session. Critical balances, wallet funding and live activity remain visible while it runs.",
  "/dashboard/new-session": "A guided setup for a new session: token, strategy, wallets, funding and confirmation.",
  "/dashboard/sessions": "Find previous and current sessions, see their states and open available management actions.",
  "/dashboard/wallets": "See session wallets, their roles, SOL and token balances, and wallet-level actions.",
  "/dashboard/settings": "Choose simple defaults or expand the advanced settings you want to customize.",
  "/dashboard/freeze": "Inspect freeze authority and account states before choosing reversible freeze or thaw actions.",
  "/dashboard/burn": "Review the token and burn amount carefully. A confirmed burn permanently reduces token supply.",
  "/dashboard/recover": "Review recovery status, outstanding receipts and available options for temporary platform-generated wallets.",
  "/dashboard/token2022/metadata": "Inspect and update Token-2022 metadata and its associated authority when permitted.",
  "/dashboard/token2022/fees": "Manage supported Token-2022 transfer fees and withheld balances.",
}
