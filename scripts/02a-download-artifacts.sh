#!/usr/bin/env bash
# ==============================================================================
# ZKAP ZKP Quickstart — Download Pre-built Circuit Bundle (Fast Path)
#
# Proof generation uses a manifest-backed CRS bundle, not a legacy standalone proving key.
# This script stages a CRS release bundle into repos/zkap-circuit-output and copies
# the matching Groth16Verifier.sol into the contracts. Runtime circuit params come
# from repos/zkap-circuit-output/config.json.
#
# witness-gen independent distribution: witness_gen.wasm is NO LONGER part of the
# signed CRS bundle/manifest. It is published in its own release together with a
# witness_gen.json sidecar (sha256 + compatible_ar1cs_blake3). This quickstart
# co-locates the wasm + sidecar inside the bundle dir; prove() resolves them from
# MANIFEST_DIR (<dir>/witness_gen.wasm + <dir>/witness_gen.json) and verifies the
# wasm against the sidecar before proving.
#
# Sources (first match wins):
#   1. GitHub Releases — CRS release (CRS_RELEASE_TAG) + the separate witness-gen
#      release (WITNESS_GEN_RELEASE_TAG), both from snp-labs/zkap-circuit.
#   2. Existing repos/zkap-circuit-output bundle, only if the releases are unavailable.
# ==============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
CIRCUIT_OUTPUT="$PROJECT_ROOT/repos/zkap-circuit-output"
CONTRACTS_UTILS="$PROJECT_ROOT/repos/zkap-contracts/contracts/Utils"

# Shape selection: positional arg wins, then $SHAPE env, else default 1-of-1.
# Only shapes published to the release are downloadable. To use any other shape,
# build it from source: npm run build:circuit -- <config.json>
SHAPE="${1:-${SHAPE:-1-of-1}}"
ALLOWED_SHAPES=("1-of-1" "3-of-3")
RELEASE_REPO="snp-labs/zkap-circuit"
# Published coordinated release: the CRS bundle and the witness generator ship as
# two separate releases in the same repo (witness_gen.wasm is not a CRS artifact).
CRS_RELEASE_TAG="v0.1.1-rc.3"
WITNESS_GEN_RELEASE_TAG="witness-gen-v0.1.1-rc.3"

CRS_FILES=(
  manifest.json
  pk.bin
  vk.bin
  pvk.bin
  config.json
  circuit.ar1cs
  Groth16Verifier.sol
)
WITNESS_GEN_FILES=(
  witness_gen.wasm
  witness_gen.json
)
REQUIRED_FILES=("${CRS_FILES[@]}" "${WITNESS_GEN_FILES[@]}")

shape_is_allowed=false
for s in "${ALLOWED_SHAPES[@]}"; do
  if [ "$s" = "$SHAPE" ]; then shape_is_allowed=true; break; fi
done
if [ "$shape_is_allowed" != true ]; then
  echo "  ✗ Unknown download shape: '$SHAPE'"
  echo "    Downloadable shapes: ${ALLOWED_SHAPES[*]}"
  echo "    For any other shape, build from source, e.g.:"
  echo "      npm run build:circuit -- repos/zkap-circuit/configs/release/3-of-3.json"
  exit 1
fi

echo ""
echo "=========================================="
echo "  Step 02a: Download Circuit Bundle"
echo "=========================================="
echo ""
echo "  Shape: $SHAPE"
echo "  CRS release:         $RELEASE_REPO@$CRS_RELEASE_TAG"
echo "  witness-gen release: $RELEASE_REPO@$WITNESS_GEN_RELEASE_TAG"
echo ""

mkdir -p "$CIRCUIT_OUTPUT"

