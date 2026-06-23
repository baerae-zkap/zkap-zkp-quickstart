# Troubleshooting

## Common Errors

### `MODULE_NOT_FOUND .node` / native addon fails to load

**Symptom**: Importing `@baerae/zkap-zkp` throws `Cannot find module '...something.node'` or a native binding error.

**Cause**: The `@baerae/zkap-zkp` package includes a native Node.js addon compiled for a specific platform. Pre-built binaries are only available for macOS and Linux (x64 and arm64).

**Fix**:
- Ensure you are on macOS or Linux. Windows is not supported.
- Check your Node.js version: `node --version` (requires Node.js >= 18).
- Try reinstalling: `rm -rf node_modules && npm install`.
- If on Apple Silicon (M1/M2/M3), ensure you are running the arm64 build of Node.js (not Rosetta x64).

---

### `INSUFFICIENT_FUNDS`

**Symptom**: `EntryPoint.handleOps()` reverts with `AA21 didn't pay prefund` or similar, or a standard ETH transfer fails with insufficient funds.

**Cause**: The wallet's counterfactual address was not funded before `createAccount()` was called, or the wallet balance is too low to cover gas.

**Fix**:

Check the wallet balance:

```bash
# In a Hardhat console or script
const balance = await provider.getBalance(walletAddress);
console.log(ethers.formatEther(balance));
```

Fund the wallet from the deployer/funder account, matching `npm run step:wallet`:

```typescript
await deployer.sendTransaction({
  to: walletAddress,
  value: ethers.parseEther("1.0"),
});
```

The wallet creation script (`npm run step:wallet`) does this automatically, but if you re-deploy contracts with a new address or change the salt, the new counterfactual address starts with zero balance.

---

### `ALREADY_DEPLOYED` / `create2` collision

**Symptom**: `createAccount()` reverts because the wallet already exists at that address.

**Cause**: The same `(salt, masterKey, txKey)` combination produces the same address. If you already deployed a wallet with `salt=1`, calling `createAccount` again does nothing (ERC-4337 factories are idempotent by design) — but if the encoded keys changed, the address will differ.

