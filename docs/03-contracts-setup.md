# Contracts Setup

Install dependencies and compile the ZKAP Solidity contracts.

---

## What This Step Does

Installs npm dependencies for `baerae-zkap/zkap-contracts` and compiles all Solidity contracts via Hardhat. After this step, compiled artifacts (ABI + bytecode) are available in `repos/zkap-contracts/artifacts/`, which the quickstart's TypeScript steps read to interact with the deployed contracts.

---

## Concepts

### Packages Used

- **`baerae-zkap/zkap-contracts`** ([https://github.com/baerae-zkap/zkap-contracts](https://github.com/baerae-zkap/zkap-contracts)): Solidity source, Hardhat config, and test helpers.
- Key npm dependencies installed by `npm install` inside the contracts repo:
  - `@account-abstraction/contracts` — provides `EntryPoint` and ERC-4337 interfaces
  - `@openzeppelin/contracts` — base contracts (Initializable, etc.)
  - `hardhat` — compilation and deployment toolchain

### Prerequisites

- `repos/zkap-contracts/` cloned (from Step 1 in [02-circuit-setup.md](./02-circuit-setup.md))
- `repos/zkap-contracts/contracts/Utils/Groth16Verifier.sol` populated (from [02-circuit-setup.md](./02-circuit-setup.md))
- Node.js >= 18, npm

---

## Instructions

### Run Setup

```bash
npm run setup:contracts
```

This runs `scripts/03-setup-contracts.sh`, which:

1. `cd repos/zkap-contracts`
2. `npm install` — installs all Solidity and Hardhat dependencies
3. `npx hardhat compile` — compiles all contracts

No Hardhat vars or `.env` configuration is needed for compilation. The Hardhat config uses `process.env` with sensible fallbacks, so compilation works out of the box.

Expected output:

```
==========================================
  Step 03: Setup Contracts
==========================================

  → Installing npm dependencies...
  ✓ Dependencies installed

  → Compiling Solidity contracts...
Compiled 42 Solidity files successfully (evm target: paris).
  ✓ Contracts compiled

==========================================
  ✓ Contracts ready
==========================================
```

---

## Contract Architecture

### `ZkapAccount`

The ERC-4337 smart contract wallet. Each user has one instance.

- Implements `validateUserOp(UserOperation, userOpHash, missingAccountFunds)` as required by ERC-4337.
- Holds two key slots:
  - A ZkOAuth key (`AccountKeyZkOAuthRS256Verifier`) for recovery and key rotation.
  - An AddressKey (`AccountKeyAddress`) for daily transactions.
- Delegates validation to whichever key type matches the incoming `UserOperation`.

### `ZkapAccountFactory`

Deploys new `ZkapAccount` wallets using `CREATE2`. This means a wallet's address is deterministic and can be computed before it is deployed. A user can send funds to their future wallet address, then deploy the wallet in the same transaction that processes the first user operation.

Constructor: `ZkapAccountFactory(address entryPoint)`.

### `AccountKeyZkOAuthRS256Verifier`

Verifies ZK proofs for the master key slot.

- Linked at deployment to two libraries: `Groth16Verifier` and `PoseidonHashLib`.
- On verification: calls `Groth16Verifier.verify(proof, publicSignals)` and checks that the public signals include a leaf hash present in the `PoseidonMerkleTreeDirectory`.
- The `Groth16Verifier.sol` that was placed in `contracts/Utils/` during the circuit setup step is the one compiled into this contract.

### `AccountKeyAddress`

Verifies ECDSA signatures for the TX key slot.

- No library linking required.
- Standard `ecrecover` check against a registered Ethereum address.
- Cheap and fast — appropriate for high-frequency daily transactions.

### `PoseidonMerkleTreeDirectory`

An on-chain Merkle tree that stores issuer leaf hashes. Constructor depth is the staged `config.json`'s `tree_height + 1` (the contract runs on `depth - 1` levels internally); with the quickstart's default `tree_height = 15`, this resolves to 16.

- Linked at deployment to `PoseidonHashLib` for Poseidon hashing.
- An administrator adds leaf hashes for trusted OAuth issuers (e.g., the leaf hash of Google's RSA public key + issuer string).
- During ZK proof verification, the circuit's output includes a leaf hash, which is checked against this tree to confirm the issuer is trusted.

### Library Linking (Singleton Key Pattern)

`PoseidonHashLib` and `Groth16Verifier` are deployed once as independent contracts. Multiple higher-level contracts reference these same library deployments. This means:

- All `ZkapAccount` wallets share the same `AccountKeyZkOAuthRS256Verifier` logic contract.
- All verifier calls share the same `Groth16Verifier` on-chain code.
- Upgrading the ZK verifier requires deploying a new verifier contract and updating wallet key registrations — no re-deployment of every individual wallet.

The deployment script passes library addresses explicitly to `ethers.getContractFactory(..., { libraries: { ... } })` for contracts that require linking.

---

## Compiled Artifacts

After `npx hardhat compile`, artifacts are written to:

```
repos/zkap-contracts/artifacts/
  contracts/
    ZkapAccount.sol/ZkapAccount.json
    ZkapAccountFactory.sol/ZkapAccountFactory.json
    AccountKey/Primitive/Zksnark/
      AccountKeyZkOAuthRS256Verifier.sol/AccountKeyZkOAuthRS256Verifier.json
      PoseidonMerkleTreeDirectory.sol/PoseidonMerkleTreeDirectory.json
    AccountKey/Primitive/Address/
      AccountKeyAddress.sol/AccountKeyAddress.json
  @account-abstraction/contracts/core/EntryPoint.sol/EntryPoint.json
```

The quickstart's `src/config/contracts.ts` reads these JSON files to load ABIs when constructing `ethers.Contract` instances.

---

## What Happened

`npm install` fetched all Hardhat plugins and Solidity dependency packages. `npx hardhat compile` compiled all `.sol` files and wrote ABI + bytecode JSON to `artifacts/`. The compiled `Groth16Verifier` bytecode now embeds the verifying key from the circuit setup step.

---

## Next

[04-deploy-contracts.md](./04-deploy-contracts.md) — start a local Hardhat node and deploy all contracts.
