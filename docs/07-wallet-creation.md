# Create AA Wallet

## What

`npm run step:wallet` deploys an ERC-4337 account abstraction wallet (`ZkapAccount`) with two keys:

- **Master key** (`ZkOAuthRS256`): controlled by ZK proof of Google OAuth. Required for privileged operations like updating the TX key.
- **TX key** (`AddressKey`): a standard EOA signer used for everyday transactions.

The wallet address is computed deterministically before deployment (counterfactual address), funded with ETH, then deployed via the factory.

## Concepts

**Account Abstraction (ERC-4337)**
Instead of externally owned accounts (EOAs), ERC-4337 uses smart contract wallets. Transactions are submitted as `UserOperation` objects to an `EntryPoint` contract. The wallet's `validateUserOp()` runs on-chain to verify signatures before execution.

**Counterfactual address**
The wallet address is fully determined by `(salt, masterKey, txKey)` before deployment. You can send ETH to this address before calling `createAccount()`. This is how the wallet is pre-funded.

**Key encoding format**
Each key is ABI-encoded before being passed to the factory:

```
encodedKey = abi.encode(
  uint8 threshold,
  address[] logicList,    // logic contract addresses
  bytes[] initDataList,   // per-key init data
  uint8[] weightList      // signing weights
)
```

**ZkOAuth initData (double encoding)**
The ZkOAuth key's `initData` uses two levels of ABI encoding:

```
inner = abi.encode(uint256 n, uint256 k, uint256 hAudList, uint256[] anchor)
initData = abi.encode(bytes inner, address merkleTreeDirectory)
```

The inner encoding captures the ZK parameters; the outer encoding adds the Merkle tree directory address.

**AddressKey initData**
Simpler — just the signer address:

```
initData = abi.encode(address signer)
```

## Packages

- `ethers` — ABI encoding, wallet generation, provider
- `@baerae/zkap-zkp` — (used indirectly via key-encoding utilities)
- `@baerae/zkap-aa` — `ZkapCreator.deriveZkapAddress()` for the counterfactual address
- `ZkapAccountFactory.sol` — `createAccount(salt, masterKey, txKey)` deploys the wallet on-chain

## Prerequisites

- Configuration complete (see `docs/06-configuration.md`)
- `.zkap-hashes.json` and `.zkap-anchor.json` exist in project root
- `.env` contains `TX_SIGNER_PRIVATE_KEY`, `DEPLOYER_PRIVATE_KEY`, `RPC_URL`, `CHAIN_ID`, `ENTRY_POINT_ADDRESS`, `ZKAP_FACTORY_ADDRESS`, `MERKLE_TREE_ADDRESS`, `ZK_OAUTH_VERIFIER_ADDRESS`, and `ADDRESS_KEY_ADDRESS`
- Local Hardhat node running

## Instructions

Run the wallet creation script:

```bash
npm run step:wallet
```

The script executes five sub-steps:

### 1. Encode ZkOAuth master key

Reads `hAudList` from `.zkap-hashes.json`, `evaluations` from `.zkap-anchor.json`, and `n/k` from `repos/zkap-circuit-output/config.json`.

```
n=1, k=1, hAudList, anchor=evaluations, merkleTreeDirectory, zkOAuthVerifier
```

The default staged bundle is 1-of-1. If you stage or build a different shape, the script uses the values in `repos/zkap-circuit-output/config.json`. The anchor evaluations are passed as-is; the contract computes `hanchor` on-chain during `register()`.

### 2. Encode AddressKey TX key

Uses the address of the wallet from `TX_SIGNER_PRIVATE_KEY`. This is the EOA that signs everyday transactions.

### 3. Compute counterfactual address

Address derivation goes through the SDK's `ZkapCreator` rather than calling the factory directly. The salt is overridable via the `WALLET_SALT` environment variable (default `1`) so you can spin up a new wallet with a fresh `cachedRoots` snapshot after re-running `step:merkle`:

```typescript
const salt = BigInt(process.env.WALLET_SALT || "1");
const creator = new ZkapCreator({
  chainId: network.chainId,
  entryPoint: addresses.entryPoint,
  zkapFactory: addresses.zkapFactory,
  enUrl: network.rpcUrl,
  salt: ethers.zeroPadValue(ethers.toBeHex(salt), 32),
  encodedMasterKey,
  encodedTxKey,
});
const walletAddress = await creator.deriveZkapAddress();
```

The address is deterministic — the same inputs always produce the same address — which is why bumping `WALLET_SALT` is the standard way to redeploy after Google rotates its RSA keys.

### 4. Pre-fund the wallet

New smart contract wallets have zero balance. The **deployer/funder** sends 1 ETH to the counterfactual address:

```typescript
deployer.sendTransaction({ to: walletAddress, value: ethers.parseEther("1.0") })
```

> The script waits for this prefund transaction to confirm before reading the deployer's nonce for `createAccount()`. In production, this funder could be a relayer, paymaster flow, faucet, or user-selected funding account; it should not rely on a TX key that has not been created or registered yet.

### 5. Deploy via factory

```typescript
const nonce = await deployer.getNonce();
await factory.createAccount(salt, encodedMasterKey, encodedTxKey, { nonce });
```

An explicit `nonce` is read after the prefund transaction confirms, then passed to avoid racing with other deployer-initiated transactions. After it confirms, the script verifies that `provider.getCode(walletAddress) !== "0x"`.

Output saved to `.zkap-wallet.json`:

```json
{
  "walletAddress": "0xabc...",
  "salt": "1",
  "txSignerAddress": "0xdef...",
  "encodedMasterKey": "0x...",
  "encodedTxKey": "0x..."
}
```

## What Happened

- A `ZkapAccount` smart contract was deployed at the deterministic address.
- The master key (ZK-based) and TX key (EOA-based) are registered in the wallet.
- The wallet holds 1 ETH for gas.

## Test Transaction

Verify the wallet works by sending a test transaction using the AddressKey TX key:

```bash
npm run step:send-tx
```

This sends 0.01 ETH from the wallet to the deployer address as a UserOp.

**Signature format**: The TX key uses raw ECDSA via the SDK's `AddressKeySigner` (`signUserOpHash()`) — not `signMessage()`. The difference matters: `signMessage()` prepends an EIP-191 prefix (`\x19Ethereum Signed Message:\n32`), which would invalidate the signature. `AddressKeySigner` signs the UserOp hash directly with secp256k1, which is what the contract expects.

```typescript
// Correct: raw ECDSA via the SDK's AddressKeySigner (no EIP-191 prefix)
const signer = new AddressKeySigner([txSigner.privateKey]);
const sig = await signer.signUserOpHash(userOpHash);

// Wrong: adds EIP-191 prefix, breaks validation
const sig = await txSigner.signMessage(userOpHash);
```

On success:

```
  ✓ Transaction sent successfully!
    0.01 ETH sent from 0xabc... to 0xdef...
```

## Next

Proceed to [08-key-management.md](./08-key-management.md) — update the TX key using a ZK proof.
