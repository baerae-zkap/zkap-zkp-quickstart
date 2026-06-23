/**
 * Step 04: Create AA Wallet
 *
 * Deploys a ZkapAccount with:
 *   - Master key: ZkOAuthRS256 (ZK proof-based Google OAuth signer)
 *   - TX key: AddressKey (simple EOA signer for daily transactions)
 *
 * Address derivation goes through the SDK's ZkapCreator.deriveZkapAddress()
 * rather than calling ZkapAccountFactory.calcAccountAddress directly; on-chain
 * deployment still uses ZkapAccountFactory.createAccount(salt, masterKey, txKey).
 *
 * Salt is overridable via WALLET_SALT (default 1) so a fresh wallet can be
 * spun up after step:merkle inserts new Google JWKS keys — the existing
 * wallet's cachedRoots would otherwise stay pinned to the pre-insert root.
 */

import { ethers } from "ethers";
import {
  encodeZkOAuthRS256Key,
  encodeAddressKey,
  encodePrimitiveKeys,
} from "../utils/key-encoding.js";
import { loadContractAddresses, loadNetworkConfig } from "../config/env.js";
import { getContracts } from "../config/contracts.js";
import { CIRCUIT_CONFIG } from "../config/circuit.js";
import { getDeployer, getTxSigner, getProvider } from "../utils/provider.js";
import { ZkapCreator } from "../utils/userop.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  console.log("");
  console.log("==========================================");
  console.log("  Step 04: Create AA Wallet");
  console.log("==========================================");
  console.log("");

  const provider = getProvider();
  const deployer = getDeployer();
  const txSigner = getTxSigner();
  const network = loadNetworkConfig();
  const addresses = loadContractAddresses();
  const { zkapFactory, entryPoint } = getContracts(provider, deployer);

  // Load hashes and anchor from previous steps
  const hashesPath = path.resolve(__dirname, "../../.zkap-hashes.json");
  const anchorPath = path.resolve(__dirname, "../../.zkap-anchor.json");

  if (!fs.existsSync(hashesPath) || !fs.existsSync(anchorPath)) {
    console.error("  ✗ Missing data from previous steps.");
    console.error("    Run: npm run step:hashes && npm run step:anchor");
    process.exit(1);
  }

  const hashes = JSON.parse(fs.readFileSync(hashesPath, "utf-8"));
  const anchor = JSON.parse(fs.readFileSync(anchorPath, "utf-8"));
  const expectedAnchorLength = CIRCUIT_CONFIG.n - CIRCUIT_CONFIG.k + 1;

  if (!Array.isArray(anchor.evaluations) || anchor.evaluations.length !== expectedAnchorLength) {
    console.error("  ✗ Anchor evaluations do not match the staged circuit config.");
    console.error(`    expected length: ${expectedAnchorLength} (n=${CIRCUIT_CONFIG.n}, k=${CIRCUIT_CONFIG.k})`);
    console.error(`    actual length:   ${Array.isArray(anchor.evaluations) ? anchor.evaluations.length : "missing"}`);
    console.error("    Re-run: npm run step:anchor");
    process.exit(1);
  }

  // 1. Encode ZkOAuth master key
  console.log("  [1/5] Encoding ZkOAuth master key...");
  const zkKey = encodeZkOAuthRS256Key(
    CIRCUIT_CONFIG.n,
    CIRCUIT_CONFIG.k,
    hashes.hAudList,
    anchor.evaluations, // raw evals → contract computes hanchor
    addresses.merkleTree,
    addresses.zkOAuthVerifier
  );
  const encodedMasterKey = encodePrimitiveKeys(1, [zkKey]);
  console.log(`  → Circuit threshold: n=${CIRCUIT_CONFIG.n}, k=${CIRCUIT_CONFIG.k}`);
  console.log(`  → Master key encoded (${encodedMasterKey.length} bytes)`);

  // 2. Encode AddressKey TX key
  console.log("  [2/5] Encoding AddressKey TX key...");
  const addrKey = encodeAddressKey(txSigner.address, addresses.addressKey);
  const encodedTxKey = encodePrimitiveKeys(1, [addrKey]);
  console.log(`  → TX key encoded (signer: ${txSigner.address})`);

  // 3. Compute counterfactual address via the SDK's ZkapCreator.
  //    Eager deployment via factory.createAccount happens in step 5; the
  //    creator is used here purely to derive the address through the
  //    SDK rather than calling the factory directly.
  //
  //    Salt is overridable via WALLET_SALT so the user can spin up a new
  //    wallet (with fresh cachedRoots) after re-running step:merkle —
  //    otherwise the existing wallet's cached root stays pinned to the
  //    pre-insert Merkle root.
  const salt = BigInt(process.env.WALLET_SALT || "1");
  console.log(`  [3/5] Computing counterfactual address (salt=${salt})...`);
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
  console.log(`  → Wallet address: ${walletAddress}`);

  // 4. Prefund wallet from the deployer/funder account. Wait for confirmation
  // before reading the createAccount nonce below.
  console.log("  [4/5] Prefunding wallet with 1 ETH...");
  const fundTx = await deployer.sendTransaction({
    to: walletAddress,
    value: ethers.parseEther("1.0"),
  });
  await fundTx.wait();
  console.log(`  → Funded: 1 ETH sent`);

  // 5. Create wallet via factory
  console.log("  [5/5] Creating wallet...");
  const nonce = await deployer.getNonce();
  const createTx = await zkapFactory.createAccount(
    salt,
    encodedMasterKey,
    encodedTxKey,
    { nonce }
  );
  const receipt = await createTx.wait();
  console.log(`  → tx: ${receipt.hash}`);

  // Verify deployment
  const code = await provider.getCode(walletAddress);
  if (code === "0x") {
    console.error("  ✗ Wallet deployment FAILED — no code at address");
    process.exit(1);
  }

  // Save wallet info
  const outputPath = path.resolve(__dirname, "../../.zkap-wallet.json");
  const output = {
    walletAddress,
    salt: salt.toString(),
    txSignerAddress: txSigner.address,
    encodedMasterKey,
    encodedTxKey,
  };
  fs.writeFileSync(outputPath, JSON.stringify(output, null, 2));

  console.log("");
  console.log("  ✓ Wallet deployed successfully!");
  console.log(`    Address: ${walletAddress}`);
  console.log(`    TX signer: ${txSigner.address}`);
  console.log(`    Saved to ${outputPath}`);
  console.log("");
  console.log("  Next step: npm run step:send-tx");
  console.log("");
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
