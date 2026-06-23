# ZKAP Open Source Ecosystem Guide

> Zero-Knowledge Authentication Protocol — Privacy-preserving on-chain authentication via social login

---

## 1. Introduction

### What is ZKAP?

ZKAP (Zero-Knowledge Authentication Protocol) enables **blockchain wallet management through Google, Kakao, and other OAuth social logins**, verified on-chain using **zero-knowledge proofs (ZK proofs)**.

The problem with traditional blockchain wallets:
- Losing your seed phrase means permanently losing your assets
- Private key management is too complex for everyday users

ZKAP's approach:
- **Create and recover** wallets using Google login
- Verify OAuth JWT token validity **on-chain via zero-knowledge proofs**
- User's email, name, and other personal data are **never exposed on-chain**

### Core Technology Stack

| Technology | Role |
|-----------|------|
| **ERC-4337 Account Abstraction** | Smart contract wallets (programmable accounts instead of EOAs) |
| **Groth16 ZK-SNARK** | Zero-knowledge proofs for privacy-preserving OAuth JWT verification |
| **BN254 Curve** | Elliptic curve for ZK proofs (supported by EVM precompiles) |
| **Poseidon Hash** | ZK-friendly hash function (efficient inside circuits) |

### Dual-Key System

Every ZKAP wallet has two types of keys:

```
┌──────────────────────────────────────────┐
│              ZkapAccount                 │
│                                          │
│  ┌─────────────────┐  ┌───────────────┐  │
│  │   Master Key    │  │    TX Key     │  │
│  │  (ZkOAuth)      │  │ (AddressKey)  │  │
│  │                 │  │               │  │
│  │ - Recovery      │  │ - ETH sends   │  │
│  │ - Key updates   │  │ - NFT txns    │  │
│  │ - Upgrades      │  │ - DeFi calls  │  │
│  │                 │  │               │  │
│  │ ZK proof req'd  │  │ ECDSA sig     │  │
│  └─────────────────┘  └───────────────┘  │
└──────────────────────────────────────────┘
```

- **Master Key (ZkOAuth RS256)**: Signed via Google OAuth ZK proof. Used for account ownership, key updates, and recovery.
- **TX Key (AddressKey)**: Standard ECDSA signature. Used for everyday transactions.

---

## 2. Open Source Repositories