download_github_release() {
  local tmp_dir
  tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/zkap-release.XXXXXX")"

  echo "  Source: GitHub Release $RELEASE_REPO@$CRS_RELEASE_TAG (CRS)"
  local crs_patterns=()
  for file in "${CRS_FILES[@]}"; do
    crs_patterns+=(--pattern "$SHAPE-$file")
  done
  if ! gh release download "$CRS_RELEASE_TAG" --repo "$RELEASE_REPO" --dir "$tmp_dir" "${crs_patterns[@]}"; then
    rm -rf "$tmp_dir"
    return 1
  fi
  for file in "${CRS_FILES[@]}"; do
    if [ ! -s "$tmp_dir/$SHAPE-$file" ]; then
      echo "  ✗ Missing CRS artifact in release: $SHAPE-$file"
      rm -rf "$tmp_dir"
      return 1
    fi
  done

  echo "  Source: GitHub Release $RELEASE_REPO@$WITNESS_GEN_RELEASE_TAG (witness-gen)"
  if ! gh release download "$WITNESS_GEN_RELEASE_TAG" --repo "$RELEASE_REPO" --dir "$tmp_dir" \
    --pattern "witness_gen.wasm" --pattern "witness_gen.json"; then
    echo "  ✗ Could not download the witness-gen release assets."
    rm -rf "$tmp_dir"
    return 1
  fi
  for file in "${WITNESS_GEN_FILES[@]}"; do
    if [ ! -s "$tmp_dir/$file" ]; then
      echo "  ✗ Missing witness-gen artifact in release: $file"
      rm -rf "$tmp_dir"
      return 1
    fi
  done

  rm -rf "$CIRCUIT_OUTPUT"
  mkdir -p "$CIRCUIT_OUTPUT"
  for file in "${CRS_FILES[@]}"; do
    cp "$tmp_dir/$SHAPE-$file" "$CIRCUIT_OUTPUT/$file"
  done
  for file in "${WITNESS_GEN_FILES[@]}"; do
    cp "$tmp_dir/$file" "$CIRCUIT_OUTPUT/$file"
  done

  rm -rf "$tmp_dir"
  return 0
}

existing_bundle_is_complete() {
  for file in "${REQUIRED_FILES[@]}"; do
    if [ ! -s "$CIRCUIT_OUTPUT/$file" ]; then
      return 1
    fi
  done
  return 0
}

github_release_available() {
  gh release view "$CRS_RELEASE_TAG" --repo "$RELEASE_REPO" >/dev/null 2>&1
}

if command -v gh >/dev/null 2>&1 && github_release_available; then
  if ! download_github_release; then
    echo "  ✗ GitHub release $CRS_RELEASE_TAG exists, but its bundle could not be staged."
    echo "    Check gh authentication, network access, and release asset names."
    exit 1
  fi
  echo "  ✓ GitHub release bundle staged"
elif existing_bundle_is_complete; then
  echo "  ⚠ GitHub release $CRS_RELEASE_TAG was not found or is not accessible."
  echo "  Source: existing staged bundle at $CIRCUIT_OUTPUT"
else
  if ! command -v gh >/dev/null 2>&1; then
    echo "  ✗ GitHub CLI (gh) is required to download $CRS_RELEASE_TAG."
    echo "    Install gh and run: gh auth login, or build from source: npm run build:circuit"
  else
    echo "  ✗ CRS release $CRS_RELEASE_TAG not found/accessible and no existing bundle."
    echo "    Expected existing bundle: $CIRCUIT_OUTPUT"
  fi
  exit 1
fi

for file in "${REQUIRED_FILES[@]}"; do
  if [ ! -s "$CIRCUIT_OUTPUT/$file" ]; then
    echo "  ✗ Staged artifact missing: $file"
    exit 1
  fi
done

cp "$CIRCUIT_OUTPUT/Groth16Verifier.sol" "$CONTRACTS_UTILS/Groth16Verifier.sol"

echo ""
echo "=========================================="
echo "  ✓ Circuit bundle staged"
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
echo "Next step: npm run setup:contracts"
echo ""
