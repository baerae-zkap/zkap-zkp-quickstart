#!/usr/bin/env bash
# ==============================================================================
# ZKAP ZKP Quickstart — Start Local Hardhat Node
# Starts a Hardhat node on localhost:8545 with chainId 8216.
# 20 pre-funded accounts with 10000 ETH each.
# ==============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
CONTRACTS_DIR="$PROJECT_ROOT/repos/zkap-contracts"

echo ""
echo "=========================================="
echo "  Step 04: Start Local Hardhat Node"
echo "=========================================="
echo ""

if [ ! -d "$CONTRACTS_DIR/node_modules" ]; then
  echo "  ✗ Dependencies not installed. Run: npm run setup:contracts"
  exit 1
fi

# Check if port 8545 is already in use
if lsof -i :8545 &> /dev/null; then
  echo "  ○ Port 8545 is already in use. A node may already be running."
  echo "  To stop it: kill \$(lsof -t -i:8545)"
  echo ""
  exit 0
fi

echo "  → Starting Hardhat node..."
echo "  → http://localhost:8545 (chainId: 8216)"
echo "  → 20 accounts pre-funded with 10000 ETH each"
echo ""
echo "  Press Ctrl+C to stop the node."
echo ""

cd "$CONTRACTS_DIR"
npx hardhat node
