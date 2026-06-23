# Deploy Contracts

Start a local Hardhat node and deploy all ZKAP contracts to it.

---

## What This Step Does

Starts a local EVM node (Hardhat, chainId 8216) and deploys the full ZKAP contract stack in dependency order. After deployment, all contract addresses are written to the `.env` file at the project root for use by subsequent steps.

---

## Concepts

### Packages Used

- **`baerae-zkap/zkap-contracts`** ([https://github.com/baerae-zkap/zkap-contracts](https://github.com/baerae-zkap/zkap-contracts)): Hardhat project that contains the contracts and the deployment script.
- **Hardhat**: EVM development toolchain. Provides the local node and `ethers.getContractFactory()` with library linking.
- **`@account-abstraction/contracts`**: Provides the `EntryPoint` contract (ERC-4337 singleton).

### Prerequisites

- `repos/zkap-contracts/artifacts/` populated — run [03-contracts-setup.md](./03-contracts-setup.md) first.
- Node.js >= 18, npm.

---

## Instructions

### 1. Start the Local Node

Open a **separate terminal** and run:

```bash
npm run node:start
```

This runs `scripts/04-start-local-node.sh`, which executes `npx hardhat node` inside `repos/zkap-contracts/`. Keep this terminal open for the duration of the quickstart.

The node runs at:

```
http://localhost:8545
Chain ID: 8216
20 accounts pre-funded with 10000 ETH each
```

If port 8545 is already in use, the script reports that a node may already be running, prints a kill-command hint, and exits without error. To stop an existing node:

```bash
kill $(lsof -t -i:8545)
```

### 2. Deploy Contracts

In your original terminal:

```bash
npm run deploy
```

This runs `scripts/05-deploy-contracts.sh`, which:

1. Confirms `repos/zkap-contracts/artifacts/` exists.
2. Confirms `localhost:8545` is reachable.
3. Copies `src/deploy/deploy-all.ts` to `repos/zkap-contracts/scripts/deploy-quickstart.ts` (if not already present).
4. Runs: `npx hardhat run scripts/deploy-quickstart.ts --network localhost`

---

## Deployment Order

The script deploys 7 contracts in this order, respecting library dependencies:

### [1/7] EntryPoint

```
ethers.getContractFactory("EntryPoint")
```

The ERC-4337 singleton entry point from `@account-abstraction/contracts`. All `ZkapAccount` wallets reference this single address. There is only ever one `EntryPoint` per network.

### [2/7] PoseidonHashLib

```
ethers.deployContract("PoseidonHashLib")
```

A Solidity library that implements Poseidon hashing. Deployed as a standalone contract. Referenced as a linked library by `PoseidonMerkleTreeDirectory` and `AccountKeyZkOAuthRS256Verifier`.

### [3/7] Groth16Verifier

```
ethers.deployContract("contracts/Utils/Groth16Verifier.sol:Groth16Verifier")
```

A Solidity library that implements Groth16 proof verification. The full artifact path (`contracts/Utils/Groth16Verifier.sol:Groth16Verifier`) is required because Hardhat cannot resolve it by name alone — there may be multiple `Groth16Verifier` definitions in different scopes. This contract embeds the verifying key generated during [circuit setup](./02-circuit-setup.md).

### [4/7] PoseidonMerkleTreeDirectory

```
ethers.getContractFactory("PoseidonMerkleTreeDirectory", {
  libraries: { PoseidonHashLib: PoseidonHashLib.target }
})
const depth = config.tree_height + 1;   // loaded from repos/zkap-circuit-output/config.json
merkleTree = await Factory.deploy(depth)
```

The on-chain Merkle tree for trusted issuer leaf hashes. `src/deploy/deploy-all.ts` reads `tree_height` from `repos/zkap-circuit-output/config.json` (the staged bundle) and passes `tree_height + 1` as the constructor argument. Internally the contract calls `__BaseMerkleTree_init(depth − 1)`, so the actual Merkle path length is `tree_height` — matching the SDK's `treeHeight` in `CircuitConfig`. For the default 1-of-1 config this resolves to `depth = 16`, path length `15`.

Linked with `PoseidonHashLib`. See [docs/06-configuration.md](./06-configuration.md#tree-height-mapping) for the full rationale behind the +1.

### [5/7] AccountKeyZkOAuthRS256Verifier

```
ethers.getContractFactory("AccountKeyZkOAuthRS256Verifier", {
  libraries: {
    Groth16Verifier: Groth16Verifier.target,
    PoseidonHashLib: PoseidonHashLib.target,
  }
})
```

The ZK proof verifier for the master key slot. Linked with both `Groth16Verifier` and `PoseidonHashLib`. When a `ZkapAccount` validates a ZkOAuth-signed `UserOperation`, it calls this contract, which in turn calls `Groth16Verifier.verify()` and checks the Merkle membership proof.

### [6/7] AccountKeyAddress

```
ethers.deployContract("AccountKeyAddress")
```

The ECDSA verifier for the TX key slot. No library linking required.

### [7/7] ZkapAccountFactory

```
ethers.getContractFactory("ZkapAccountFactory")
factory = await Factory.deploy(entryPoint.target)
```

The wallet factory. Receives the `EntryPoint` address at construction time. Uses `CREATE2` to deploy `ZkapAccount` instances with deterministic addresses.

---

## Output

After deployment, the script prints all addresses and writes them to `.env`:

```
  ✓ All contracts deployed:
    ENTRY_POINT_ADDRESS=0x...
    ZKAP_FACTORY_ADDRESS=0x...
    MERKLE_TREE_ADDRESS=0x...
    ZK_OAUTH_VERIFIER_ADDRESS=0x...
    ADDRESS_KEY_ADDRESS=0x...

  → Addresses written to /path/to/zkap-zkp-quickstart/.env
```

The `.env` file is updated in-place: existing keys are replaced, new keys are appended. Subsequent steps load these addresses via `src/config/env.ts` using `loadContractAddresses()`.

---

## Library Linking Explained

Solidity library linking is a two-step process:

1. **Compile time**: Hardhat leaves placeholder bytes in the bytecode of any contract that uses an external library.
2. **Deploy time**: `ethers.getContractFactory("...", { libraries: { LibraryName: address } })` replaces the placeholders with the actual deployed library address before submitting the deployment transaction.

This means a contract like `AccountKeyZkOAuthRS256Verifier` cannot be deployed before its dependencies (`Groth16Verifier`, `PoseidonHashLib`) because their addresses are baked into its bytecode at deployment. The deployment order above respects all these dependencies.

---

## What Happened

A local Hardhat EVM network started on `localhost:8545` with chainId 8216. Seven contracts were deployed in dependency order. Their addresses were saved to `.env`. The local network's state is held in memory — stopping the Hardhat node resets all state. Re-running `npm run deploy` with the node running redeploys fresh contracts and updates `.env`.

---

## Next

With contracts deployed, the next steps use `@baerae/zkap-zkp` to:

1. Generate hashes: `npm run step:hashes`
2. Insert a leaf into the Merkle tree: `npm run step:merkle`
3. Generate an anchor: `npm run step:anchor`
4. Create a wallet: `npm run step:wallet`
5. Send a transaction: `npm run step:send-tx`
6. Get an OAuth token: `npm run step:oauth`
7. Update the TX key via ZK proof: `npm run step:update-key`

See [00-overview.md](./00-overview.md) for the full architecture picture.
