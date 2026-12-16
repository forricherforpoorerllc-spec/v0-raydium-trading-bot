#!/usr/bin/env bash
# Local, low-cost, owner-authorized Jupiter mainnet proof setup.
# NO wallets or keys are generated, imported, read or moved by this script.
# NO trades are signed, executed or submitted. NO hosting upgrade required.
set -euo pipefail
umask 077
if [[ ! -f "package.json" || ! -d "src" ]]; then
  echo "Run this script from the repository root." >&2; exit 1
fi
if [[ -f .env.local ]]; then
  echo ".env.local already exists. No configuration was overwritten." >&2
  exit 1
fi
mkdir -p "$HOME/.jupiter-spot-pilot-journal"
chmod 700 "$HOME/.jupiter-spot-pilot-journal"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22 is required." >&2; exit 1
fi
secret="$(node -e "process.stdout.write(require('crypto').randomBytes(40).toString('hex'))")"
cat > .env.local <<ENV
# LOCAL MAINNET WALLET-APPROVED PILOT. No paid disk or service is needed.
# Fill in a FREE Jupiter Developer API key and a working Solana HTTPS RPC URL.
JUPITER_API_KEY=
RPC_URL=
JUPITER_SPOT_PERMIT_SECRET=$secret
JUPITER_SPOT_PERSISTENT_JOURNAL_DIR=$HOME/.jupiter-spot-pilot-journal
JUPITER_SPOT_LIVE_PILOT_MODE=true
# IMPORTANT: leave false until the API key and HTTPS RPC are configured.
# Set true manually for the short live acceptance and approve in your wallet.
JUPITER_SPOT_EXECUTION_ENABLED=false
ENV
chmod 600 .env.local
echo "Local pilot config created in .env.local (mode OFF)."
echo "Journal stored in your home directory; no Render disk required."
echo "Next: add your free Jupiter API key and HTTPS RPC URL to .env.local."
echo "Install dependencies: (cd src && npm ci --ignore-scripts) && npm ci --ignore-scripts"
echo "Start the frontend: npm run dev"
echo "Open http://localhost:3000/dashboard/spot and connect your own wallet."
echo "No private key should ever be pasted in this repository, console or chat."
