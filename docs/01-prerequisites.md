# Prerequisites

Before starting the ZKAP quickstart, verify that your system meets these requirements.

---

## What This Step Does

Checks that your platform is supported and that all required tools are installed. Run the automated checker to confirm everything at once, or verify each tool manually with the commands below.

---

## Platform Support

**macOS (Intel x86_64 or Apple Silicon arm64)** — fully supported.

**Linux (x86_64 GNU or musl)** — fully supported.

**Windows** — **not supported**. The `@baerae/zkap-zkp` package contains native Rust bindings with prebuilt binaries only for macOS and Linux. There is no workaround; use WSL2 if you are on Windows.

---

## Required Tools

### Node.js >= 18

```bash
node --version
# expected: v18.x.x or higher
```

Install: [https://nodejs.org/](https://nodejs.org/) or via a version manager:

```bash
# nvm
nvm install 18
nvm use 18

# brew (macOS)
brew install node
```

### npm

npm is bundled with Node.js.

```bash
npm --version
# expected: 8.x.x or higher (bundled with Node.js; Node 18+ ships npm 9+)
```

### git

```bash
git --version
# expected: git version 2.x.x
```

Install:

```bash
# macOS
brew install git

# Ubuntu/Debian
sudo apt-get install git
```

### GitHub CLI (`gh`)

Required for `npm run download:artifacts`, which downloads the pre-built circuit bundle from the `snp-labs/zkap-circuit` GitHub Release.

```bash
gh --version
# expected: gh version 2.x.x

gh auth login
# follow prompts (HTTPS or SSH)
```

Install:

```bash
# macOS
brew install gh

# Ubuntu/Debian
sudo apt install gh
# or: https://cli.github.com/
```

> `npm run check` lists `gh` as a **required** tool and reports it as a failure if it's missing — even on the source-build path. Install `gh`, or ignore that single failure if you only use `npm run build:circuit`.

---

## Optional Tools (Source Build Only)

These are only needed if you plan to build the ZK circuit from source (Path B in [02-circuit-setup.md](./02-circuit-setup.md)). If you use `npm run download:artifacts` (Path A), skip this section.

### Rust toolchain (rustc + cargo)

```bash
rustc --version
# expected: rustc 1.7x.x (...)

cargo --version
# expected: cargo 1.7x.x (...)
```

Install via rustup:

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source "$HOME/.cargo/env"
```

**Hardware requirements for source build:**
- 16 GB RAM minimum (the trusted setup ceremony is memory-intensive)
- ~60 minutes build time on a modern machine

---

## Google Account (For OAuth Steps)

Steps 06 and 07 require a real Google OAuth token. You will need:

- A Google account (personal or workspace)
- Access to [Google Cloud Console](https://console.cloud.google.com/) to create an OAuth 2.0 client ID

This is only needed for the later steps. You can complete steps 01–05 (deploy contracts) without a Google account.

---

## Run the Prerequisite Checker

```bash
npm run check
```

This runs `scripts/00-check-prerequisites.sh`, which:
1. Verifies the platform (macOS or Linux)
2. Checks Node.js >= 18, npm, git, and GitHub CLI (`gh`) as required tools
3. Reports Rust/Cargo as optional warnings (not failures)
4. Prints a summary with pass/fail/warn counts

Example output:

```
==========================================
  ZKAP ZKP Quickstart — Prerequisites
==========================================

Platform:
  OS: Darwin (arm64)
  ✓ Supported platform

Required tools:
  ✓ Node.js (>= 18): v20.11.0
  ✓ npm: 10.2.4
  ✓ git: git version 2.43.0
  ✓ GitHub CLI (gh): gh version 2.40.0

Optional tools (for circuit source build):
  ✓ Rust (rustc): rustc 1.76.0 (07dca489a 2024-02-04)
  ✓ Cargo: cargo 1.76.0 (...)

==========================================
  Results: 6 passed, 0 failed, 0 optional
==========================================

All required prerequisites met! You're ready to proceed.
```

---

## What Happened

The checker confirmed your platform is supported, Node.js is at least version 18, and git is available. If anything failed, install the missing tool using the hint shown in the output and re-run `npm run check`.

---

## Next

[02-circuit-setup.md](./02-circuit-setup.md) — clone the circuit repo and get the ZK proving key.
