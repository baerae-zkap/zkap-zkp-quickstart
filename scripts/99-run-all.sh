#!/usr/bin/env bash
# ==============================================================================
# ZKAP ZKP Quickstart — Run All Setup Steps
# Executes steps 00 through 05 sequentially.
# Stops on first error.
#
# NOTE: This does NOT include:
#   - Google OAuth setup (manual, see docs/05-google-oauth-setup.md)
#   - Wallet creation and key management (interactive, uses OAuth)
#   - The Hardhat node (must be running separately)
# ==============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo ""
echo "=========================================="
echo "  ZKAP ZKP Quickstart — Full Setup"
echo "=========================================="
echo ""

# Step 00: Prerequisites
echo ">>> Step 00: Checking prerequisites..."
bash "$SCRIPT_DIR/00-check-prerequisites.sh"

# Step 01: Clone repos
echo ">>> Step 01: Cloning repositories..."
bash "$SCRIPT_DIR/01-setup-repos.sh"

# Step 02: Download artifacts (fast path)
echo ">>> Step 02: Downloading circuit artifacts..."
bash "$SCRIPT_DIR/02a-download-artifacts.sh"

# Step 03: Setup contracts
echo ">>> Step 03: Setting up contracts..."
bash "$SCRIPT_DIR/03-setup-contracts.sh"

echo ""
echo "=========================================="
echo "  ✓ Setup complete!"
echo "=========================================="
echo ""
echo "  Remaining manual steps:"
echo "  1. Start local node:    npm run node:start  (in a separate terminal)"
echo "  2. Deploy contracts:    npm run deploy"
echo "  3. Google OAuth setup:  See docs/05-google-oauth-setup.md"
echo "  4. Generate hashes:     npm run step:hashes"
echo "  5. Setup Merkle tree:   npm run step:merkle"
echo "  6. Generate anchor:     npm run step:anchor"
echo "  7. Create wallet:       npm run step:wallet"
echo "  8. Send transaction:    npm run step:send-tx"
echo "  9. Update TX key:       npm run step:update-key"
echo ""
