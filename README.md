# ZKAP ZKP Quickstart

A step-by-step guide to building and deploying a **Zero-Knowledge Authentication Protocol (ZKAP)** wallet from scratch. By the end, you'll have:

- Built a ZK circuit (Groth16 on BN254)
- Deployed smart contracts to a local network
- Created an ERC-4337 Account Abstraction wallet with a ZK OAuth master key
- Sent transactions using an AddressKey TX key
- Updated the TX key using a ZK proof of Google OAuth login

## Architecture

```
                    ┌─────────────────────────────────┐
                    │       Google OAuth Server        │
                    │  (issues JWT with nonce claim)   │
                    └───────────────┬─────────────────┘
                                    │ JWT (id_token)
                                    ▼
┌──────────────┐   ┌──────────────────────────────────┐
│  OAuth Login │──▶│         ZK Proof Generator        │
│  (Browser)   │   │  prove(circuit, jwt, merkle, ...) │
└──────────────┘   └───────────────┬──────────────────┘
                                   │ Groth16 Proof
                                   ▼
                   ┌──────────────────────────────────┐
                   │          EntryPoint (ERC-4337)    │
                   │     handleOps([userOp], ...)      │
                   └───────────────┬──────────────────┘
                                   │
                   ┌───────────────▼──────────────────┐
                   │          ZkapAccount              │
                   │  ┌─────────┐  ┌───────────────┐  │
                   │  │ Master  │  │    TX Key      │  │
                   │  │  Key    │  │  (AddressKey)  │  │
                   │  │(ZkOAuth)│  │  daily txns    │  │
                   │  │ recover │  └───────────────┘  │
                   │  └─────────┘                     │
                   └──────────────────────────────────┘
```

**Dual-Key System:**
- **Master Key** (ZkOAuth RS256): Controls account ownership, recovery, and key updates. Requires a ZK proof of Google OAuth login.
- **TX Key** (AddressKey): Controls daily transactions. Simple ECDSA signature.

## Platform Requirements

| Requirement | Details |
|-------------|---------|
| **OS** | macOS (Intel/Apple Silicon) or Linux x86_64 |
| **Node.js** | >= 18 |
| **npm** | >= 8 |
| **git** | any recent version |
| **Rust** | required only for circuit source build (optional) |

> **Windows is NOT supported** — the `@baerae/zkap-zkp` package has native bindings for macOS and Linux only.

## Quick Start

```bash
# 1. Clone this repo
git clone https://github.com/baerae-zkap/zkap-zkp-quickstart
cd zkap-zkp-quickstart

# 2. Install dependencies
npm install

# 3. Copy environment file
cp .env.example .env

# 4. Check prerequisites
npm run check

# 5. Clone circuit + contracts repos
npm run setup:repos

# 6. Download pre-built circuit artifacts (or: npm run build:circuit)
npm run download:artifacts

# 7. Compile contracts
npm run setup:contracts

# 8. Start local Hardhat node (in a separate terminal)
npm run node:start

# 9. Deploy contracts
npm run deploy

# 10. Set up Google OAuth (see docs/05-google-oauth-setup.md)
#     Then add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env

# 11. Generate hashes + setup Merkle tree + generate anchor
#     (step:anchor prints a Google OAuth URL for browser login to capture
#     your real `sub` — the JWT itself is discarded; only sub/iss/aud are
#     bound into the on-chain anchor.)
npm run step:hashes
npm run step:merkle
npm run step:anchor

# 12. Create wallet
npm run step:wallet

# 13. Send a test transaction
npm run step:send-tx

# 14. Update TX key via ZK proof (requires Google login)
npm run step:update-key
```

## Step-by-Step Guide

| Step | Command | Doc |
|------|---------|-----|
| Overview | — | [docs/00-overview.md](docs/00-overview.md) |
| Prerequisites | `npm run check` | [docs/01-prerequisites.md](docs/01-prerequisites.md) |
| Circuit Setup | `npm run download:artifacts` | [docs/02-circuit-setup.md](docs/02-circuit-setup.md) |
| Contracts Setup | `npm run setup:contracts` | [docs/03-contracts-setup.md](docs/03-contracts-setup.md) |
| Deploy Contracts | `npm run deploy` | [docs/04-deploy-contracts.md](docs/04-deploy-contracts.md) |
| Google OAuth | (manual) | [docs/05-google-oauth-setup.md](docs/05-google-oauth-setup.md) |
| Configuration | `npm run step:hashes` | [docs/06-configuration.md](docs/06-configuration.md) |
| Wallet Creation | `npm run step:wallet` | [docs/07-wallet-creation.md](docs/07-wallet-creation.md) |
| Key Management | `npm run step:update-key` | [docs/08-key-management.md](docs/08-key-management.md) |
| Troubleshooting | — | [docs/09-troubleshooting.md](docs/09-troubleshooting.md) |

## Packages Used

| Package | Description |
|---------|-------------|
| [`@baerae/zkap-zkp`](https://www.npmjs.com/package/@baerae/zkap-zkp) | ZK proof SDK — Poseidon hash, anchor generation, Groth16 prove/verify |
| [`@baerae/zkap-zkp-node`](https://www.npmjs.com/package/@baerae/zkap-zkp-node) | Node.js native bindings for `@baerae/zkap-zkp`. Always install the env-specific bindings alongside `@baerae/zkap-zkp` (Node here; React Native uses its own RN bindings package) |
| [`@baerae/zkap-aa`](https://www.npmjs.com/package/@baerae/zkap-aa) | Account Abstraction SDK — `ZkapBuilder`, `ZkapCreator`, `AddressKeySigner` for UserOp construction |
| [`baerae-zkap/zkap-contracts`](https://github.com/baerae-zkap/zkap-contracts) | Solidity contracts — ZkapAccount, Factory, ZK Verifier, Merkle tree |
| [`snp-labs/zkap-circuit`](https://github.com/snp-labs/zkap-circuit) | Rust/arkworks ZK circuit source for OAuth RS256 verification |

## Project Structure

```
zkap-zkp-quickstart/
├── README.md              # This file
├── package.json           # Dependencies and npm scripts
├── .env.example           # Environment template
├── docs/                  # Step-by-step documentation
├── scripts/               # Shell scripts for setup automation
├── src/
│   ├── config/            # Circuit config, contract addresses, env loader
│   ├── deploy/            # Contract deployment script (Hardhat)
│   ├── oauth/             # Express server for Google OAuth
│   ├── steps/             # Executable step scripts (01-07)
│   └── utils/             # Key encoding, UserOp builder, provider
└── repos/                 # Cloned repos (gitignored)
    ├── zkap-circuit/      # ZK circuit source
    └── zkap-contracts/    # Solidity contracts
```

## Key Concepts

- **ZK Proof**: Proves you have a valid Google OAuth JWT without revealing the JWT itself. Uses Groth16 on BN254 curve.
- **Anchor**: A polynomial commitment binding your OAuth identity (sub/iss/aud) to the wallet. Stored on-chain.
- **Merkle Tree**: Stores hashes of allowed OAuth provider RSA public keys. Proofs verify the JWT was signed by a recognized provider.
- **UserOp**: ERC-4337 operation that bundles the transaction + signature for processing by the EntryPoint.

## License

Licensed under either of:

- MIT license ([LICENSE-MIT](LICENSE-MIT) or http://opensource.org/licenses/MIT)
- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE) or http://www.apache.org/licenses/LICENSE-2.0)
