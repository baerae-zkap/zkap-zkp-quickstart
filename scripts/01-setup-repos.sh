#!/usr/bin/env bash
# ==============================================================================
# ZKAP ZKP Quickstart — Clone Required Repositories
# Clones the circuit and contracts repos into the repos/ directory.
#
# This is a demo: it shows the quickstart running against pinned upstream code.
# The circuit is pinned to a published release tag so the on-chain verifier
# matches the off-chain proof runtime (a mismatch causes VerificationFailed()).
# To re-pin, bump ZKAP_CIRCUIT_REF and re-run after `rm -rf repos/`.
# NOTE: the tag must resolve to the commit pinned in 02b-build-circuit.sh.
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPOS_DIR="$(dirname "$SCRIPT_DIR")/repos"

ZKAP_CIRCUIT_REMOTE="${ZKAP_CIRCUIT_REMOTE:-https://github.com/snp-labs/zkap-circuit}"
ZKAP_CIRCUIT_REF="${ZKAP_CIRCUIT_REF:-v0.1.1-rc.3}"
ZKAP_CONTRACTS_REMOTE="${ZKAP_CONTRACTS_REMOTE:-https://github.com/baerae-zkap/zkap-contracts}"

echo ""
echo "=========================================="
echo "  Step 01: Clone Repositories"
echo "=========================================="
echo ""

mkdir -p "$REPOS_DIR"

# clone_pinned <dir> <remote> [ref]
#   - already a git clone        -> skip (idempotent re-runs)
#   - path exists but not a clone -> bail (don't run git against a broken/foreign
#                                    dir, which would resolve to the parent repo)
#   - ref given (tag/branch)      -> fast shallow clone; falls back to a full
#                                    clone + checkout if ref is a raw SHA
#   - no ref                      -> shallow clone of the default branch
clone_pinned() {
  local dir="$1" remote="$2" ref="${3:-}"
  local name; name="$(basename "$dir")"

  if [ -d "$dir/.git" ]; then
    echo "  ○ $name already present, skipping..."
    return
  fi
  if [ -e "$dir" ]; then
    echo "  ✗ $dir exists but is not a git clone."
    echo "    Remove it and re-run: npm run setup:repos"
    exit 1
  fi

  echo "  → Cloning $name${ref:+ @ $ref}..."
  if [ -n "$ref" ]; then
    git clone --depth 1 --branch "$ref" "$remote" "$dir" 2>/dev/null \
      || { git clone "$remote" "$dir"; git -C "$dir" checkout --quiet "$ref"; }
  else
    git clone --depth 1 "$remote" "$dir"
  fi
  echo "  ✓ $name cloned"
}

clone_pinned "$REPOS_DIR/zkap-circuit"   "$ZKAP_CIRCUIT_REMOTE"   "$ZKAP_CIRCUIT_REF"
echo ""
clone_pinned "$REPOS_DIR/zkap-contracts" "$ZKAP_CONTRACTS_REMOTE"

echo ""
echo "=========================================="
echo "  ✓ Repositories ready"
echo "=========================================="
echo ""
echo "Next step: Build or download circuit artifacts"
echo "  Fast path:    npm run download:artifacts"
echo "  Source build: npm run build:circuit"
echo ""
