# Key Management — Update TX Key via ZK Proof

## What

`npm run step:update-key` is the main demo of ZKAP. It replaces the wallet's TX key by proving, via a ZK proof, that you control the Google account registered as the master key — without revealing any credentials on-chain.

This is the defining capability of ZKAP: **cryptographic key recovery and management using ZK proofs of OAuth identity**.

## Concepts

**Why ZK for key management?**
In a standard EOA wallet, losing the private key means losing the wallet. ZKAP's master key is not a single private key — it is a ZK circuit that accepts a valid Google JWT as proof of identity. As long as you control the Google account, you can authorize privileged operations (like replacing a lost TX key), even if the TX key is gone.

**The ZK circuit proves:**
> "I possess a valid Google OAuth JWT with the correct `aud`/`iss`/`sub`, whose RSA signature is valid against a key in the Merkle tree, without revealing any of these values."

Specifically, the circuit verifies:
1. The JWT's RSA signature is valid.
2. The RSA signing key is a member of the on-chain Merkle tree (membership proof).
3. The `aud` claim hashes (via Poseidon) to the registered `hAudList`.
4. The `sub`/`iss`/`aud` tuple matches the registered anchor commitment.
5. The JWT's `nonce` field equals `Poseidon(userOpHash, random)`.

**Nonce binding and replay prevention**
The zkNonce ties the ZK proof to a specific UserOp. Without it, a proof generated for one operation could be replayed against a different operation.

Flow:
```
random        = 31 random bytes
zkNonce       = Poseidon(userOpHash, random)
JWT.nonce     = zkNonce          (set during OAuth login)
proof inputs  = { ..., hSignUserOp: userOpHash, random }
```

The circuit checks that `Poseidon(hSignUserOp, random) == JWT.nonce`. This means:
- The JWT must be obtained **after** the UserOp is built (the nonce is computed from the UserOp hash).
- A JWT obtained for a different operation's hash will fail circuit verification.
- A replayed UserOp will have a different hash (different nonce sequence number), invalidating the proof.

**Anchor split**
When reading the anchor from the contract via `getAnchor()`, the returned array is `[...evaluations, hanchor]`. For `prove()`, split it:
```typescript
const stored = await zkOAuthVerifier.getAnchor(0, walletAddress, 0);
const anchorEvals = stored.slice(0, -1);   // all but last
```

**Signature encoding**
The ZK signature has two layers of encoding:

```
// Inner: ZK proof data
zkSig = abi.encode(
  uint256[6] sharedInputs,
  uint256[]  jwtExpList,
  uint256[]  partialRhsList,
  uint256[8][] proofs
)

// Outer: UserOp signature wrapper
userOp.signature = abi.encode(
  uint8[] keyIndexList,   // [0] = master key
  bytes[] keySignatureList // [zkSig]
)
```

The number in `setSignature([…])` is the **index of the key within its key list**, not a master-vs-TX selector. The operation decides which list: key-management calls (`updateMasterKey`/`updateTxKey`/`updateKeys`) validate against the master keys; ordinary `execute` calls (send-tx) validate against the TX keys. Both flows here use `[0]` — the first key in the applicable list.

## Packages

- `@baerae/zkap-zkp` — `prove()`, `generateHash()`
- `ethers` — ABI encoding, random bytes, UserOp construction
- `EntryPoint.sol` — `getUserOpHash()`, `handleOps()`
- `ZkapAccount.sol` — `updateTxKey(bytes newEncodedTxKey)`
- `AccountKeyZkOAuthRS256Verifier.sol` — `getAnchor(purpose, account, keyId)`

## Prerequisites

- Wallet created (see `docs/07-wallet-creation.md`)
- `.zkap-wallet.json`, `.zkap-merkle.json`, `.zkap-hashes.json` exist in project root
- Google OAuth configured (see `docs/05-google-oauth-setup.md`)
- `.env` contains `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `MANIFEST_DIR` (path to the manifest-backed setup bundle)
- Circuit bundle staged or built (see `docs/02-circuit-setup.md`, `npm run download:artifacts`, or `npm run build:circuit`)
- 16 GB+ RAM available for proof generation
- Local Hardhat node running

## Instructions

```bash
npm run step:update-key
```

The script runs 8 sub-steps:

### 1. Build unsigned UserOp

Generates a new random EOA wallet to serve as the new TX signer, then constructs the UserOp via the SDK's `ZkapBuilder`. `setUpdateTxKeyCallData` wraps the `ZkapAccount.updateTxKey(...)` calldata internally and forces `signerKeyTypes` to `keyZkOAuthRS256` so `autoFillUserOp` estimates verification gas with the SDK's `ZK_OAUTH_RS256_KEY_VALIDATION_GAS` constant. After `autoFillUserOp`, the step overrides the gas fields because the SDK's estimate underfits the combined cost of Groth16 verification, Merkle membership check, and `ZkapAccount._validateSignature`:

```typescript
const newSignerWallet = ethers.Wallet.createRandom();
const builder = new ZkapBuilder({
  chainId: network.chainId,
  entryPoint: addresses.entryPoint,
  enUrl: network.rpcUrl,
});
builder.setSender(walletAddress).setUpdateTxKeyCallData(newEncodedTxKey);
await builder.autoFillUserOp(); // nonce + baseline gas

