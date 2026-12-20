import type { Metadata } from "next"
import Link from "next/link"
import { MarketingShell } from "@/components/marketing/Shell"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { marketingSite } from "@/lib/marketing/site-config"
import {
  LAUNCH_ADDITIONAL_WALLET_FEE_LAMPORTS,
  LAUNCH_BASE_FEE_LAMPORTS,
  MINT_ONLY_PLATFORM_FEE_LAMPORTS,
} from "@/src/launch/launchPricing"
import { SPOT_TRADE_FEE_BPS } from "@/src/spotTradeFeePolicy"

export const metadata: Metadata = createMarketingMetadata({
  path: "/terms", title: "Terms of Service | Fees & Wallet Sessions",
  description: "Read Solana Launch Tools terms for token launches, platform charges, wallet sessions, recovery, on-chain transactions and the risks to review before using the app.",
})

const operator = "Underdog Local INC"
const email = "underdoglocalinc@gmail.com"
const sol = (lamports: number) => (lamports / 1_000_000_000).toFixed(3) + " SOL"

export default function TermsPage() {
  return <MarketingShell>
    <div className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
      <h1 className="text-4xl font-bold">Terms of Service</h1>
      <p className="mt-3 text-sm text-muted-foreground">Last reviewed December 20, 2026 · {marketingSite.name} is operated by {operator}.</p>
      <div className="mt-10 space-y-9 text-sm leading-7 text-muted-foreground [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-foreground [&_strong]:text-foreground">
        <section><h2>Using the service</h2>
          <p>These terms apply when you use the website, its free information tools, token creation and launch tools, liquidity workflows, wallet tools, or trading sessions. Only use a feature if you understand its displayed transaction and costs. You are responsible for your wallet, your activity, and applicable requirements where you live. You must be at least 18 years old.</p>
          <p className="mt-3">Do not use the service for fraud, unlawful market manipulation, wash trading, or activity that violates another person&apos;s rights. Automated volume and trading tools can create substantial legal and financial risk. We may limit or suspend misuse of the service.</p>
        </section>
        <section><h2>Platform charges</h2>
          <p>The current development code sets these base platform charges. Check the amount shown by the live application before authorizing any transaction; network fees, account rent, protocol charges, tips, purchases, and liquidity deposits are separate.</p>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            <li>Classic SPL mint: <strong>{sol(MINT_ONLY_PLATFORM_FEE_LAMPORTS.spl)}</strong>; Token-2022 mint: <strong>{sol(MINT_ONLY_PLATFORM_FEE_LAMPORTS.token2022)}</strong>.</li>
            <li>Raydium CPMM pool-only: <strong>{sol(LAUNCH_BASE_FEE_LAMPORTS["raydium-cpmm"])}</strong>; Raydium AMM V4: <strong>{sol(LAUNCH_BASE_FEE_LAMPORTS["raydium-amm-v4"])}</strong>.</li>
            <li>PumpSwap: <strong>{sol(LAUNCH_BASE_FEE_LAMPORTS.pumpswap)}</strong>; Pump.fun: <strong>{sol(LAUNCH_BASE_FEE_LAMPORTS.pumpfun)}</strong>; Raydium LaunchLab: <strong>{sol(LAUNCH_BASE_FEE_LAMPORTS.launchlab)}</strong>.</li>
            <li>Where supported, up to three extra buyer wallets: <strong>{sol(LAUNCH_ADDITIONAL_WALLET_FEE_LAMPORTS)}</strong> each. The CPMM pool-only path does not offer extra buyer wallets.</li>
            <li>Trading wallet distribution: the application currently shows a <strong>1.5%</strong> initial funding charge. Finalized spot trades have a separate <strong>{SPOT_TRADE_FEE_BPS / 100}%</strong> fee on the SOL buy input or gross SOL sell proceeds, depending on direction. Funding or wallet rotation alone is not a finalized spot trade.</li>
          </ul>
          <p className="mt-3">A calculation or quote is not proof that a charge was paid. Transaction status and fee receipts must be reconciled if a submission is uncertain. Do not retry a mint, pool creation, or payment merely because the browser timed out. Contact support with a public signature or mint address, never a private key.</p>
        </section>
        <section><h2>Wallets, recovery, and irreversible actions</h2>
          <p>Some workflows require an admin signing key or create temporary trading wallets. The application processes those keys on its server and stores funded session keys encrypted when the required server encryption key is configured. A browser session cookie and any saved recovery code are credentials for accessing session records. Keep them private and use a dedicated, limited-funds wallet.</p>
          <p className="mt-3">Confirmed blockchain transactions cannot be reversed by this website. Token burns, authority changes, trading, and liquidity deposits may cause permanent loss. A missing browser session does not mean that on-chain funds disappeared. Use the recovery workflow and verify the original transaction before acting again.</p>
        </section>
        <section><h2>Information and third parties</h2>
          <p>Free lookup results, calculators, guides, and prices are informational and may be delayed or incomplete. They are not financial, legal, tax, or investment advice, and they do not guarantee a tradable route, a successful launch, or a profit. The service connects to Solana, supported protocols, RPC providers, and data services whose availability and rules can change.</p>
        </section>
        <section><h2>Privacy and changes</h2>
          <p>Read our <Link href="/privacy" className="text-primary underline">Privacy Notice</Link> for information about cookies, session and wallet records, public lookups, and service providers. We may update the service or these terms. A new version will show its review date. Stop using the service if you do not agree to the current terms.</p>
        </section>
        <section><h2>Contact</h2>
          <p>For questions or a transaction that needs review, contact {operator} at <a href={"mailto:" + email} className="text-primary underline">{email}</a>. Include public identifiers and the action you attempted. Never email seed phrases, private keys, or recovery credentials.</p>
        </section>
      </div>
    </div>
  </MarketingShell>
}
