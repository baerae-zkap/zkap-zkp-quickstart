#!/usr/bin/env bash
# ==============================================================================
# ZKAP ZKP Quickstart — Setup Contracts
# Installs dependencies and compiles Solidity contracts via Hardhat.
# ==============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
CONTRACTS_DIR="$PROJECT_ROOT/repos/zkap-contracts"

echo ""
echo "=========================================="
echo "  Step 03: Setup Contracts"
echo "=========================================="
echo ""

if [ ! -d "$CONTRACTS_DIR" ]; then
  echo "  ✗ repos/zkap-contracts not found. Run: npm run setup:repos"
  exit 1
fi

cd "$CONTRACTS_DIR"

# Install dependencies
echo "  → Installing npm dependencies..."
npm install
echo "  ✓ Dependencies installed"
echo ""

# Compile contracts
echo "  → Compiling Solidity contracts..."
npx hardhat compile
echo "  ✓ Contracts compiled"

echo ""
echo "=========================================="
echo "  ✓ Contracts ready"
echo "=========================================="
echo ""
echo "Next step:"
echo "  1. Start local node:  npm run node:start"
echo "  2. Deploy contracts:  npm run deploy"
echo ""
