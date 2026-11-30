#!/usr/bin/env bash
# Builds and deploys all programs to Devnet, then writes web/.env with the real program ids.
# Usage: bash scripts/deploy.sh   (run from the repository root)
set -euo pipefail

command -v anchor >/dev/null || { echo "anchor is not installed"; exit 1; }
command -v solana >/dev/null || { echo "solana CLI is not installed"; exit 1; }

solana config set --url devnet >/dev/null
echo "Wallet:  $(solana address)"
echo "Balance: $(solana balance)"

# Deploying 4 programs needs roughly 8-10 SOL on devnet. Airdrop is rate-limited,
# so request a couple of times if needed (or use https://faucet.solana.com).
BAL=$(solana balance | awk '{print int($1)}')
if [ "$BAL" -lt 10 ]; then
  echo "Low balance, trying airdrop (may fail because of rate limits)..."
  solana airdrop 2 || true
  solana airdrop 2 || true
fi

anchor build
anchor keys sync        # writes your real program ids into declare_id! and Anchor.toml
anchor build            # rebuild with the real ids
anchor deploy

TIP_JAR=$(solana address -k target/deploy/tip_jar-keypair.json)
STABLE_PAY=$(solana address -k target/deploy/stable_pay-keypair.json)

cat > web/.env <<EOF
VITE_PROGRAM_ID=${TIP_JAR}
VITE_STABLE_PAY_ID=${STABLE_PAY}
EOF

echo
echo "Deployed program ids:"
for p in tip_jar vuln_vault secure_vault stable_pay; do
  id=$(solana address -k "target/deploy/${p}-keypair.json")
  echo "  ${p}: ${id}"
  echo "    https://explorer.solana.com/address/${id}?cluster=devnet"
done
echo
echo "web/.env written. Next: cd web && npm install && npm run dev"
