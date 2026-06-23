# Configuration & Hash Generation

## What

Three scripts prepare the cryptographic data that ties your Google OAuth identity to the on-chain wallet:

1. **`step:hashes`** — Poseidon-hashes your Google Client ID to produce `hAudList`.
2. **`step:merkle`** — Fetches Google's current RSA public key, computes its leaf hash, and inserts it into the on-chain Merkle tree.
3. **`step:anchor`** — Generates the anchor commitment from your OAuth identity (sub, iss, aud) and saves it for wallet creation.

Each step saves its output to a JSON file in the project root. Subsequent steps read these files.

## Concepts

**`hAudList` (audience hash)**
The Poseidon hash of your Google Client ID. Because it is a one-way hash, the actual Client ID is never revealed on-chain. The ZK circuit checks that the JWT's `aud` field hashes to the registered `hAudList`.

> Important: Pass raw audience values (e.g., `your-client-id`). Do not add JSON-style double quotes yourself.

**Leaf hash and the Merkle tree**
The ZK circuit verifies the JWT's RSA signature against Google's public key. Rather than storing the key on-chain directly, keys are stored as leaves in a `PoseidonMerkleTreeDirectory`. The circuit proves that the signing key is a member of this tree (a Merkle membership proof) without revealing the key itself.

- `leafHash` = `Poseidon(padded_issuer || formatted_rsa_modulus)`
- `pubkeyHash` = `SHA256(rsa_modulus_hex)` — used by the contract for lookup (not Poseidon)

**Tree height mapping**
The Merkle tree height appears in three places. The CRS and SDK values must match; the contract is one greater.

| Location | Variable | Value | Why |
|----------|----------|-------|-----|
| `config.json` (staged CRS) | `tree_height` | 15 | Merkle path length the circuit is compiled for |
| SDK (`prove()`) | `treeHeight` | 15 | Must equal CRS `tree_height` |
| Contract constructor | `depth` | 16 | `= tree_height + 1` (contract uses `depth − 1` levels internally) |

> A mismatch between CRS `tree_height` and contract `depth` causes silent proof failure — the Merkle root computed on-chain differs from what the circuit expects. `deploy-all.ts` automatically passes `tree_height + 1` to the contract constructor.

**Anchor commitment**
The anchor binds your OAuth identity (sub, iss, aud) to the wallet via a polynomial commitment. `generateAnchor()` returns `n - k + 1` anchor evaluation points. That generated array is passed to the contract via `encodeZkOAuthRS256Key`; the contract computes `hanchor` during registration. After registration, `getAnchor()` returns `[...evaluations, hanchor]`; at proof time split it:
- `anchorEvals = stored.slice(0, -1)` (the original evaluations)
- `hanchor = stored[stored.length - 1]` (the on-chain hash, useful for diagnostics)

For the default quickstart bundle, `n = 1` and `k = 1`, so the anchor contains one credential slot. If you stage or build a different circuit shape, the scripts read `n/k` from `repos/zkap-circuit-output/config.json` and prepare the matching number of secrets.

## Packages

- `@baerae/zkap-zkp` — `generateAudHash`, `generateLeafHash`, `generateAnchor`
- `ethers` — ABI encoding, SHA256, hex utilities
- `PoseidonMerkleTreeDirectory.sol` — `insertCm(bytes32 cm, bytes32 pubkeyHash)`

## Prerequisites

- Contracts deployed (see `docs/04-deploy-contracts.md` or run `npm run deploy`)
- Google OAuth configured (see `docs/05-google-oauth-setup.md`)
- `.env` contains `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `RPC_URL`, `DEPLOYER_PRIVATE_KEY`, `ENTRY_POINT_ADDRESS`, `ZKAP_FACTORY_ADDRESS`, `MERKLE_TREE_ADDRESS`, `ZK_OAUTH_VERIFIER_ADDRESS`, and `ADDRESS_KEY_ADDRESS`
- Your Google account is added as a **test user** in the OAuth consent screen
- Local Hardhat node running (`npm run node:start` in a separate terminal)

## Instructions

### Step 1: Generate hashes

```bash
npm run step:hashes
```

Reads `GOOGLE_CLIENT_ID` from `.env`, computes:

- `hAudList`: Poseidon hash of the audience list. Pass your raw Client ID; do not wrap it in extra double quotes.
- `audHashes`: individual audience hashes

Output saved to `.zkap-hashes.json`:

```json
{
  "issuer": "https://accounts.google.com",
  "googleClientId": "123456789-....apps.googleusercontent.com",
  "hAudList": "12345678901234567890...",
  "audHashes": ["98765432109876543210..."]
}
```

### Step 2: Set up the Merkle tree

```bash
npm run step:merkle
```

1. Fetches Google's current JWKS from `https://www.googleapis.com/oauth2/v3/certs`.
2. For **every** RSA key in the JWKS (Google publishes 2 at a time and rotates them), extracts the modulus (`n`) and key ID (`kid`).
3. For each key, computes `leafHash = Poseidon(padded_issuer || formatted_rsa_modulus)` and `pubkeyHash = SHA256(rsa_modulus_hex)`.
4. Calls `merkleTree.insertCm(leafHash, pubkeyHash)` on-chain for each key (deployer is the owner). Already-present keys are skipped without consuming a nonce.
5. Reads back a Merkle proof path for each leaf so `step:update-key` can pick the entry matching the JWT's `kid`.

