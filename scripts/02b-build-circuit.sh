#!/usr/bin/env bash
# ==============================================================================
# ZKAP ZKP Quickstart — Build Circuit from Source (Slow Path)
#
# Builds the ZK circuit using Rust/arkworks from the snp-labs/zkap-circuit repo.
# Uses the zkap-cli binary: generate_setup --output <dir> --config <json>.
# The source checkout stays in repos/zkap-circuit; generated artifacts are
# staged in repos/zkap-circuit-output.
#
# Generates: manifest.json, pk.bin, vk.bin, pvk.bin, config.json,
# circuit.ar1cs, Groth16Verifier.sol, witness_gen.wasm, witness_gen.json
#
# witness-gen independent distribution: witness_gen.wasm is no longer a signed
# manifest artifact. generate_setup copies it into the bundle as a plain file,
# and generate_witness_gen_sidecar emits witness_gen.json (sha256 +
# compatible_ar1cs_blake3) so prove() can verify it against the CRS out-of-band.
# This quickstart co-locates the wasm + sidecar inside the bundle dir; prove()
# still receives them as separate witnessGenPath / witnessGenSidecarPath args.
#
# Requirements:
#   - Rust toolchain (rustc, cargo)
#   - 16GB+ RAM
#   - ~30-60 minutes build time
#
# Config: repos/zkap-circuit/configs/release/1-of-1.json (n=1, k=1, tree_height=15 — contract depth = tree_height + 1)
# ==============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
CIRCUIT_DIR="$PROJECT_ROOT/repos/zkap-circuit"
CIRCUIT_OUTPUT="$PROJECT_ROOT/repos/zkap-circuit-output"
CONTRACTS_UTILS="$PROJECT_ROOT/repos/zkap-contracts/contracts/Utils"
# Config selection: positional arg wins, then $CONFIG env, else default 1-of-1.
# Pass any config to build a custom shape, e.g.:
#   npm run build:circuit -- repos/zkap-circuit/configs/release/3-of-3.json
CONFIG_FILE="${1:-${CONFIG:-$CIRCUIT_DIR/configs/release/1-of-1.json}}"
# Normalize to an absolute path so it survives the later `cd "$CIRCUIT_DIR"`.
case "$CONFIG_FILE" in
  /*) : ;;
  *) CONFIG_FILE="$PWD/$CONFIG_FILE" ;;
esac
# Pinned circuit version — single source of truth shared with 01-setup-repos.sh.
# setup:repos checks this ref out; the build re-verifies HEAD still matches it
# (below) so the generated artifacts pair with the pinned proof runtime — a
# mismatch causes a silent VerificationFailed() on-chain. To re-pin, set
# ZKAP_CIRCUIT_REF in both scripts. WITNESS_GEN_VERSION is derived once the ref
# resolves to a commit (after the prerequisite checks).
ZKAP_CIRCUIT_REF="${ZKAP_CIRCUIT_REF:-v0.1.1-rc.3}"
REQUIRED_FILES=(
  manifest.json
  pk.bin
  vk.bin
  pvk.bin
  config.json
  circuit.ar1cs
  Groth16Verifier.sol
  witness_gen.wasm
  witness_gen.json
)

echo ""
echo "=========================================="
echo "  Step 02b: Build Circuit from Source"
echo "=========================================="
echo ""

# Check prerequisites
if ! command -v cargo &> /dev/null; then
  echo "  ✗ Rust/Cargo is required for source build."
  echo "  Install: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
  echo ""
  echo "  Or use the fast path instead: npm run download:artifacts"
  exit 1
fi

if [ ! -d "$CIRCUIT_DIR/.git" ]; then
  echo "  ✗ repos/zkap-circuit not found (or not a git checkout). Run: npm run setup:repos"
  exit 1
fi

if [ ! -f "$CONFIG_FILE" ]; then
  echo "  ✗ Circuit config not found: $CONFIG_FILE"
  echo "    Pass a valid config, e.g.: npm run build:circuit -- repos/zkap-circuit/configs/release/3-of-3.json"
  echo "    (default is repos/zkap-circuit/configs/release/1-of-1.json)"
  exit 1
fi

# Verify HEAD still matches the pinned ref (single source of truth with
# setup:repos), so generated artifacts pair with the pinned proof runtime.
expected_commit="$(git -C "$CIRCUIT_DIR" rev-parse --verify -q "${ZKAP_CIRCUIT_REF}^{commit}" 2>/dev/null || true)"
current_commit="$(git -C "$CIRCUIT_DIR" rev-parse HEAD 2>/dev/null || echo unknown)"
if [ -z "$expected_commit" ] || [ "$current_commit" != "$expected_commit" ]; then
  echo "  ✗ repos/zkap-circuit is not at the pinned ref ($ZKAP_CIRCUIT_REF)."
  echo "    expected: ${expected_commit:-<ref '$ZKAP_CIRCUIT_REF' not found locally>}"
  echo "    actual:   $current_commit"
  echo "    Re-pin with: npm run setup:repos"
  exit 1
fi
WITNESS_GEN_VERSION="${WITNESS_GEN_VERSION:-local-${expected_commit:0:10}}"

# Show config
echo "  Config: $CONFIG_FILE"
echo "  ────────────────────────────────────────"
cat "$CONFIG_FILE" | grep -E '"(n|k|tree_height)"' | sed 's/^/  /'
echo "  ────────────────────────────────────────"
echo ""
echo "  ⚠  This will take ~30-60 minutes and requires 16GB+ RAM."
echo "  Output: $CIRCUIT_OUTPUT"
echo "  Building..."
echo ""

cd "$CIRCUIT_DIR"
rm -rf "$CIRCUIT_OUTPUT"
mkdir -p "$CIRCUIT_OUTPUT"

if [ ! -f "stage-wasm/witness_gen.wasm" ]; then
  echo "  → Building witness_gen.wasm..."
  bash scripts/ci/build-wasm-artifact.sh stage-wasm/witness_gen.wasm
fi

# Generate manifest-backed CRS bundle using zkap-cli.
cargo run -p zkap-cli --release \
  --bin generate_setup \
  -- --output "$CIRCUIT_OUTPUT" --config "$CONFIG_FILE" --circuit-id zkap-quickstart --witness-gen-wasm stage-wasm/witness_gen.wasm

echo ""

# Emit the independent witness_gen.json sidecar (sha256 + compatible_ar1cs_blake3).
# generate_setup copied witness_gen.wasm into the bundle as a plain file; the
# sidecar records its integrity + which CRS shapes it pairs with so prove() can
# verify it out-of-band of the signed manifest. --bundle reads this build's
# manifest.json ar1cs_blake3 (single shape; pass --bundle once per shape when
# publishing a wasm shared across shapes).
echo "  → Generating witness_gen.json sidecar..."
cargo run -p zkap-cli --release \
  --bin generate_witness_gen_sidecar \
  -- --witness-gen-wasm "$CIRCUIT_OUTPUT/witness_gen.wasm" \
     --version "$WITNESS_GEN_VERSION" \
     --bundle "$CIRCUIT_OUTPUT" \
     --circuit-id zkap-quickstart \
     --output "$CIRCUIT_OUTPUT/witness_gen.json"

echo ""

# Verify outputs exist
for file in "${REQUIRED_FILES[@]}"; do
  if [ ! -s "$CIRCUIT_OUTPUT/$file" ]; then
    echo "  ✗ Generated artifact missing: $file"
    exit 1
  fi
done

# Copy Groth16Verifier.sol to contracts directory (replaces existing)
cp "$CIRCUIT_OUTPUT/Groth16Verifier.sol" "$CONTRACTS_UTILS/Groth16Verifier.sol"
echo "  ✓ Groth16Verifier.sol copied to contracts"

echo ""
echo "=========================================="
echo "  ✓ Circuit built successfully"
echo "=========================================="
echo ""
echo "  Output files:"
echo "    manifestDir:         $CIRCUIT_OUTPUT"
echo "    manifest.json:       $CIRCUIT_OUTPUT/manifest.json"
echo "    pk.bin:              $CIRCUIT_OUTPUT/pk.bin ($(du -h "$CIRCUIT_OUTPUT/pk.bin" 2>/dev/null | cut -f1 || echo '?'))"
echo "    vk.bin:              $CIRCUIT_OUTPUT/vk.bin"
echo "    pvk.bin:             $CIRCUIT_OUTPUT/pvk.bin"
echo "    config.json:         $CIRCUIT_OUTPUT/config.json"
echo "    circuit.ar1cs:       $CIRCUIT_OUTPUT/circuit.ar1cs"
echo "    witness_gen.wasm:    $CIRCUIT_OUTPUT/witness_gen.wasm"
echo "    witness_gen.json:    $CIRCUIT_OUTPUT/witness_gen.json (sidecar)"
echo "    Groth16Verifier.sol: $CONTRACTS_UTILS/Groth16Verifier.sol"
echo ""
echo "  ⚠  After building, you MUST recompile contracts:"
echo "    npm run setup:contracts"
echo ""
echo "Next step: npm run setup:contracts"
echo ""
