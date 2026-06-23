#!/usr/bin/env bash
# ==============================================================================
# ZKAP ZKP Quickstart — Prerequisite Checker
# Verifies all required tools are installed before proceeding.
# ==============================================================================

set -e

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

PASS=0
FAIL=0
WARN=0

check() {
  local name="$1"
  local cmd="$2"
  local min_version="$3"
  local install_hint="$4"

  if command -v "$cmd" &> /dev/null; then
    local version
    version=$($cmd --version 2>&1 | head -1)
    echo -e "  ${GREEN}✓${NC} $name: $version"
    PASS=$((PASS + 1))
  else
    echo -e "  ${RED}✗${NC} $name: not found"
    echo -e "    Install: ${YELLOW}$install_hint${NC}"
    FAIL=$((FAIL + 1))
  fi
}

check_optional() {
  local name="$1"
  local cmd="$2"
  local install_hint="$3"

  if command -v "$cmd" &> /dev/null; then
    local version
    version=$($cmd --version 2>&1 | head -1)
    echo -e "  ${GREEN}✓${NC} $name: $version"
    PASS=$((PASS + 1))
  else
    echo -e "  ${YELLOW}○${NC} $name: not found (optional — needed for source build only)"
    echo -e "    Install: ${YELLOW}$install_hint${NC}"
    WARN=$((WARN + 1))
  fi
}

echo ""
echo "=========================================="
echo "  ZKAP ZKP Quickstart — Prerequisites"
echo "=========================================="
echo ""

# Platform check
echo "Platform:"
OS=$(uname -s)
ARCH=$(uname -m)
echo -e "  OS: $OS ($ARCH)"
if [[ "$OS" == "Darwin" ]] || [[ "$OS" == "Linux" ]]; then
  echo -e "  ${GREEN}✓${NC} Supported platform"
else
  echo -e "  ${RED}✗${NC} Unsupported platform. ZKAP requires macOS or Linux."
  echo -e "    The @baerae/zkap-zkp package has native bindings that only support:"
  echo -e "    - macOS (Intel x86_64 / Apple Silicon arm64)"
  echo -e "    - Linux (x86_64 GNU / musl)"
  echo -e "    Windows is NOT supported."
  exit 1
fi
echo ""

# Required tools
echo "Required tools:"
check "Node.js (>= 18)" "node" "18" "https://nodejs.org/ or: brew install node"
check "npm" "npm" "" "(comes with Node.js)"
check "git" "git" "" "https://git-scm.com/ or: brew install git"
check "GitHub CLI (gh)" "gh" "" "https://cli.github.com/ or: brew install gh — needed for npm run download:artifacts"
echo ""

# Node.js version check
if command -v node &> /dev/null; then
  NODE_VERSION=$(node -v | sed 's/v//' | cut -d. -f1)
  if [ "$NODE_VERSION" -lt 18 ]; then
    echo -e "  ${RED}✗${NC} Node.js version must be >= 18 (found: v${NODE_VERSION})"
    FAIL=$((FAIL + 1))
  fi
fi

# Optional tools (for source build)
echo "Optional tools (for circuit source build):"
check_optional "Rust (rustc)" "rustc" "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
check_optional "Cargo" "cargo" "(comes with Rust)"
echo ""

# Summary
echo "=========================================="
echo -e "  Results: ${GREEN}${PASS} passed${NC}, ${RED}${FAIL} failed${NC}, ${YELLOW}${WARN} optional${NC}"
echo "=========================================="

if [ "$FAIL" -gt 0 ]; then
  echo -e "\n${RED}Please install the missing required tools before continuing.${NC}\n"
  exit 1
else
  echo -e "\n${GREEN}All required prerequisites met! You're ready to proceed.${NC}\n"
  exit 0
fi
