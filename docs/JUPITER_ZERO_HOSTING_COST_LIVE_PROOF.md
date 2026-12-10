# Low-cost Jupiter live trade acceptance — single wallet

**Purpose:** Prove an owner-approved **actual** Jupiter Metis buy and sell
using the standalone Spot interface. This is NOT a volume-generation,
multiwallet strategy, market-making loop, or production release.

## No Render upgrades for proof

Run the current **development branch** locally on a computer with a Solana
browser wallet (Phantom/Solflare) containing a tiny amount of SOL.
The local persistent journal lives at
`$HOME/.jupiter-spot-pilot-journal`; it needs only ordinary disk space.
This is not a new paid Render disk or hosting plan.

Jupiter Developer Platform has a free API key tier (typically 1 request
per second for general endpoints; execute has a separate bucket). Use an
existing working HTTPS Solana mainnet RPC URL or a free endpoint with enough
rate capacity for an individual trade. A paid RPC plan is NOT a requirement
for the initial proof, though an overloaded free endpoint can make the test
inconclusive. API keys must stay server-side.

## Start locally, with signing/broadcast disabled

From the repository root on the development branch:

```bash
bash scripts/jupiter-pilot-local-setup.sh
```

This creates a **private, Git-ignored** `.env.local`, generates a stable
HMAC secret, and sets the journal path outside the project. It never reads a
wallet key, installs software, signs anything, trades or creates a hosting
subscription. It refuses to overwrite a pre-existing `.env.local`.

In `.env.local`, fill the blank `JUPITER_API_KEY` and `RPC_URL` using
your own local editor. A mainnet RPC URL must begin with `https://`.
Do not paste API keys or wallet seed phrases into chat, GitHub issues,
test logs or the browser console.

Install locked dependencies and start the frontend:

```bash
(cd src && npm ci --ignore-scripts) && npm ci --ignore-scripts
npm run dev
```

Open `http://localhost:3000/dashboard/spot` in the browser where you
have your own wallet extension. Check the current quote. Execution remains
OFF until you explicitly change
`JUPITER_SPOT_EXECUTION_ENABLED=false` to `true` in `.env.local`,
restart the local app, and approve the transaction in your wallet.

## Pilot size and spending protection

By default, **even with execution enabled**, this code restricts:

- Buy input: **at most 0.005 SOL per transaction**.
- Sell: token-to-SOL quote **at most 0.01 SOL expected output**.
- Jupiter priority fee: at most **50,000 lamports (0.00005 SOL)**; the same
  cap is independently checked from the constructed instruction bytes.
- Slippage: 50 bps (0.5%) for the assembled order. The refreshed executable
  order cannot deteriorate more than 50 bps (0.5%) from the price displayed
  before the user clicks Buy/Sell. Together these limits stay within an
  approximately 1% all-in on-chain price tolerance, assuming Jupiter enforces
  the submitted on-chain threshold. The independently finalized receipt
  checks the 1% user-visible floor again.
- Sell net proceeds: the quote is a gross SOL amount; the actual wallet net
  proceeds are allowed up to 55,000 lamports less (one 5,000-lamport signature
  fee plus the 50,000-lamport capped priority fee). Small uneconomical sell
  orders that cannot meet this minimum are rejected before signing.
- User wallet authorization: mandatory for **each** buy or sell. The server
  cannot sign independently and never asks for a seed phrase.
- Actual token-account rent, trading fees or network costs can still apply.
  The UI must show the final receipt as verified on-chain before reporting
  a completed swap.

In the pilot, do not set `JUPITER_SPOT_LIVE_PILOT_MODE=false`; that would
permit larger amounts and is outside the current acceptance scope.
If the bot encounters a high fee, stale quote, no liquidity, signature
refusal, insufficient SOL, RPC outage, or an uncertain execution outcome,
it must refuse or show the original pending transaction. **Never manually
submit a replacement transaction solely because the first one timed out.**

## Actual proof criteria

For a small owner-approved SOL -> token buy and a token -> SOL sell:

1. Live Jupiter `/order` returns a valid Metis transaction matching the
   requested token mint, wallet, amount, and displayed quote.
2. The wallet signs the exact transaction and RPC signed simulation passes.
3. The server sends the signed transaction to Jupiter `/execute` at most
   once and records the original signature before sending.
4. Solana reports the signature **finalized**, and `getTransaction` contains
   the exact original signed v0 message.
5. The wallet's token and SOL balance changes meet the min-output,
   input-cap and fee policy; the interface displays actual chain-reconciled
   deltas and the independent transaction signature.
6. Browser reload after an uncertain result does **not** resubmit; it
   resumes the original signature's read-only reconciliation.

**Evidence required for a real proof:** both finalized public transaction
signatures, slots, token mint, independently reconciled wallet balance
changes and network fees. No transaction hash means no live proof.

Before the two wallet-approved transactions are done, all green
mainnet-simulation results and mocked browser tests remain **engineering
proof, not funded-live-trading proof**.

## Costs

- Additional hosting cost for this **local** pilot: **$0**.
- Jupiter Developer API free tier: **$0** within its free-tier limits.
- Actual transaction amounts are separate and remain in user custody
  until the user approves each wallet signature. Each Solana transaction
  normally has a base fee of 5,000 lamports; the priority-fee maximum
  is 50,000 lamports, plus possible refundable token-account rent.
- No paid Render plan, attached disk or paid GitHub Actions plan is
  necessary to run the **local live proof**.

Official references:
- https://developers.jup.ag/docs/swap/order-and-execute
- https://developers.jup.ag/pricing
- https://solana.com/developers/docs/core/fees/fee-structure

**No deployment, hosting upgrade, fund movement or production merge is
performed by adding this guide or the pilot setup script.**
