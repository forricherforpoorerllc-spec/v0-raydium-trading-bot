import type { Metadata } from "next"
import Link from "next/link"
import { MarketingShell } from "@/components/marketing/Shell"
import { createMarketingMetadata } from "@/lib/marketing/metadata"

export const metadata: Metadata = createMarketingMetadata({
  path: "/privacy", title: "Privacy Notice | Wallets & Session Data",
  description: "See how Solana Launch Tools handles signed browser sessions, wallet records, public token lookups and support requests, and how to contact us about privacy.",
})
const email = "underdoglocalinc@gmail.com"

export default function PrivacyPage() {
  return <MarketingShell>
    <div className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
      <h1 className="text-4xl font-bold">Privacy Notice</h1>
      <p className="mt-3 text-sm text-muted-foreground">Last reviewed December 20, 2026 · Underdog Local INC</p>
      <div className="mt-10 space-y-9 text-sm leading-7 text-muted-foreground [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-foreground">
        <section><h2>What the service handles</h2>
          <p>The application uses a signed, HTTP-only browser cookie to recognize your session. The cookie has a 30-day maximum lifetime. If you save a recovery code, treat it as a credential: someone with it may be able to recover access to associated session records.</p>
          <p className="mt-3">When you use wallet, token, pool, launch or trading features, the service processes wallet addresses, transaction details, configuration, session records and, for features that require signing, private signing keys. Funded session keys are encrypted in server-side session storage under a configured encryption key. A key may be decrypted in server memory to perform an authorized operation. The service also stores journals needed to check custody, fees, recovery and ambiguous transaction results.</p>
          <p className="mt-3">If you email support, we receive the address and details you provide. Do not send private keys, seed phrases, recovery codes or wallet files.</p>
        </section>
        <section><h2>Free tools and usage measurement</h2>
          <p>Public token lookups send the mint address and necessary queries to Solana RPC and market-data providers. These providers may receive request information under their own policies. The lookup service uses bounded request quotas; when a verified proxy configuration is available, a client network address can be converted to a keyed hash for quota purposes. It is not included in the aggregate public-tool event counters.</p>
          <p className="mt-3">The free-tool event endpoint accepts only a small fixed set of event, scope and source labels. It excludes wallet addresses, transaction details, raw paths and referrers, and respects Do Not Track and Global Privacy Control request headers for browser telemetry. Aggregate counters in shared state expire after about 35 days; server and hosting logs may follow separate operational retention settings.</p>
        </section>
        <section><h2>Why data is used and shared</h2>
          <p>We use this information to operate requested tools, authenticate sessions, complete and reconcile authorized actions, prevent abuse, respond to support requests and maintain the service. Information may be processed by our hosting, RPC, storage and market-data providers as needed for those functions. Wallet addresses and finalized transactions are publicly visible on the Solana blockchain; deleting a site record cannot remove an on-chain record.</p>
        </section>
        <section><h2>Storage and your choices</h2>
          <p>Session and recovery records may need to remain available while funds or unresolved transactions require reconciliation. There is no automatic promise that clearing a browser cookie deletes server records or on-chain assets. Protect your saved recovery code, verify and recover any active wallets before requesting removal, and use a dedicated wallet with only the funds needed for a session.</p>
          <p className="mt-3">You can clear the site cookie in your browser, but doing so can remove your normal route back to session records. You may request access to or deletion of information we can identify and safely remove, subject to authentication and records needed for security, reconciliation or applicable obligations. See the <Link href="/terms" className="text-primary underline">Terms of Service</Link> for the operational risks.</p>
        </section>
        <section><h2>Contact and updates</h2>
          <p>For privacy questions, contact <a href={"mailto:" + email} className="text-primary underline">{email}</a>. We may revise this notice when the service changes and will update the review date on this page.</p>
        </section>
      </div>
    </div>
  </MarketingShell>
}
