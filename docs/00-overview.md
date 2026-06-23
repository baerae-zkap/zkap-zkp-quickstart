# ZKAP Architecture Overview

This document explains what ZKAP is, how its components fit together, and what each package does. Read this before running any steps.

---

## What is ZKAP?

ZKAP (Zero-Knowledge Authentication Protocol) lets a user prove they hold a valid OAuth JWT — such as a Google ID token — without revealing the token itself. The result is a smart contract wallet that is tied to a real identity (Google account) but keeps that identity private on-chain.

---

## Architecture

```
User
  |
  | (1) Sign in with Google
  v
Google OAuth (accounts.google.com)
  |
  | (2) Returns JWT (ID token, RS256-signed)
  v
@baerae/zkap-zkp SDK
  |
  | (3) generateLeafHash / generateAudHash — hash the JWT claims with Poseidon
  | (4) prove(circuitConfig, manifestDir, jwt) — generate Groth16 ZK proof
  v
ZK Proof (π, public signals)
  |
  | (5) Submit as ERC-4337 UserOperation
  v
Hardhat / EVM Node (chainId 8216)
  |
  | (6) EntryPoint.handleOps()
  v
ZkapAccount (smart contract wallet)
  |
  | (7) verifyKey() — delegate to AccountKeyZkOAuthRS256Verifier
  v
AccountKeyZkOAuthRS256Verifier
  |
  | (8) Groth16Verifier.verify(proof, publicSignals)
  | (9) PoseidonMerkleTreeDirectory.contains(leafHash)
  v
On-chain Verification — tx approved or rejected
```

---

## Dual-Key System

A `ZkapAccount` wallet holds two independent key slots. Each serves a different purpose.

### Master Key — ZkOAuth (`AccountKeyZkOAuthRS256Verifier`)

- Tied to your Google OAuth identity.
- Used for **recovery and key updates** (e.g., replacing the TX key if lost).
- Proof requires: a valid Google JWT + the Groth16 ZK proof + your issuer leaf being in the on-chain Merkle tree.
- Because this involves a ZK proof, it is slower and more expensive — by design, it should be used rarely.

### TX Key — AddressKey (`AccountKeyAddress`)

- An ordinary ECDSA keypair (Ethereum address).
- Used for **daily transactions**: sends, token transfers, contract calls.
- Much cheaper to verify (just `ecrecover`).
- Can be rotated using the master ZkOAuth key.

The separation means a compromised TX key cannot permanently lock you out — you recover via your Google identity.

---

## ERC-4337 Account Abstraction

ZKAP wallets are ERC-4337 smart contract accounts. There is no externally-owned account (EOA) that "owns" the wallet; the wallet validates its own operations.

Key components:

| Component | Role |
|---|---|
| `EntryPoint` | ERC-4337 singleton. Receives `UserOperation` bundles, calls `validateUserOp` on each wallet, then executes the calls. |
| `UserOperation` | A struct describing: sender wallet, calldata, gas limits, and a `signature` field that carries the ZK proof or ECDSA sig. |
| `ZkapAccountFactory` | Deploys new `ZkapAccount` wallets deterministically via `CREATE2`. The wallet address is derived from the factory address + salt, so it is predictable before deployment. |
| `ZkapAccount` | The wallet itself. Implements `validateUserOp` by delegating to whichever key type is registered. |

Flow: you build a `UserOperation`, sign it with your TX key (or ZK prove it with your master key), and submit it to `EntryPoint.handleOps()`. The entry point calls `ZkapAccount.validateUserOp()`, which calls the registered key verifier. If valid, the entry point executes the wallet's `execute()` call.

---

## Groth16 ZK Proofs

ZKAP uses the Groth16 proving system (via the arkworks Rust library).

| Artifact | Description |
|---|---|
| `manifest.json` | Manifest for the setup bundle. Records the circuit shape and source commit. |
| `pk.bin` | Proving key. Kept off-chain. Used by `@baerae/zkap-zkp` to generate a proof locally. |
| `vk.bin` / `pvk.bin` | Verification keys packaged with the setup bundle. |
| `witness_gen.wasm` | Witness generator — a plain, separately-distributed file. Not a signed manifest artifact. Verified via `witness_gen.json` sidecar before proving. |
| `witness_gen.json` | Sidecar for `witness_gen.wasm`: `{ "version", "sha256", "compatible_ar1cs_blake3", "circuit_id" }`. Verified fail-closed before proving. |
| `Groth16Verifier.sol` | Solidity contract. Contains the `verify()` function with the verifying key hardcoded. Deployed as a library. |