// Override with generous limits for the ZkOAuth path.
builder.setVerificationGasLimit(ethers.toBeHex(3_000_000n));
builder.setCallGasLimit(ethers.toBeHex(3_000_000n));
builder.setPreVerificationGas(ethers.toBeHex(100_000n));
builder.setMaxFeePerGas(ethers.toBeHex(20_000_000_000n)); // 20 gwei
builder.setMaxPriorityFeePerGas(ethers.toBeHex(1_000_000_000n)); // 1 gwei
```

> Why the hand-tuned override? Without it, `handleOps` either reverts with `AA40 over verificationGasLimit` or `AA13 initCode failed or OOG` — the SDK's default estimate is sized for AddressKey (ECDSA) validation, not Groth16 pairing checks.

### 2. Compute UserOp hash

```typescript
const userOpHash = builder.getUserOpHash();
```

This hash uniquely identifies the UserOp. It is the commitment the ZK proof is bound to.

### 3. Generate zkNonce

```typescript
const random = ethers.hexlify(ethers.randomBytes(31)); // 31 bytes = 248 bits
const zkNonce = await generateHash([userOpHash, random]);    // Poseidon hash
```

The zkNonce will be embedded in the JWT as the `nonce` claim.

### 4. OAuth login with nonce

A local Express server starts on port 3002 and prints a Google OAuth URL. Open that URL in your browser and log in with the Google account you added as a test user. Google issues a JWT with `nonce = zkNonce`.

```
  Please log in with Google in your browser.
  → JWT obtained (sub: 1234567890)
```

> The browser window must complete the OAuth redirect to `http://localhost:3002/callback`. Do not close it early.

### 5. Read anchor from contract

```typescript
const stored = await zkOAuthVerifier.getAnchor(0, walletAddress, 0);
// purpose 0 = Master key, keyId 0 = first master key slot
const anchorEvals = stored.slice(0, -1);
```

### 6. Generate ZK proof (~40 seconds)

```typescript
const k = CIRCUIT_CONFIG.k;
const proofOutput = await prove(CIRCUIT_CONFIG, {
  manifestDir,                      // path to manifest.json/pk.bin/vk.bin/pvk.bin/...
  credentials: Array.from({ length: k }, () => ({
    jwt,
    rsaModulusB64: rsaModB64,       // standard base64 (convert from Google's base64url)
    merklePath,
    merkleLeafIdx: Number(leafIndex),
  })),
  merkleRoot: root,
  anchor: anchorEvals,
  hSignUserOp: userOpHash,
  random,
});
```

This is computationally intensive (Groth16 proof generation). Expect 30–60 seconds.

### 7. Encode ZK signature

The ZK proof output is ABI-encoded into the shape the on-chain `AccountKeyZkOAuthRS256Verifier` expects, then handed to the builder via `setSignature([0], [zkSig])` (key index `0` is the master-key slot):

```typescript
const zkSig = ethers.AbiCoder.defaultAbiCoder().encode(
  ["uint256[6]", "uint256[]", "uint256[]", "uint256[8][]"],
  [proofOutput.sharedInputs, proofOutput.jwtExpList, proofOutput.partialRhsList, proofOutput.proofs]
);
builder.setSignature([0], [zkSig]);
```

### 8. Submit UserOp

```typescript
const receipt = await submitPackedUserOp(
  entryPoint,
  builder.getPackedUserOp(),
  deployer.address,
);
```

`submitPackedUserOp` calls `EntryPoint.handleOps()` directly (no external bundler in the quickstart). The EntryPoint runs `validateUserOp()` on the wallet, which delegates to the on-chain Groth16 verifier. If the proof checks out, `updateTxKey()` executes.

On success:

```
  ✓ TX Key updated successfully via ZK proof!
    Old TX signer: 0xabc...
    New TX signer: 0xdef...
```

## What Happened

- A new TX key was authorized by proving control of the Google account — no master private key was ever exposed.
- The ZK proof verified on-chain that the JWT was:
  - Signed by a Google RSA key in the Merkle tree
  - Issued for the registered audience (`hAudList`)
  - Bound to this specific UserOp (via zkNonce)
  - From the identity registered in the anchor commitment
- The old TX key is revoked; the wallet now uses the new signer.

## Next

If anything went wrong, see [09-troubleshooting.md](./09-troubleshooting.md).

To reset and run from scratch, delete `.zkap-*.json` files and start from `npm run step:hashes`.