**Fix**:
- If you want a new wallet, set `WALLET_SALT=2` (or any unused value) in your environment before `npm run step:wallet`.
- If you just want the address of an existing wallet, call `ZkapCreator.deriveZkapAddress()` (or the on-chain factory's `calcAccountAddress(salt, masterKey, txKey)`) — no redeployment needed.

---

### `NONCE_TOO_LOW` / `AA25 invalid account nonce`

**Symptom**: `EntryPoint.handleOps()` reverts with a nonce error.

**Cause**: The UserOp was built with a stale nonce. This happens if a previous UserOp was submitted between building and submitting the current one, or if the nonce was read before the previous transaction confirmed.

**Fix**:

Read the current nonce before building the UserOp:

```typescript
const nonce = await entryPoint.getNonce(walletAddress, 0n);
```

Re-run the step script — it reads the nonce fresh each time.

---

### `SIGNATURE_VALIDATION_FAILED` / `AA24 signature error`

**Symptom**: `validateUserOp()` returns a non-zero value, or `handleOps()` reverts with a signature error.

**Common causes and fixes**:

1. **Using `signMessage()` instead of `signingKey.sign()`**

   ```typescript
   // WRONG — adds EIP-191 prefix "\x19Ethereum Signed Message:\n32"
   const sig = await txSigner.signMessage(userOpHash);

   // CORRECT — raw ECDSA over the hash bytes
   const sig = txSigner.signingKey.sign(userOpHash);
   ```

2. **Wrong key index**

   `setSignature([i])` picks key `i` within the list chosen by the operation — the master-key list for `updateTxKey`/`updateMasterKey`/`updateKeys`, the TX-key list for ordinary `execute` (send-tx). It is not a master/TX toggle: both the send-tx and ZK master-key flows use `[0]`. An index past the list length reverts with `KeyIndexOutOfBounds`.

   ```typescript
   // For TX key operations (send-tx):
   builder.setSignature([0], [rawSig]);
   // Index 0 here refers to the TX key slot because the wallet was created
   // with only one key per key type. Verify against your wallet's key layout.
   ```

3. **Signing the wrong hash**

   The signature must be over `entryPoint.getUserOpHash(...)`, not the raw UserOp fields or a manual hash.

---

### `AnchorMismatch()`

**Symptom**: `register()` or `prove()` flow reverts with `AnchorMismatch()`.

**Cause**: The anchor stored on-chain at registration was computed from a **different** `(sub, iss, aud)` tuple than the one the later proof uses. The most common trigger is registering the anchor with a placeholder or mock `sub` and then proving with a real Google `sub`.

**Fix**:

1. Confirm `.zkap-anchor.json` contains your real Google `sub` (no `"placeholder_google_sub"` strings).
2. Verify the generated `.zkap-anchor.json` `evaluations` length: it must equal `n - k + 1` (for the default 1-of-1 bundle: 1 element). After registration, `getAnchor()` returns one extra element because the contract appends `hanchor`.
3. Pass the generated `evaluations` array to `encodeZkOAuthRS256Key` during wallet creation — do **not** add `hanchor` manually.
4. If any of the above is wrong, wipe the wallet state and redo:
   ```bash
   rm .zkap-anchor.json .zkap-wallet.json
   npm run step:anchor && npm run step:wallet
   ```

---

### `VerificationFailed()` (Groth16 verifier)

**Symptom**: `handleOps()` reverts with `VerificationFailed()` (error selector `0x439cc0cd`). The off-chain `prove()` step succeeded, but on-chain Groth16 verification rejects the proof.

**Cause**: One of four independent mistakes can cause this. Any one of them breaks verification; check all four.

1. **Anchor registered with a placeholder `sub`.** The on-chain `hanchor` was computed from a mock identity, so the witness built by `prove()` from the real JWT does not match. Fix by redoing `step:anchor` with a real Google login (see `AnchorMismatch()` above).

2. **CRS `tree_height` ≠ contract `depth − 1`.** The circuit and the contract must agree on the Merkle path length. The contract constructor expects `depth = tree_height + 1`; it uses `depth − 1` levels internally. Check `repos/zkap-circuit-output/config.json` (the staged bundle) and `src/deploy/deploy-all.ts`:
   ```typescript
   // deploy-all.ts
   return config.tree_height + 1;  // contract depth
   ```
   If the contract was deployed with the wrong depth, redeploy after fixing the value.

3. **RSA modulus passed as base64url instead of standard base64.** Google JWKS returns `n` in base64url (RFC 7515); `generateLeafHash` and `prove({ credentials })` expect standard base64. Convert before use:
   ```typescript
   const rsaModStdB64 = Buffer.from(rsaKey.n, "base64url").toString("base64");
   ```
   Google moduli almost always contain `-` or `_`, so this silently produces a wrong leaf hash or wrong circuit witness.

4. **JWT `kid` not present in `.zkap-merkle.json`.** Google typically publishes two RSA keys at once, and the JWT may be signed by either. `step:merkle` inserts every JWKS key as a leaf, and `step:update-key` picks the `entries[i]` whose `kid` matches the JWT header. If the file predates the multi-key fix (only `merkle.rsaKey` / `merkle.leafIndex` at the top level) or if Google rotated in a new key after setup, the wrong `leafIndex`/`merklePath` gets fed to `prove()` and the Merkle membership constraint fails:
   ```bash
   # Re-pick up the current JWKS, then refresh the wallet's cached root
   npm run step:merkle
   WALLET_SALT=2 npm run step:wallet   # or: call refreshMerkleRoots() on the existing wallet
   npm run step:update-key
   ```

If all four are correct and verification still fails, suspect a setup bundle/verifier version mismatch. Source builds are pinned to circuit tag `v0.1.1-rc.3` (commit `1985bc3b443f6bef2d30493db534becc172116ac`); downloaded release bundles are staged as published so the full quickstart can test that release directly.

---

### `InvalidMerkleRoot()`

**Symptom**: `handleOps()` reverts with `InvalidMerkleRoot()` during ZK proof submission.

**Cause**: Google rotated its RSA signing key after you set up the Merkle tree. The Merkle root stored in the wallet no longer includes the key that signed the current JWT.

**Fix**:

1. Re-run the Merkle setup to insert the new key:

   ```bash
   npm run step:merkle
   ```

2. Call `refreshMerkleRoots()` on the wallet contract to update the cached root:

   ```typescript
   const zkapAccount = new ethers.Contract(walletAddress, getZkapAccountAbi(), deployer);
   await zkapAccount.refreshMerkleRoots();
   ```

3. Re-run `npm run step:update-key` (which will trigger a new OAuth login with a fresh JWT).

---

### `ECONNRESET` when submitting the ZK UserOp

**Symptom**: `npm run step:update-key` gets through `[6/8] Generating ZK proof...` and then fails with `Error: read ECONNRESET` (or an error whose `info.error.code` is `ECONNRESET`) somewhere between `[7/8]` and `[8/8]`. The contracts never see the UserOp.

**Cause**: Step 07 has a long (~40s) gap between the last RPC call before `prove()` and the `handleOps` submit. Hardhat's built-in JSON-RPC server closes idle sockets after its default `keepAliveTimeout` (~5s). If ethers reuses the pooled socket after that, the first write hits a half-closed socket and Node reads a TCP RST.

**Fix**: The quickstart already mitigates this by disabling HTTP keep-alive in `src/utils/provider.ts` — every RPC call opens a fresh connection, which is negligible overhead against a local node. If you are seeing this error anyway:

1. Verify `src/utils/provider.ts` still wires a `new http.Agent({ keepAlive: false })` into the `FetchRequest`. An earlier version of the quickstart used ethers's default connection pool and hit this race routinely.
2. Restart the hardhat node and re-run the step so you do not resubmit the same UserOp with a stale nonce.

---

### `InvalidJwtExpiry()`

**Symptom**: Proof submission fails with `InvalidJwtExpiry()`.

**Cause**: The JWT has expired. Google JWTs are valid for 1 hour. If proof generation took too long, or you paused between the OAuth login and proof submission, the JWT may have expired.

**Fix**: Re-run the step — it will trigger a new OAuth login to obtain a fresh JWT:

```bash
npm run step:update-key
```

---

### `npm run download:artifacts` fails with 404 / authentication required

**Symptom**: `npm run download:artifacts` cannot find `manifest.json`, `pk.bin`, `witness_gen.wasm`, `witness_gen.json`, or `Groth16Verifier.sol`.

**Cause**: The fast path downloads the `1-of-1` CRS bundle from GitHub Release `v0.1.1-rc.3` plus the witness generator from the `witness-gen-v0.1.1-rc.3` release in `snp-labs/zkap-circuit`. If a release is not found or is not accessible, it falls back to an existing complete bundle in `repos/zkap-circuit-output`.

**Fix**:

1. Confirm GitHub CLI access:
   ```bash
   gh auth status
   gh release view v0.1.1-rc.3 --repo snp-labs/zkap-circuit
   ```
2. Retry the fast path:
   ```bash
   npm run download:artifacts
   ```
3. If the release is intentionally unavailable, ensure `repos/zkap-circuit-output` already contains a complete staged bundle before retrying.

---

### `prove()` circuit commit mismatch

**Symptom**: `npm run step:update-key` or the e2e proof step aborts with a zkap-circuit release commit mismatch.

**Cause**: The staged bundle's `manifest.json` was built from a different `snp-labs/zkap-circuit` commit than the SDK runtime expects.

**Fix**:

Use an SDK/runtime and release bundle built from the same circuit revision, or rebuild from the pinned source checkout:

```bash
npm run setup:repos
npm run build:circuit
```

---

### Hardhat compile fails after replacing `Groth16Verifier.sol`

**Symptom**: `npx hardhat compile` fails with type errors or mismatched function signatures after you replaced `Groth16Verifier.sol` with a new file.

**Cause**: The verifier contract must match the manifest-backed setup bundle (`manifest.json`, `pk.bin`, `vk.bin`, `pvk.bin`) from the same trusted setup run. A verifier from a different setup is incompatible. (`witness_gen.wasm` is verified independently via its `witness_gen.json` sidecar and is not part of the signed CRS bundle.)

**Fix**:
- Copy `Groth16Verifier.sol` from the same staged or built bundle that supplied `manifest.json` and `pk.bin`.
- If you rebuilt the circuit (`npm run build:circuit`), use the generated `repos/zkap-circuit-output/Groth16Verifier.sol`.
- Re-run `npm run setup:contracts` after replacing the verifier.

---

### Proof generation hangs or never finishes

**Symptom**: `npm run step:update-key` hangs at `[6/8] Generating ZK proof...` for more than 5 minutes.

**Common causes**:

1. **Wrong `MANIFEST_DIR` path**: `MANIFEST_DIR` in `.env` points to a directory that does not contain the staged bundle.

   ```bash
   ls -lh "$(grep MANIFEST_DIR .env | cut -d= -f2)"
   ```

   The directory should contain `manifest.json`, `pk.bin`, `vk.bin`, `pvk.bin`, `config.json`, `circuit.ar1cs`, `Groth16Verifier.sol`, `witness_gen.wasm`, and `witness_gen.json` (sidecar). `witness_gen.wasm` is not a signed manifest artifact — it is verified via `witness_gen.json` before proving.

2. **Insufficient RAM**: Groth16 proof generation for this circuit requires 16 GB+ of RAM. Check memory usage with `top` or `htop`.

3. **File is corrupt**: Re-download or rebuild the circuit artifacts.

   ```bash
   npm run download:artifacts
   # or rebuild:
   npm run build:circuit
   ```

---

### Google OAuth redirect fails / browser shows an error

**Symptom**: After logging into Google, the browser shows "This site can't be reached" or a redirect URI mismatch error.

**Common causes and fixes**:

1. **Redirect URI mismatch in GCP**

   The URI registered in Google Cloud Console must be exactly:
   ```
   http://localhost:3002/callback
   ```
   Check for trailing slashes, `https` vs `http`, or wrong port. Edit in GCP: **APIs & Services** → **Credentials** → your OAuth 2.0 Client ID → **Authorized redirect URIs**.

2. **Port 3002 already in use**

   ```bash
   lsof -i :3002
   ```

   Kill the process using port 3002 and retry.

3. **OAuth client not in test mode or you are not a test user**

   Add your Google account email in **OAuth consent screen** → **Test users**.

---

## Useful Debug Commands

**Check wallet balance:**

```typescript
const balance = await provider.getBalance(walletAddress);
console.log("Balance:", ethers.formatEther(balance), "ETH");
```

**Read current nonce:**

```typescript
const nonce = await entryPoint.getNonce(walletAddress, 0n);
console.log("Nonce:", nonce.toString());
```

**Verify contract deployment:**

```typescript
const code = await provider.getCode(walletAddress);
console.log("Deployed:", code !== "0x");
```

**Check Merkle tree root:**

```typescript
const root = await merkleTree.getRoot();
console.log("Root:", ethers.toBigInt(root).toString());
```

**Read anchor from contract:**

```typescript
const anchor = await zkOAuthVerifier.getAnchor(0, walletAddress, 0);
console.log("Anchor length:", anchor.length);
console.log("Anchor:", anchor.map(x => x.toString()));
```

**Check if a leaf is in the Merkle tree:**

```typescript
const leafBytes = ethers.zeroPadValue(ethers.toBeHex(leafHash, 32), 32);
const index = await merkleTree.getLeafIndex(leafBytes);
console.log("Leaf index:", index.toString());
```