**Trusted setup warning.** `manifest.json`, `pk.bin`, `vk.bin`, `pvk.bin`, and `Groth16Verifier.sol` are the signed CRS artifacts that must come from the same setup ceremony — never mix artifacts from different builds or proof verification will fail. `witness_gen.wasm` ships independently of the signed bundle and is verified separately via its `witness_gen.json` sidecar (`sha256` + `compatible_ar1cs_blake3`).

The default quickstart circuit uses the **1-of-1** configuration: one credential slot (`n=1`) requiring one valid proof (`k=1`). The active values live in the staged bundle's `repos/zkap-circuit-output/config.json`, written by either `npm run download:artifacts` or `npm run build:circuit`. Shape is selectable: default is 1-of-1; 3-of-3 is also downloadable; any shape can be built from source.

---

## Packages

### `@baerae/zkap-zkp`

npm: `@baerae/zkap-zkp`

The off-chain ZK SDK. Provides all cryptographic primitives used in the quickstart steps.

| Function | Purpose |
|---|---|
| `generateHash` | General-purpose Poseidon hash |
| `generateAnchor` | Generates the anchor value from a JWT (binds proof to a nonce/wallet) |
| `generateAudHash` | Hashes the list of allowed audience values (Google Client IDs) |
| `generateLeafHash` | Hashes an issuer + RSA public key into a Merkle leaf |
| `prove` | Generates a Groth16 ZK proof from a JWT and manifest-backed setup bundle |

**Platform note.** This package contains native Rust bindings compiled for:
- macOS (Intel x86_64 + Apple Silicon arm64)
- Linux (x86_64 GNU + musl)

Windows is **not supported**.

---

### `@baerae/zkap-aa` (v0.1.4)

npm: `@baerae/zkap-aa`

The ERC-4337 account abstraction SDK. Provides the UserOp builder/signer/address-derivation primitives that the quickstart consumes directly.

| Export | Purpose |
|---|---|
| `ZkapBuilder` | Build, gas-fill, and sign `PackedUserOperation`s (`setExecuteCallData`, `setUpdateTxKeyCallData`, `autoFillUserOp`, `getUserOpHash`, `getPackedUserOp`). |
| `ZkapCreator` | Compute counterfactual `ZkapAccount` addresses via `deriveZkapAddress`. |
| `AddressKeySigner` | Raw secp256k1 ECDSA signing for the TX key (`signUserOpHash`). |
| `PrimitiveAccountKeyTypes` | Constants for `keyAddress` / `keyZkOAuthRS256` used when declaring which validator a UserOp will hit. |

`src/utils/userop.ts` re-exports these and adds one helper, `submitPackedUserOp`, which sends a built UserOp straight to `EntryPoint.handleOps` (the quickstart skips the bundler).

---

### `snp-labs/zkap-circuit`

GitHub: [https://github.com/snp-labs/zkap-circuit](https://github.com/snp-labs/zkap-circuit)

The ZK circuit source written in Rust using the arkworks library. Compiling this produces the manifest-backed trusted setup bundle (`manifest.json`, `pk.bin`, `vk.bin`, `pvk.bin`, `Groth16Verifier.sol`) plus the separately-distributed `witness_gen.wasm` (plain file, not a manifest artifact) and its `witness_gen.json` sidecar. You only need this if you are doing a source build (Path B in [02-circuit-setup.md](./02-circuit-setup.md)).

---

### `baerae-zkap/zkap-contracts`

GitHub: [https://github.com/baerae-zkap/zkap-contracts](https://github.com/baerae-zkap/zkap-contracts)

The Solidity smart contracts, compiled and deployed with Hardhat.

| Contract | Role |
|---|---|
| `ZkapAccount` | The ERC-4337 smart contract wallet. Holds the dual-key configuration. |
| `ZkapAccountFactory` | Deploys `ZkapAccount` instances via `CREATE2`. |
| `AccountKeyZkOAuthRS256Verifier` | Verifies a Groth16 ZK proof against the on-chain Merkle tree. Linked with `Groth16Verifier` and `PoseidonHashLib`. |
| `AccountKeyAddress` | Verifies an ECDSA signature (standard Ethereum `ecrecover`). |
| `PoseidonMerkleTreeDirectory` | On-chain Merkle tree (depth=16) that stores issuer leaf hashes. Used during ZK proof verification to confirm the issuer is trusted. |

---

## Next

- [01-prerequisites.md](./01-prerequisites.md) — check your system
- [02-circuit-setup.md](./02-circuit-setup.md) — get the ZK setup bundle
- [03-contracts-setup.md](./03-contracts-setup.md) — compile the Solidity contracts
- [04-deploy-contracts.md](./04-deploy-contracts.md) — deploy to local Hardhat network
