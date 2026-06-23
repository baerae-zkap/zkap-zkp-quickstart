# Circuit Setup

Obtain the ZK circuit artifacts needed to generate and verify zero-knowledge proofs.

---

## What This Step Does

The ZKAP ZK circuit proves, in zero knowledge, that a user holds a valid OAuth JWT issued by a trusted provider — without revealing the JWT itself. The circuit operates over JWT claims (issuer, audience, subject, expiry, nonce) and an RSA signature, producing a Groth16 proof that can be verified on-chain.

This step produces a manifest-backed setup bundle plus the matching Solidity verifier:

| Artifact | Location | Size | Purpose |
|---|---|---|---|
| `manifest.json` | `repos/zkap-circuit-output/manifest.json` | small | Describes the circuit bundle and records the source circuit commit |
| `pk.bin` | `repos/zkap-circuit-output/pk.bin` | large | Proving key — used off-chain by `@baerae/zkap-zkp` to generate proofs |
| `vk.bin` / `pvk.bin` | `repos/zkap-circuit-output/` | small | Verification keys used by the SDK/runtime bundle |
| `witness_gen.wasm` | `repos/zkap-circuit-output/witness_gen.wasm` | medium | Witness generator — a plain, separately-distributed file (not a signed manifest artifact); verified via `witness_gen.json` sidecar before proving |
| `witness_gen.json` | `repos/zkap-circuit-output/witness_gen.json` | small | Sidecar for `witness_gen.wasm`: `{ "version", "sha256", "compatible_ar1cs_blake3", "circuit_id" }`. `sha256` is a transit-integrity guard; `compatible_ar1cs_blake3` gates which CRS shapes the wasm may pair with. Verified fail-closed before proving. |
| `Groth16Verifier.sol` | `repos/zkap-contracts/contracts/Utils/Groth16Verifier.sol` | small | On-chain verifier — deployed as a Solidity library |

**Critical:** `manifest.json`, `pk.bin`, `vk.bin`, `pvk.bin`, and `Groth16Verifier.sol` are the signed CRS artifacts that must all come from the same trusted setup bundle — do not mix artifacts from different builds. The verifying key is embedded in `Groth16Verifier.sol` at compile time; if it does not match the proving bundle, on-chain proof verification fails. `witness_gen.wasm` is verified separately via its `witness_gen.json` sidecar (`sha256` + `compatible_ar1cs_blake3`): it may be independently versioned as long as the sidecar lists the CRS's `ar1cs_blake3`.

---

## Circuit Parameters

The default quickstart bundle uses the **1-of-1** configuration:

- `n = 1`: 1 credential slot in the circuit
- `k = 1`: 1 valid proof required to authorize an operation
- `tree_height = 15`: SDK Merkle path length (single source of truth in `repos/zkap-circuit-output/config.json`). The contract is deployed with `depth = tree_height + 1 = 16` — see `src/deploy/deploy-all.ts`. For background see [docs/06-configuration.md](./06-configuration.md#tree-height-mapping).

`scripts/02a-download-artifacts.sh` downloads the bundle into `repos/zkap-circuit-output/` and writes `repos/zkap-circuit-output/config.json`. Runtime parameters (n, k, tree_height) are read from that staged config. `scripts/02b-build-circuit.sh` takes a build-input config (default `repos/zkap-circuit/configs/release/1-of-1.json`) and emits the matching `config.json` in `repos/zkap-circuit-output`.

**Shape selection:**
- **Download (Path A):** supports `1-of-1` (default) and `3-of-3`. Pass the shape as an argument or env var: `npm run download:artifacts -- 3-of-3` or `SHAPE=3-of-3 npm run download:artifacts`. Unknown shapes error out and direct you to build from source.
- **Build (Path B):** accepts any config file. Pass the path as an argument or env var: `npm run build:circuit -- repos/zkap-circuit/configs/release/3-of-3.json`, `npm run build:circuit -- ./my-config.json`, or `CONFIG=<path> npm run build:circuit`.
- **After staging any shape:** re-run `npm run setup:contracts` (recompiles the new `Groth16Verifier.sol`) and `npm run deploy` (reads `tree_height` from the staged config). Steps automatically adapt to the staged config.

---

## Concepts

### Packages Used

- **`snp-labs/zkap-circuit`** ([https://github.com/snp-labs/zkap-circuit](https://github.com/snp-labs/zkap-circuit)): Rust/arkworks circuit source. Only needed for Path B (source build).
- **`@baerae/zkap-zkp`**: Uses `MANIFEST_DIR` to load the manifest-backed bundle when calling `prove()` in later steps.

### Prerequisites

- git (to clone the repo)
- For **Path A**: GitHub CLI access to the quickstart release, or an existing complete bundle in `repos/zkap-circuit-output`
- For **Path B**: Rust toolchain, 16 GB+ RAM, ~60 minutes

---

## Step 1: Clone Repositories

```bash
npm run setup:repos
```

This runs `scripts/01-setup-repos.sh`, which clones:

```
repos/
  zkap-circuit/    ← snp-labs/zkap-circuit @ v0.1.1-rc.3 (pinned tag → commit 1985bc3b)
  zkap-contracts/  ← baerae-zkap/zkap-contracts
```

If `repos/zkap-circuit` already exists as a git clone, `setup:repos` leaves it as-is — it does **not** re-checkout or update an existing clone. To re-pin, remove `repos/` and re-run. If the path exists but is not a git clone, the script exits and asks you to remove it first.

> **Why the pin?** The circuit source must match the ref required by the packaged proof runtime: tag `v0.1.1-rc.3` (commit `1985bc3b443f6bef2d30493db534becc172116ac`). Using a different commit causes `VerificationFailed()` on-chain even though off-chain `prove()` can appear to succeed. The same ref is recorded in the staged bundle's manifest and re-verified by `scripts/02b-build-circuit.sh`.

---

## Step 2: Get Circuit Artifacts

Choose one path. Both produce the same manifest-backed bundle and copy the matching `Groth16Verifier.sol` into the contracts repo.

Both paths converge on the same quickstart locations:

| Consumer | Path | Written by |
|---|---|---|
| `prove()` / `step:update-key` | `MANIFEST_DIR=./repos/zkap-circuit-output` | `.env.example` default |
| Contract compilation/deploy | `repos/zkap-contracts/contracts/Utils/Groth16Verifier.sol` | `download:artifacts` or `build:circuit` |
| Step scripts and deploy depth | `repos/zkap-circuit-output/config.json` | written by `download:artifacts` or `build:circuit`; read by runtime, steps, and deploy |

After using either path, re-run `npm run setup:contracts` so Hardhat compiles the verifier that matches the current bundle.

---

### Path A — Download Pre-built Artifacts (Fast)

Use this path to download a pre-built bundle from the `snp-labs/zkap-circuit` GitHub Release `v0.1.1-rc.3`. If that release is not found or is not accessible, the script reuses an already-staged bundle in `repos/zkap-circuit-output`. No other artifact source is used.

Available shapes: **1-of-1** (default) and **3-of-3**. Unknown shapes error out and direct you to build from source.

```bash
npm run download:artifacts               # default: 1-of-1
npm run download:artifacts -- 3-of-3    # select 3-of-3
# or: SHAPE=3-of-3 npm run download:artifacts
```

The script downloads these release assets into `repos/zkap-circuit-output/`:

- `manifest.json`, `pk.bin`, `vk.bin`, `pvk.bin`, `config.json`
- `circuit.ar1cs`, `Groth16Verifier.sol`
- `witness_gen.wasm` + `witness_gen.json` (downloaded from the separate `witness-gen-v0.1.1-rc.3` release; not part of the signed CRS bundle in the new release layout — the sidecar carries `sha256(wasm)` + `compatible_ar1cs_blake3`, which `prove()` checks against the CRS before proving)

The download script only checks that the required files are present. It does not block on `manifest.json`'s `build.circuit_commit`, so end-to-end tests can exercise the release bundle exactly as published.

---

### Path B — Build from Source (~60 minutes)

Use this path only if you need to verify the trusted setup yourself or if pre-built artifacts are unavailable.

**Requirements:** Rust toolchain, 16 GB+ RAM.

```bash
npm run build:circuit                                                   # default: 1-of-1.json
npm run build:circuit -- repos/zkap-circuit/configs/release/3-of-3.json  # select 3-of-3
npm run build:circuit -- ./my-config.json                               # any valid config
# or: CONFIG=<path> npm run build:circuit
```

This runs `scripts/02b-build-circuit.sh`, which:

1. Verifies `cargo` is installed
2. Reads circuit parameters from the selected build-input config (default `repos/zkap-circuit/configs/release/1-of-1.json`):
   ```json
   {
     "n": 1, "k": 1, "tree_height": 15,
     "max_jwt_b64_len": 1024, "max_payload_b64_len": 896,
     "max_aud_len": 155, "max_exp_len": 20,
     "max_iss_len": 93, "max_nonce_len": 93, "max_sub_len": 93,
     "num_audience_limit": 5,
     "claims": ["aud", "exp", "iss", "nonce", "sub"],
     "forbidden_string": "forbidden"
   }
   ```
3. Builds `stage-wasm/witness_gen.wasm` if needed
4. Runs `cargo run -p zkap-cli --release --bin generate_setup -- --output <quickstart>/repos/zkap-circuit-output --config <path> --circuit-id zkap-quickstart --witness-gen-wasm stage-wasm/witness_gen.wasm` inside `repos/zkap-circuit/`. `generate_setup --witness-gen-wasm` writes `witness_gen.wasm` as a plain file (not a signed manifest artifact).
5. Runs `generate_witness_gen_sidecar --witness-gen-wasm <wasm> --version <v> --bundle <bundleDir> --circuit-id zkap-quickstart --output <bundleDir>/witness_gen.json` to emit the `witness_gen.json` sidecar alongside `witness_gen.wasm`.
6. Copies `Groth16Verifier.sol` to `repos/zkap-contracts/contracts/Utils/`

> **Important:** After building, you must recompile contracts: `npm run setup:contracts`

Source build output files:

```
repos/zkap-circuit-output/
  manifest.json
  pk.bin             ← proving key (used by @baerae/zkap-zkp)
  vk.bin             ← verifying key
  pvk.bin            ← prepared verifying key
  circuit.ar1cs
  witness_gen.wasm   ← plain file (not a signed manifest artifact)
  witness_gen.json   ← sidecar: sha256 + compatible_ar1cs_blake3 + version
  Groth16Verifier.sol  ← (also copied to repos/zkap-contracts/)
```

---

## What Happened

After this step:

- `repos/zkap-circuit-output/manifest.json` and `pk.bin` exist
- `repos/zkap-contracts/contracts/Utils/Groth16Verifier.sol` has been replaced with the version matching your bundle
- `repos/zkap-circuit-output/config.json` is the single source of truth for runtime circuit parameters (n, k, tree_height)

`MANIFEST_DIR` points `prove()` at this bundle when generating a ZK proof from a JWT. `Groth16Verifier.sol` is compiled into `AccountKeyZkOAuthRS256Verifier` during contract setup and performs on-chain proof verification.

---

## Next

[03-contracts-setup.md](./03-contracts-setup.md) — install contract dependencies and compile Solidity contracts.