| Repository | URL | Description | Technology |
|-----------|-----|-------------|-----------|
| **zkap-circuit** | [snp-labs/zkap-circuit](https://github.com/snp-labs/zkap-circuit) | ZK circuit source code | Rust, arkworks, Groth16, BN254 |
| **zkap-contracts** | [baerae-zkap/zkap-contracts](https://github.com/baerae-zkap/zkap-contracts) | Smart contracts | Solidity 0.8.34, Hardhat, ERC-4337 |
| **zkap-zkp-quickstart** | [baerae-zkap/zkap-zkp-quickstart](https://github.com/baerae-zkap/zkap-zkp-quickstart) | End-to-end guide | TypeScript, Shell scripts |

### 2.1 snp-labs/zkap-circuit

The Groth16 circuit that verifies OAuth JWT RSA-2048 signatures in zero knowledge.

**Structure:**
```
zkap-circuit/
├── crates/
│   ├── circuit/     # R1CS circuit definition (constraint system)
│   ├── gadget/      # arkworks gadgets (RSA, Poseidon, Merkle, etc.)
│   ├── service/     # Proof generation/verification service logic
│   ├── cli/         # CLI binaries (generate_setup, generate_hash)
│   └── ark-utils/   # arkworks utilities
├── Cargo.toml       # Rust workspace
└── example.json     # Circuit parameter example
```

**CLI Binaries:**

| Binary | Command | Description |
|--------|---------|-------------|
| `generate_setup` | `cargo run -p zkap-cli --release --bin generate_setup -- --output <dir> --config <json> --circuit-id <id> --witness-gen-wasm <wasm>` | Generates the manifest-backed CRS bundle (`pk.bin`, `vk.bin`, `pvk.bin`) + `witness_gen.wasm` (plain file, not a signed manifest artifact) + Groth16Verifier.sol |
| `generate_witness_gen_sidecar` | `cargo run -p zkap-cli --release --bin generate_witness_gen_sidecar -- --witness-gen-wasm <wasm> --version <v> --bundle <bundleDir> --circuit-id <id> --output <bundleDir>/witness_gen.json` | Generates the `witness_gen.json` sidecar for `witness_gen.wasm` (sha256 + compatible_ar1cs_blake3 + version) |
| `generate_hash` | `cargo run -p zkap-cli --release --bin generate_hash -- --config <json> aud --values "..."` | Generates audience/leaf hashes |

**Circuit Parameters (runtime single source of truth: `repos/zkap-circuit-output/config.json`):**
```json
{
  "n": 1,                        // Number of credential slots
  "k": 1,                        // Threshold (k-of-n)
  "tree_height": 15,             // SDK Merkle path length (contract depth = tree_height + 1 = 16)
  "max_jwt_b64_len": 1024,       // Max JWT length
  "max_payload_b64_len": 896,    // Max JWT payload length
  "max_aud_len": 155,            // Max aud claim length
  "max_exp_len": 20,             // Max exp claim length
  "max_iss_len": 93,             // Max iss claim length
  "max_nonce_len": 93,           // Max nonce claim length
  "max_sub_len": 93,             // Max sub claim length
  "num_audience_limit": 5,       // Max allowed audiences
  "claims": ["aud", "exp", "iss", "nonce", "sub"],
  "forbidden_string": "forbidden"
}
```

- **n=1, k=1** (1-of-1): 1 OAuth slot and 1 valid proof required
- If you stage a different circuit shape, the quickstart reads `n/k` from the staged `repos/zkap-circuit-output/config.json`

### 2.2 baerae-zkap/zkap-contracts

ERC-4337 Account Abstraction wallet + ZK proof verification smart contracts.

**Key Contracts:**

| Contract | File | Role |
|----------|------|------|
| **ZkapAccount** | `ZkapAccount.sol` | Dual-key AA wallet. initialize(), execute(), updateTxKey(), updateMasterKey() |
| **ZkapAccountFactory** | `ZkapAccountFactory.sol` | CREATE2 deterministic wallet deployment. createAccount(salt, masterKey, txKey) |
| **AccountKeyZkOAuthRS256Verifier** | `AccountKeyZkOAuthRS256Verifier.sol` | On-chain ZK proof verification. Groth16 pairing check |
| **AccountKeyAddress** | `AccountKeyAddress.sol` | ECDSA signature verification. Standard EOA address |
| **PoseidonMerkleTreeDirectory** | `PoseidonMerkleTreeDirectory.sol` | On-chain Poseidon Merkle tree. Manages OAuth provider RSA keys |
| **Groth16Verifier** | `Groth16Verifier.sol` | Groth16 proof verification library (generated during circuit build) |
| **PoseidonHashLib** | `PoseidonHash.sol` | Poseidon hash library |
| **ZkapPaymaster** | `ZkapPaymaster.sol` | ERC-4337 gas sponsorship |
| **ZkapTimelockController** | `ZkapTimelockController.sol` | Merkle tree update timelock governance |

**Library Linking at Deployment:**
```
AccountKeyZkOAuthRS256Verifier ─→ Groth16Verifier (proof verification)
                                ─→ PoseidonHashLib (hash computation)
PoseidonMerkleTreeDirectory    ─→ PoseidonHashLib (tree hashing)
```

**Singleton Pattern:** Key contracts (AccountKeyAddress, AccountKeyZkOAuthRS256Verifier) are deployed once and shared by all wallets. Each wallet's key data is stored independently in the logic contract's mappings.

### 2.3 baerae-zkap/zkap-zkp-quickstart

A complete quickstart guide covering every step from circuit build to ZK proof verification.

**Structure:**
```
zkap-zkp-quickstart/
├── scripts/          # Shell scripts (setup, build, deploy automation)
├── src/
│   ├── config/       # Circuit config, contract addresses, env vars
│   ├── deploy/       # Deployment script (Hardhat run)
│   ├── oauth/        # Google OAuth callback server
│   ├── steps/        # Step-by-step execution scripts (01–07)
│   └── utils/        # Key encoding, UserOp builder
└── docs/             # Step-by-step documentation (00–09)
```

---

## 3. NPM Packages

| Package | Version | Description | Platform |
|---------|---------|-------------|----------|
| **@baerae/zkap-zkp** | 0.1.8 | ZK proof generation SDK (facade) | macOS, Linux x86_64 |
| **@baerae/zkap-zkp-node** | 0.1.8 | Node.js native bindings for `@baerae/zkap-zkp` — install alongside it for Node environments (React Native uses its own RN bindings package) | macOS, Linux x86_64 |
| **@baerae/zkap-aa** | 0.1.4 | Account Abstraction SDK | All platforms |

### 3.1 @baerae/zkap-zkp

ZK proof SDK written in Rust with NAPI native bindings for Node.js.

> **Windows is NOT supported.** Only macOS (Intel/Apple Silicon) and Linux x86_64.

**Core Functions:**

| Function | Input | Output | Description |
|----------|-------|--------|-------------|
| `generateHash(messages)` | `string[]` | `Promise<string>` | Poseidon hash computation |
| `generateAnchor(config, secrets)` | `CircuitConfig, Secret[]` | `Promise<{ evaluations: string[] }>` | Anchor polynomial evaluations |
| `generateAudHash(config, audList)` | `CircuitConfig, string[]` | `Promise<{ audHashes: string[], hAudList: string }>` | Audience hash + combined hash |
| `generateLeafHash(config, iss, pkB64)` | `CircuitConfig, string, string` | `Promise<string>` | Merkle tree leaf hash |
| `prove(config, request)` | `CircuitConfig, ProofRequest` | `Promise<ProofOutput>` | Groth16 proof generation (~40s) |

**ProofRequest Structure:**
```typescript
interface ProofRequest {
  manifestDir: string;         // Path to manifest-backed setup bundle
  credentials: Array<{
    jwt: string;
    rsaModulusB64: string;
    merklePath: string[];
    merkleLeafIdx: number;
  }>;
  merkleRoot: string;          // Merkle root
  anchor: string[];            // Anchor evaluations (without hanchor)
  hSignUserOp: string;         // UserOp hash
  random: string;              // 31-byte random blinding
}
```

**ProofOutput Structure:**
```typescript
interface ProofOutput {
  proofs: string[][];          // Groth16 proofs [ax, ay, bx_c1, bx_c0, by_c1, by_c0, cx, cy]
  sharedInputs: string[];     // Shared public inputs [hanchor, h_ctx, root, h_sign_userop, lhs, h_aud_list]
  jwtExpList: string[];        // JWT expiry times (per-proof)
  partialRhsList: string[];   // Partial RHS values (per-proof)
}
```

### 3.2 @baerae/zkap-aa

Account Abstraction SDK providing contract ABIs, key builders, and signer utilities.

**Key Exports:**
- `AccountKeyBuilder`: Key encoding builder
- `PrimitiveAccountKeyTypes`: Key type constants (keyAddress, keyZkOAuthRS256, etc.)
- `ZkapBuilder`: UserOp builder
- `PasskeySigner`, `ZkOAuthSigner`: Signing utilities
- Contract ABIs: `ZkapAccountABI`, `ZkapAccountFactoryABI`, `EntryPointABI`

---

## 4. Complete A-Z Guide

### Architecture Flow

```
[User]
   │
   ▼
[Google OAuth Login] ──→ JWT (id_token + nonce)
   │
   ▼
[ZK Proof Generation] ◄── manifest-backed bundle
   │  prove(config, { manifestDir, credentials, merkleRoot, anchor, ... })
   │  ~40 seconds
   ▼
[Groth16 Proof] ──→ sharedInputs + proofs
   │
   ▼
[UserOp Signing] ──→ abi.encode(keyIndex, zkSignature)
   │
   ▼
[EntryPoint.handleOps()] ──→ ZkapAccount._validateSignature()
   │                              │
   │                              ▼
   │                    [AccountKeyZkOAuthRS256Verifier.validate()]
   │                              │
   │                              ▼
   │                    [Groth16Verifier._verify(inputs, proof)]
   │                              │
   │                              ▼
   │                    [EVM Precompile: ALT_BN128_PAIRING]
   │
   ▼
[Transaction Executed] ✓
```

---

### Step 0: Prerequisites

**Platform Requirements:**
- macOS (Intel x86_64 or Apple Silicon arm64)
- Linux x86_64 (GNU or musl)
- **Windows is NOT supported** (`@baerae/zkap-zkp` native bindings unavailable)

**Required Tools:**
```bash
node --version    # >= 18.0.0
npm --version     # >= 8.0.0
git --version     # any version
```

**For Circuit Source Build (optional):**
```bash
rustc --version   # stable
cargo --version
# 16GB+ RAM, ~60 min build time
```

---

### Step 1: Circuit Build

Build the ZK circuit to produce the manifest-backed setup bundle and on-chain verifier contract (Groth16Verifier.sol).

```bash
# 1. Clone the circuit repo
git clone https://github.com/snp-labs/zkap-circuit
cd zkap-circuit

# 2. Generate setup bundle (proving key + verification keys + Solidity verifier)
mkdir -p ../zkap-circuit-output
cargo run -p zkap-cli --release \
  --bin generate_setup \
  -- --output ../zkap-circuit-output --config ./configs/release/1-of-1.json \
     --circuit-id zkap-quickstart --witness-gen-wasm stage-wasm/witness_gen.wasm
# --witness-gen-wasm writes witness_gen.wasm as a plain file (not a signed manifest artifact).
# You can pass 3-of-3.json or any custom config file to --config.

# Generate the witness_gen.json sidecar (sha256 + compatible_ar1cs_blake3 + version)
cargo run -p zkap-cli --release \
  --bin generate_witness_gen_sidecar \
  -- --witness-gen-wasm ../zkap-circuit-output/witness_gen.wasm \
     --version <version> --bundle ../zkap-circuit-output \
     --circuit-id zkap-quickstart --output ../zkap-circuit-output/witness_gen.json
```

**Outputs:**

| File | Size | Purpose |
|------|------|---------|
| `manifest.json` | small | Manifest describing the setup bundle and source circuit commit |
| `pk.bin` | large | Proving key — used by prove() off-chain |
| `vk.bin` | small | Verifying key |
| `pvk.bin` | small | Prepared verifying key (optimized) |
| `witness_gen.wasm` | medium | Witness generator — a plain, separately-distributed file (not a signed manifest artifact); verified via `witness_gen.json` sidecar before proving |
| `witness_gen.json` | small | Sidecar for `witness_gen.wasm`: `{ "version", "sha256", "compatible_ar1cs_blake3", "circuit_id" }`. Verified fail-closed before proving. |
| `Groth16Verifier.sol` | ~8KB | On-chain Groth16 proof verification Solidity library |

> **Critical:** the manifest-backed CRS bundle (`manifest.json`, `pk.bin`, `vk.bin`, `pvk.bin`) and `Groth16Verifier.sol` MUST come from the **same trusted setup**. Mixing files from different builds will cause all proofs to fail verification. `witness_gen.wasm` ships independently of the signed bundle and is verified separately via its `witness_gen.json` sidecar (`sha256` + `compatible_ar1cs_blake3`).

---

### Step 2: Contract Setup

```bash
# 1. Clone the contracts repo
git clone https://github.com/baerae-zkap/zkap-contracts
cd zkap-contracts

# 2. Replace Groth16Verifier.sol with circuit build output
cp ../zkap-circuit-output/Groth16Verifier.sol contracts/Utils/Groth16Verifier.sol

# 3. Install dependencies and compile
npm install
npx hardhat compile
```

> `hardhat.config.ts` uses `process.env` with fallback defaults. No `npx hardhat vars set` required.

---

### Step 3: Contract Deployment

**Start Local Hardhat Node:**
```bash
npx hardhat node
# chainId: 8216, 20 accounts with 10000 ETH each
```

**Deployment Order:**

```
1. EntryPoint                    ← ERC-4337 singleton
2. PoseidonHashLib               ← Poseidon hash library
3. Groth16Verifier               ← Proof verification library (full path required)
4. PoseidonMerkleTreeDirectory   ← Merkle tree (linked w/ PoseidonHashLib, depth=16)
5. AccountKeyZkOAuthRS256Verifier ← ZK verifier (linked w/ Groth16Verifier + PoseidonHashLib)
6. AccountKeyAddress             ← ECDSA verifier
7. ZkapAccountFactory            ← Wallet factory (EntryPoint address)
```

**Library Linking Example:**
```typescript
import { ethers } from "hardhat";

const PoseidonHashLib = await ethers.deployContract("PoseidonHashLib");
const Groth16Verifier = await ethers.deployContract(
  "contracts/Utils/Groth16Verifier.sol:Groth16Verifier"  // full path required
);

// PoseidonMerkleTreeDirectory requires PoseidonHashLib linking
const MerkleTreeFactory = await ethers.getContractFactory(
  "PoseidonMerkleTreeDirectory",
  { libraries: { PoseidonHashLib: PoseidonHashLib.target } }
);
const merkleTree = await MerkleTreeFactory.deploy(16);  // depth = tree_height + 1

// AccountKeyZkOAuthRS256Verifier requires both libraries
const ZkVerifierFactory = await ethers.getContractFactory(
  "AccountKeyZkOAuthRS256Verifier",
  { libraries: {
      Groth16Verifier: Groth16Verifier.target,
      PoseidonHashLib: PoseidonHashLib.target
  }}
);
const zkVerifier = await ZkVerifierFactory.deploy();
```

---

### Step 4: Google OAuth Configuration

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Create a new project (or select existing)
3. **APIs & Services → OAuth consent screen**
   - Type: External
   - App name, support email
   - Add scopes: `openid`, `email`, `profile`
   - Add your email as a test user
4. **Credentials → Create OAuth 2.0 Client ID**
   - Type: Web application
   - Authorized redirect URI: `http://localhost:3002/callback`
5. Copy **Client ID** and **Client Secret**

> **Key concept:** Client ID = JWT's `aud` claim. This value is Poseidon-hashed via `generateAudHash()` to produce `hAudList`. During on-chain verification, the proof's `h_aud_list` must match the registered `hAudList`.

---

### Step 5: Hash Generation + Merkle Tree Setup

**5.1 Audience Hash:**
```typescript
import { generateAudHash } from "@baerae/zkap-zkp";

// Pass raw values. Do not add JSON-style double quotes yourself.
const { audHashes, hAudList } = await generateAudHash(config, ["<CLIENT_ID>"]);
```

**5.2 Merkle Tree Leaf Insertion:**
```typescript
// leafHash = Poseidon(padded_iss + formatted_rsaN)
const leafHash = await generateLeafHash(config, "https://accounts.google.com", rsaModulusBase64);

// pubkeyHash uses SHA256 (NOT Poseidon!)
const pubkeyHash = ethers.sha256(ethers.toUtf8Bytes(rsaModulusHex));

// Insert into Merkle tree (onlyOwner)
await merkleTree.insertCm(leafHash, pubkeyHash);

// Query Merkle path
const leafIndex = await merkleTree.getLeafIndex(leafHash);
const root = await merkleTree.getRoot();
const merklePath = await merkleTree.getMerklePath(leafIndex);
```

---

### Step 6: Anchor Generation

The anchor cryptographically binds the user's OAuth identity (sub, iss, aud) to the wallet via polynomial evaluations.

```typescript
import { generateAnchor } from "@baerae/zkap-zkp";

// Pass raw claim values. Do not add JSON-style double quotes yourself.
const secret = {
  sub: "user_google_sub",
  iss: "https://accounts.google.com",
  aud: "client_id"
};

// Need n secrets (default quickstart bundle is 1-of-1)
const secrets = Array(config.n).fill(secret);
const { evaluations } = await generateAnchor(config, secrets);
```

> **On-chain hanchor computation:** The contract's `register()` function receives the anchor array and computes `hanchor` on-chain via Poseidon hash chain. You do not need to pass hanchor separately for registration.

---

### Step 7: Wallet Creation

**Key Encoding (raw ABI):**
```typescript
const abiCoder = ethers.AbiCoder.defaultAbiCoder();

// ZkOAuth Master Key
const innerEncoded = abiCoder.encode(
  ["uint256", "uint256", "uint256", "uint256[]"],
  [6, 3, hAudList, anchorEvaluations]
);
const masterInitData = abiCoder.encode(
  ["bytes", "address"],
  [innerEncoded, merkleTreeAddress]
);
const encodedMasterKey = abiCoder.encode(
  ["uint8", "address[]", "bytes[]", "uint8[]"],
  [1, [zkVerifierAddress], [masterInitData], [1]]
);

// AddressKey TX Key
const txInitData = abiCoder.encode(["address"], [txSignerAddress]);
const encodedTxKey = abiCoder.encode(
  ["uint8", "address[]", "bytes[]", "uint8[]"],
  [1, [addressKeyAddress], [txInitData], [1]]
);

// Create wallet (3 arguments)
const walletAddr = await factory.calcAccountAddress(salt, encodedMasterKey, encodedTxKey);
await deployer.sendTransaction({ to: walletAddr, value: ethers.parseEther("1.0") });
const nonce = await deployer.getNonce();
await factory.createAccount(salt, encodedMasterKey, encodedTxKey, { nonce });
```

---

### Step 8: Sending Transactions (TX Key)

```typescript
const callData = zkapAccount.interface.encodeFunctionData("execute", [to, value, "0x"]);

const userOpHash = await entryPoint.getUserOpHash(packedUserOp);

// ECDSA signing: use signingKey.sign() — NOT signMessage()!
const sig = ethers.Signature.from(txSigner.signingKey.sign(ethers.getBytes(userOpHash)));

userOp.signature = abiCoder.encode(
  ["uint8[]", "bytes[]"],
  [[0], [sig.serialized]]  // keyIndex=0 (first TX key)
);

await entryPoint.handleOps([packedUserOp], beneficiary);
```

> **Important:** `signMessage()` adds the EIP-191 prefix which causes signature verification to fail. Always use `signingKey.sign()`.

---

### Step 9: TX Key Update (Master Key + ZK Proof)

**This is the core ZKAP demo.**

```
1. Build updateTxKey UserOp (unsigned)
        ↓
2. Compute UserOp hash
        ↓
3. Generate random (31 bytes)
        ↓
4. Compute zkNonce = Poseidon(userOpHash, random)
        ↓
5. Google OAuth login (with nonce=zkNonce)
        ↓
6. Obtain JWT token (nonce claim matches zkNonce)
        ↓
7. Read anchor from contract → split anchorEvals + hanchor
        ↓
8. Call prove(config, request) (~40s) → Groth16 proof
        ↓
9. Encode ZK signature + sign UserOp
        ↓
10. EntryPoint.handleOps() → on-chain verification → execution
```

**Why Nonce Binding Matters:**

The JWT nonce = `Poseidon(userOpHash, random)`, which means the proof is **valid only for this specific UserOp**. The same JWT cannot be used to generate a proof for a different transaction, **preventing replay attacks**.

**What the ZK Circuit Proves:**

> "I possess a valid Google OAuth JWT, and the JWT's RSA signature verifies against a public key registered in the Merkle tree. However, the JWT itself, my email, name, and other personal data are never revealed."

---

## 5. Technical Deep Dive

### Groth16 ZK-SNARK
- **Curve:** BN254 (alt_bn128)
- **EVM Support:** precompile 0x06 (EC_ADD), 0x07 (EC_MUL), 0x08 (PAIRING)
- **Proof Size:** Fixed 256 bytes (8 x uint256)
- **Verification Cost:** ~300K gas (varies by chain)
- **Trusted Setup:** Required once per circuit (produces the manifest-backed setup bundle)

### Poseidon Hash
- ZK-friendly hash function, efficient inside circuits
- ~100x fewer constraints than SHA256 inside a circuit
- Used for Merkle tree, anchor, and nonce computation

### ERC-4337 Account Abstraction
- **EntryPoint:** Singleton contract processing all UserOps
- **UserOp:** Packet containing user intent (sender, callData, signature, etc.)
- **Paymaster:** Gas sponsorship (users can transact without ETH)
- **Factory:** Deploys wallets on first UserOp (counterfactual addresses)

---

## 6. treeHeight Mapping

The `treeHeight` value is expressed differently across circuit, SDK, and contract:

| Context | Value | Explanation |
|---------|-------|-------------|
| `config.json` `tree_height` (staged bundle) | 15 | SDK Merkle path length — single source of truth (`repos/zkap-circuit-output/config.json`) |
| SDK `JsCircuitConfig.treeHeight` | 15 | Loaded directly from `tree_height` (see `src/config/circuit.ts`) |
| Contract `constructor(depth)` | 16 | `tree_height + 1`, derived in `src/deploy/deploy-all.ts`. Contract internally calls `__BaseMerkleTree_init(depth - 1)` |
| Merkle path length | 15 | Equal to `tree_height` (= `depth - 1`) |

---

## 7. FAQ / Troubleshooting

**Q: Does it work on Windows?**
A: No. `@baerae/zkap-zkp` native bindings only support macOS and Linux.

**Q: How long does the circuit build take?**
A: For the default n=1, k=1, tree_height=15 bundle: ~30–60 minutes, 16GB+ RAM required. Pre-built artifacts are faster when available.

**Q: I'm getting `VerificationFailed()`.**
A: Ensure the manifest-backed setup bundle and Groth16Verifier.sol come from the same trusted setup, and that the bundle manifest reports circuit commit `1985bc3b443f6bef2d30493db534becc172116ac` (tag `v0.1.1-rc.3`).

**Q: Why can't I use `signMessage()`?**
A: `signMessage()` adds the EIP-191 prefix (`\x19Ethereum Signed Message:\n32`). The contract's `ECDSA.recover(bytes32(msgHash), sig)` expects a raw hash, so you must use `signingKey.sign()`.

**Q: Should aud values be wrapped in double quotes?**
A: No. Pass raw values such as `"client_id"` at the TypeScript string level. Do not pass a string that already contains quote characters, such as `'"client_id"'`.

**Q: What if Google rotates their RSA keys?**
A: The Merkle tree needs to be updated with the new RSA public key. Call `insertCm()` with the new leaf hash and update the cached roots.

---

## 8. License

- **zkap-circuit:** MIT / Apache-2.0
- **zkap-contracts:** GPL-3.0
- **zkap-zkp-quickstart:** MIT