Output saved to `.zkap-merkle.json`:

```json
{
  "root": "98765...",
  "entries": [
    {
      "kid": "abc123",
      "n": "base64url...",
      "e": "AQAB",
      "leafHash": "12345...",
      "pubkeyHash": "0xabc...",
      "leafIndex": "0",
      "merklePath": ["11111...", "22222...", "..."]
    },
    {
      "kid": "def456",
      "n": "...",
      "e": "AQAB",
      "leafHash": "...",
      "pubkeyHash": "0x...",
      "leafIndex": "1",
      "merklePath": ["...", "..."]
    }
  ]
}
```

The file also mirrors the first entry's fields at the top level (`rsaKey`, `leafHash`, `leafIndex`, `merklePath`) for backwards compatibility with the pre-multi-key step scripts.

> **Note**: `pubkeyHash` uses SHA256, not Poseidon. This is verified behavior from the ZKAP contract test suite.
>
> **Why every JWKS key?** A JWT issued right now may be signed by any key Google has currently published. If the tree contained only one, a JWT signed by the other would fail the circuit's Merkle inclusion check with `VerificationFailed()`. Step 07 picks the right entry by matching `merkle.entries[i].kid` against the JWT header's `kid`.

### Step 3: Generate the anchor

```bash
npm run step:anchor
```

> ⚠ **This step prints a Google OAuth URL for browser login.** The anchor binds your Google identity (`sub`, `iss`, `aud`) to the wallet, so we need your real `sub` — not a placeholder — before the wallet is created.

The script prints an OAuth URL to the terminal, you log in with Google, and the script extracts your `sub` from the returned JWT. The JWT itself is discarded; only `sub`, `iss`, and `aud` are used. The default 1-of-1 bundle stores one secret; other circuit shapes are driven by `repos/zkap-circuit-output/config.json` (the staged bundle's config).

Output saved to `.zkap-anchor.json`:

```json
{
  "sub": "<your-google-sub>",
  "iss": "https://accounts.google.com",
  "aud": "your-client-id.apps.googleusercontent.com",
  "secrets": [
    { "sub": "<your-google-sub>", "iss": "https://accounts.google.com", "aud": "your-client-id.apps.googleusercontent.com" }
  ],
  "evaluations": ["<eval-0>", "<eval-1>", "..."],
  "note": "Pass evaluations to encodeZkOAuthRS256Key(). For prove(), read back from getAnchor() and pass anchorEvals=.slice(0,-1)."
}
```

> The generated `evaluations` array is passed directly to `encodeZkOAuthRS256Key()`. The contract computes `hanchor` from it on registration. Do not strip or add elements manually before wallet creation.

> **Why is OAuth needed twice (here and in step 07)?** This step uses OAuth only to obtain your `sub`. Step 07 (TX key update via ZK proof) requires a *fresh* OAuth login because the JWT's `nonce` claim must equal `Poseidon(userOpHash, random)` — a value that only exists at proof time. The nonce passed during this step is a placeholder (`0x000…`) since the JWT here is discarded.

## What Happened

- `.zkap-hashes.json` — contains `hAudList` used in wallet key encoding.
- `.zkap-merkle.json` — contains one Merkle entry per JWKS key (`entries[]`, each with its own `kid`, `leafIndex`, and `merklePath`). `step:update-key` picks the entry whose `kid` matches the JWT header.
- `.zkap-anchor.json` — contains evaluations passed to the wallet factory.
- Every current Google RSA public key is now a leaf in the on-chain Merkle tree. The ZK circuit uses the Merkle path for whichever key signed the JWT consumed in step 07.

## Next

Proceed to [07-wallet-creation.md](./07-wallet-creation.md) — create the AA wallet.
