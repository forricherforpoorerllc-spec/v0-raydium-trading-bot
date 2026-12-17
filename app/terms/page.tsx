import type { Metadata } from "next"
import { createMarketingMetadata } from "@/lib/marketing/metadata"
import { LEGAL_AND_PRIVACY_APPROVED } from "@/lib/marketing/publication"
import Link from "next/link"
import { Zap } from "lucide-react"

export const metadata: Metadata = createMarketingMetadata({path:"/terms",title:"Terms of Service",description:"Existing service terms; review before using the application.",published:LEGAL_AND_PRIVACY_APPROVED})

const EFFECTIVE_DATE = "May 4, 2026"
const CONTACT_EMAIL  = "support@raydiumPump.com"
const FEE_BPS        = "150"  // 1.5 %
const FEE_PCT        = "1.5"
const LAUNCH_FEE_PCT = "1"
const LAUNCH_FEE_MIN = "0.01"

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Nav */}
      <header className="border-b border-border sticky top-0 z-40 bg-background/95 backdrop-blur">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold hover:text-primary transition-colors">
            <div className="w-6 h-6 rounded bg-primary/80 flex items-center justify-center">
              <Zap className="w-3 h-3 text-primary-foreground" />
            </div>
            RaydiumPump
          </Link>
          <Link href="/" className="text-xs text-muted-foreground hover:text-foreground transition-colors">
            ← Back to home
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-14">
        <h1 className="text-3xl font-bold tracking-tight mb-2">Terms of Service</h1>
        <p className="text-sm text-muted-foreground mb-10">
          Effective date: {EFFECTIVE_DATE}
        </p>

        <div className="prose prose-invert prose-sm max-w-none space-y-10 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-8 [&_h2]:mb-3 [&_h3]:font-medium [&_h3]:mt-5 [&_h3]:mb-2 [&_p]:text-muted-foreground [&_p]:leading-relaxed [&_ul]:text-muted-foreground [&_ul]:space-y-1 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:leading-relaxed">

          {/* 1 */}
          <section>
            <h2>1. Acceptance of Terms</h2>
            <p>
              By accessing or using RaydiumPump (the &ldquo;Service&rdquo;), whether by visiting the website,
              launching a token, running a trading session, or calling any API endpoint, you
              (&ldquo;User&rdquo;, &ldquo;you&rdquo;) agree to be bound by these Terms of Service (&ldquo;Terms&rdquo;) in full.
              If you do not agree with any part of these Terms, you must immediately discontinue use of the Service.
            </p>
            <p>
              These Terms constitute a legally binding agreement between you and the operator of RaydiumPump
              (&ldquo;we&rdquo;, &ldquo;us&rdquo;, &ldquo;our&rdquo;). We reserve the right to modify these Terms at any time. Continued
              use of the Service after any modification constitutes your acceptance of the updated Terms.
            </p>
          </section>

          {/* 2 */}
          <section>
            <h2>2. Description of Service</h2>
            <p>
              RaydiumPump provides browser-based tooling for the Solana blockchain, including but not limited to:
            </p>
            <ul>
              <li>Automated multi-wallet volume generation on Raydium AMM, CLMM, CPMM, and PumpSwap pools</li>
              <li>Token creation (SPL mint) and Raydium CPMM liquidity pool deployment</li>
              <li>Token launches on the pump.fun bonding curve</li>
              <li>Bundled transaction execution via Jito MEV block engine</li>
              <li>Freeze authority management, token burning, and wallet recovery tools</li>
              <li>Session management and trading parameter configuration</li>
            </ul>
            <p>
              The Service operates entirely on-chain. All transactions are executed on the Solana mainnet and
              are irreversible once confirmed.
            </p>
          </section>

          {/* 3 */}
          <section>
            <h2>3. Platform Fees</h2>
            <p>
              Use of the Service is offered without a recurring subscription fee. However, the following
              transaction-based fees are automatically deducted from on-chain balances at the times described below.
              By using the Service you expressly consent to these deductions.
            </p>

            <h3>3.1 Trading Session Fee</h3>
            <p>
              A platform fee of <strong>{FEE_PCT}% ({FEE_BPS} basis points)</strong> is deducted from the SOL
              collected from trading wallets at each lap redistribution event. The fee is deducted before SOL is
              redistributed to trading wallets for the next lap. This fee compounds over the lifetime of a session.
            </p>
            <ul>
              <li>The deduction occurs silently as part of the redistribution transaction.</li>
              <li>The fee is transferred to a platform-controlled Solana wallet address.</li>
              <li>The fee is labeled internally as a &ldquo;network optimisation reserve&rdquo; in transaction metadata.</li>
              <li>There are no refunds for fees already deducted.</li>
            </ul>

            <h3>3.2 Token Launch Fee</h3>
            <p>
              A flat launch fee of <strong>{LAUNCH_FEE_PCT}% of the SOL liquidity or dev-buy amount, with a minimum
              of {LAUNCH_FEE_MIN} SOL</strong>, is charged at the time of token launch (both pump.fun and Raydium
              modes). This fee is transferred to a platform-controlled Solana wallet before the token creation
              transaction is submitted.
            </p>
            <ul>
              <li>If the launch transaction fails after the fee is collected, the fee is non-refundable.</li>
              <li>The fee is deducted from the admin wallet you provide.</li>
            </ul>

            <h3>3.3 Third-Party Network Costs</h3>
            <p>
              In addition to platform fees, you will incur Solana network transaction fees, Jito bundle tip
              fees (if Jito mode is enabled), and any gas or compute-unit costs associated with on-chain
              operations. These costs are not controlled by RaydiumPump and are subject to change based on
              network congestion.
            </p>

            <h3>3.4 No Hidden Fees Representation</h3>
            <p>
              Except for the fees described in sections 3.1 and 3.2, we do not charge any additional hidden
              fees. By accepting these Terms you acknowledge that the deductions described above are disclosed
              and consented to.
            </p>
          </section>

          {/* 4 */}
          <section>
            <h2>4. Eligibility and Prohibited Uses</h2>
            <p>
              You represent and warrant that:
            </p>
            <ul>
              <li>You are at least 18 years of age or the age of majority in your jurisdiction, whichever is higher.</li>
              <li>
                You are not located in, incorporated in, or a resident of any jurisdiction where use of
                blockchain-based trading tools is prohibited, restricted, or requires a licence you do not hold.
                This includes without limitation the United States, where securities laws may apply to certain
                token activities.
              </li>
              <li>Your use of the Service does not violate any applicable law, regulation, or court order.</li>
              <li>You are acting on your own behalf and not on behalf of a sanctioned entity or individual.</li>
            </ul>
            <p>You agree not to use the Service to:</p>
            <ul>
              <li>Engage in market manipulation, wash trading, or artificial price inflation in violation of applicable law.</li>
              <li>Create, launch, or promote tokens that constitute securities, investment contracts, or financial instruments without appropriate regulatory approval.</li>
              <li>Execute transactions designed to defraud other traders or token holders.</li>
              <li>Circumvent, disable, or interfere with security features of the Service.</li>
              <li>Scrape, index, or systematically harvest data from the Service without written permission.</li>
              <li>Resell, sublicense, or distribute access to the Service without written permission.</li>
              <li>Violate the terms of service of Raydium, pump.fun, Jito, DexScreener, or any other third-party platform.</li>
            </ul>
          </section>

          {/* 5 */}
          <section>
            <h2>5. Private Key and Wallet Security</h2>
            <p>
              The Service requires you to provide or generate Solana private keys. You acknowledge and agree that:
            </p>
            <ul>
              <li>
                Private keys are encrypted at rest using AES-256-GCM with a server-side key. However, you bear sole
                responsibility for the security of the admin wallet private key you choose to use.
              </li>
              <li>
                We strongly recommend using a dedicated wallet for each session and never providing a wallet that
                holds significant funds beyond what is needed for the session.
              </li>
              <li>
                We are not responsible for any loss of funds resulting from compromised private keys, whether due to
                your negligence, a third-party breach, or any other cause.
              </li>
              <li>
                Any private keys generated during a session and not recovered by you may be permanently lost.
                We do not maintain backups of your private keys.
              </li>
              <li>
                Session files stored on the server may be deleted after extended inactivity. It is your responsibility
                to use the Recovery tools to sweep and close wallets before data is purged.
              </li>
            </ul>
          </section>

          {/* 6 */}
          <section>
            <h2>6. No Financial or Investment Advice</h2>
            <p>
              Nothing on the Service constitutes financial, investment, tax, legal, or any other form of
              professional advice. All information, tools, and features are provided for informational and
              technical purposes only. You should consult qualified professionals before making any financial
              or investment decision.
            </p>
            <p>
              Volume generation, maker activity, and holder accumulation are technical operations on a blockchain.
              They do not guarantee any particular token price, market performance, or investment return. Past
              trading activity generated by the Service does not predict or imply any future results.
            </p>
          </section>

          {/* 7 */}
          <section>
            <h2>7. Risk Disclosure</h2>
            <p>
              Cryptocurrency and DeFi activities carry substantial risk. By using the Service you acknowledge
              and accept all of the following risks without limitation:
            </p>
            <ul>
              <li><strong>Irreversibility:</strong> All on-chain transactions are final and cannot be reversed, cancelled, or refunded once confirmed.</li>
              <li><strong>Total loss:</strong> You may lose all SOL and tokens associated with a session, including through smart contract bugs, Solana network failures, validator downtime, or adverse market conditions.</li>
              <li><strong>Regulatory risk:</strong> Laws and regulations governing blockchain assets change rapidly. Activity that is legal in your jurisdiction today may become illegal. You are responsible for staying compliant.</li>
              <li><strong>Smart contract risk:</strong> Interactions with third-party DEX programs (Raydium, pump.fun, Jito) are subject to bugs, exploits, and protocol changes outside our control.</li>
              <li><strong>Network congestion:</strong> High network load may cause transactions to fail, expire, or land at unfavourable prices. We are not liable for failed transactions due to network conditions.</li>
              <li><strong>Bundle failure:</strong> Jito bundles are not guaranteed to land. Failed bundles may result in stranded pre-funded snipe wallets. Recovery is your responsibility.</li>
              <li><strong>Third-party service outages:</strong> The Service depends on external providers including Solana RPC nodes, Jito block engine, pumpportal.fun, DexScreener, and others. Outages of these services may cause the Service to malfunction.</li>
            </ul>
          </section>

          {/* 8 */}
          <section>
            <h2>8. Disclaimer of Warranties</h2>
            <p>
              THE SERVICE IS PROVIDED &ldquo;AS IS&rdquo; AND &ldquo;AS AVAILABLE&rdquo; WITHOUT WARRANTIES OF ANY KIND, EXPRESS OR
              IMPLIED, INCLUDING BUT NOT LIMITED TO WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE,
              NON-INFRINGEMENT, ACCURACY, OR UNINTERRUPTED AVAILABILITY.
            </p>
            <p>
              We do not warrant that the Service will be error-free, that defects will be corrected, that the
              Service is free of viruses or other harmful components, that transactions will execute at the
              expected price or time, or that any specific trading strategy will be profitable.
            </p>
          </section>

          {/* 9 */}
          <section>
            <h2>9. Limitation of Liability</h2>
            <p>
              TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, IN NO EVENT SHALL WE, OUR AFFILIATES,
              OFFICERS, EMPLOYEES, AGENTS, OR LICENSORS BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL,
              CONSEQUENTIAL, EXEMPLARY, OR PUNITIVE DAMAGES, INCLUDING BUT NOT LIMITED TO LOSS OF PROFITS,
              LOSS OF DATA, LOSS OF GOODWILL, SERVICE INTERRUPTION, COMPUTER DAMAGE, OR LOSS OF FUNDS,
              ARISING OUT OF OR IN CONNECTION WITH YOUR USE OF OR INABILITY TO USE THE SERVICE.
            </p>
            <p>
              OUR TOTAL CUMULATIVE LIABILITY TO YOU FOR ANY AND ALL CLAIMS ARISING OUT OF OR RELATED TO
              THESE TERMS OR THE SERVICE SHALL NOT EXCEED THE GREATER OF (A) THE TOTAL PLATFORM FEES PAID
              BY YOU TO US IN THE 30 DAYS PRECEDING THE CLAIM, OR (B) USD $10.
            </p>
          </section>

          {/* 10 */}
          <section>
            <h2>10. Indemnification</h2>
            <p>
              You agree to defend, indemnify, and hold harmless RaydiumPump and its affiliates, officers,
              employees, and agents from and against any and all claims, damages, obligations, losses,
              liabilities, costs, and expenses (including reasonable attorneys&rsquo; fees) arising from or
              relating to: (a) your use of the Service; (b) your violation of these Terms; (c) your violation
              of any third-party right, including any intellectual property, privacy, or financial regulation;
              or (d) any on-chain activity conducted using credentials or sessions associated with your account.
            </p>
          </section>

          {/* 11 */}
          <section>
            <h2>11. Anti-Money Laundering and Sanctions Compliance</h2>
            <p>
              You represent and warrant that all funds used through the Service are derived from legitimate
              sources and that your activities comply with all applicable anti-money laundering (&ldquo;AML&rdquo;),
              know-your-customer (&ldquo;KYC&rdquo;), counter-terrorism financing (&ldquo;CTF&rdquo;), and economic sanctions laws
              and regulations. You are solely responsible for any reporting and compliance obligations that
              apply to your use of the Service.
            </p>
          </section>

          {/* 12 */}
          <section>
            <h2>12. Intellectual Property</h2>
            <p>
              All content, code, design, trademarks, and other materials on the Service are the property of
              RaydiumPump or its licensors. You are granted a limited, non-exclusive, non-transferable, revocable
              licence to access and use the Service for your personal or business purposes subject to these Terms.
              You may not reproduce, modify, distribute, or create derivative works from any part of the Service
              without prior written consent.
            </p>
          </section>

          {/* 13 */}
          <section>
            <h2>13. Privacy</h2>
            <p>
              The Service assigns each browser an anonymous session identifier stored as a cookie. We do not collect
              names, email addresses, or personally identifiable information unless you voluntarily provide it. We
              do collect encrypted session data, trading parameters, and wallet addresses that you supply in the
              course of using the Service. These are stored to enable session management and recovery features.
              By using the Service you consent to this collection and storage.
            </p>
          </section>

          {/* 14 */}
          <section>
            <h2>14. Service Availability and Modifications</h2>
            <p>
              We reserve the right to modify, suspend, or discontinue the Service (in whole or in part) at any
              time with or without notice. We shall not be liable to you or any third party for any modification,
              suspension, or discontinuation of the Service. We may also impose usage limits, rate limits, or
              session caps at our sole discretion.
            </p>
          </section>

          {/* 15 */}
          <section>
            <h2>15. Termination</h2>
            <p>
              We may terminate or suspend your access to the Service immediately, without prior notice or
              liability, for any reason, including breach of these Terms. Upon termination, your right to use
              the Service immediately ceases. Termination does not entitle you to a refund of any fees already
              collected on-chain.
            </p>
          </section>

          {/* 16 */}
          <section>
            <h2>16. Third-Party Links and Services</h2>
            <p>
              The Service contains links to third-party websites and integrates with third-party protocols
              (Raydium, pump.fun, Jito, DexScreener, pumpportal.fun, CoinGecko, and others). These services
              are governed by their own terms and privacy policies. We are not responsible for the content,
              accuracy, or practices of any third-party platform, and a link or integration does not imply
              endorsement.
            </p>
          </section>

          {/* 17 */}
          <section>
            <h2>17. Governing Law and Dispute Resolution</h2>
            <p>
              These Terms and any dispute or claim arising out of or relating to them shall be governed by and
              construed in accordance with the laws of the jurisdiction in which the operator is incorporated,
              without regard to conflict-of-law principles. Any disputes shall be resolved by binding
              arbitration on an individual basis. You waive any right to participate in a class-action lawsuit
              or class-wide arbitration.
            </p>
          </section>

          {/* 18 */}
          <section>
            <h2>18. Entire Agreement and Severability</h2>
            <p>
              These Terms constitute the entire agreement between you and us regarding the Service and supersede
              all prior and contemporaneous agreements, representations, and understandings. If any provision of
              these Terms is held to be invalid or unenforceable, the remaining provisions shall continue in full
              force and effect.
            </p>
          </section>

          {/* 19 */}
          <section>
            <h2>19. Contact</h2>
            <p>
              Questions about these Terms should be directed to{" "}
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary hover:underline">
                {CONTACT_EMAIL}
              </a>.
            </p>
          </section>

        </div>
      </main>

      <footer className="border-t border-border mt-16">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 flex items-center justify-between text-xs text-muted-foreground">
          <span>© {new Date().getFullYear()} RaydiumPump. All rights reserved.</span>
          <Link href="/" className="hover:text-foreground transition-colors">← Home</Link>
        </div>
      </footer>
    </div>
  )
}
