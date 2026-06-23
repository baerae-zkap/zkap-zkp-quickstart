#!/usr/bin/env bash
# ==============================================================================
# ZKAP ZKP Quickstart — Deploy Contracts
# Deploys all ZKAP contracts to the local Hardhat node via Hardhat run.
# Uses Hardhat's ethers.getContractFactory() for automatic library linking.
# ==============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
CONTRACTS_DIR="$PROJECT_ROOT/repos/zkap-contracts"
DEPLOY_SCRIPT="$CONTRACTS_DIR/scripts/deploy-quickstart.ts"

echo ""
echo "=========================================="
echo "  Step 05: Deploy Contracts"
echo "=========================================="
echo ""

# Check prerequisites
if [ ! -d "$CONTRACTS_DIR/artifacts" ]; then
  echo "  ✗ Contracts not compiled. Run: npm run setup:contracts"
  exit 1
fi

# Check if node is running
if ! curl -s http://localhost:8545 > /dev/null 2>&1; then
  echo "  ✗ Local node not running on localhost:8545."
  echo "  Start it first: npm run node:start (in another terminal)"
  exit 1
fi

# Always copy latest deploy script (ensures updates are picked up)
echo "  → Syncing deploy script to repos/zkap-contracts/scripts/..."
mkdir -p "$CONTRACTS_DIR/scripts"
cp "$PROJECT_ROOT/src/deploy/deploy-all.ts" "$DEPLOY_SCRIPT"

echo "  → Deploying contracts to localhost:8545..."
echo ""

cd "$CONTRACTS_DIR"
npx hardhat run scripts/deploy-quickstart.ts --network localhost

echo ""
echo "=========================================="
echo "  ✓ Contracts deployed"
echo "=========================================="
echo ""
echo "  Contract addresses written to .env"
echo ""
echo "Next step: Set up Google OAuth (docs/05-google-oauth-setup.md)"
echo "           Then: npm run step:hashes"
echo ""
