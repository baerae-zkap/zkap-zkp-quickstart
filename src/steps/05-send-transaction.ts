/**
 * Step 05: Send a Transaction via TX Key
 *
 * Sends a test ETH transfer from the wallet using the AddressKey TX key.
 * Demonstrates the ERC-4337 UserOp flow with direct EntryPoint submission
 * (no bundler): build via ZkapBuilder → sign via AddressKeySigner → hand off
 * to submitPackedUserOp → EntryPoint.handleOps.
 *
 * AddressKeySigner performs raw secp256k1 ECDSA over the UserOp hash (no
 * EIP-191 prefix) — ZkapAccount._validateSignature expects exactly that shape.
 */

import { ethers } from "ethers";
import { getContracts } from "../config/contracts.js";
import { getDeployer, getTxSigner, getProvider } from "../utils/provider.js";
import {
  ZkapBuilder,
  submitPackedUserOp,
  AddressKeySigner,
  PrimitiveAccountKeyTypes,
} from "../utils/userop.js";
import { loadContractAddresses, loadNetworkConfig } from "../config/env.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  console.log("");
  console.log("==========================================");
  console.log("  Step 05: Send Transaction");
  console.log("==========================================");
  console.log("");

  const provider = getProvider();
  const deployer = getDeployer();
  const txSigner = getTxSigner();
  const network = loadNetworkConfig();
  const addresses = loadContractAddresses();
  const { entryPoint } = getContracts(provider, deployer);

  // Load wallet info
  const walletPath = path.resolve(__dirname, "../../.zkap-wallet.json");
  if (!fs.existsSync(walletPath)) {
    console.error("  ✗ Wallet not created. Run: npm run step:wallet");
    process.exit(1);
  }
  const wallet = JSON.parse(fs.readFileSync(walletPath, "utf-8"));
  const walletAddress = wallet.walletAddress;

  // Build UserOp via SDK ZkapBuilder. setExecuteCallData wraps the
  // ZkapAccount.execute(target, value, data) call internally.
  const recipient = deployer.address;
  const amount = ethers.parseEther("0.01");
  console.log(`  [1/4] Building execute UserOp...`);
  console.log(`  → to: ${recipient}`);
  console.log(`  → value: 0.01 ETH`);
  const builder = new ZkapBuilder({
    chainId: network.chainId,
    entryPoint: addresses.entryPoint,
    enUrl: network.rpcUrl,
  });
  builder
    .setSender(walletAddress)
    .setExecuteCallData(recipient, amount, "0x", [
      PrimitiveAccountKeyTypes.keyAddress,
    ]);

  console.log("  [2/4] Auto-filling nonce + gas...");
  await builder.autoFillUserOp();
  // SDK's autoFillUserOp underestimates verificationGasLimit for ZkapAccount.
  // The SDK adds `ADDRESS_KEY_VALIDATION_GAS = 15_000n` plus a small overhead
  // (≈48k total), but ZkapAccount._validateSignature also has to ABI-decode
  // (uint8[],bytes[]), bounds-check the key list, and make an external call
  // into AccountKeyAddress — so the real bottom-line is closer to ~150k. We
  // bump to 300k to leave headroom; on a real bundler this would be picked up
  // by `eth_estimateUserOperationGas` instead.
  builder.setVerificationGasLimit(ethers.toBeHex(300_000n));

  // Sign with the SDK's AddressKeySigner (raw ECDSA via secp256k1).
  console.log("  [3/4] Signing with TX key...");
  const userOpHash = builder.getUserOpHash();
  const signer = new AddressKeySigner([txSigner.privateKey]);
  const signatures = await signer.signUserOpHash(userOpHash);
  builder.setSignature([0], signatures);

  // Submit
  console.log("  [4/4] Submitting UserOp...");
  const receipt = await submitPackedUserOp(
    entryPoint,
    builder.getPackedUserOp(),
    deployer.address
  );
  console.log(`  → tx: ${receipt.hash}`);
  console.log(`  → status: ${receipt.status === 1 ? "success" : "FAILED"}`);

  if (receipt.status !== 1) {
    console.error("  ✗ Transaction FAILED");
    process.exit(1);
  }

  console.log("");
  console.log("  ✓ Transaction sent successfully!");
  console.log(`    0.01 ETH sent from ${walletAddress} to ${recipient}`);
  console.log("");
  console.log("  Next step: npm run step:update-key (requires Google OAuth)");
  console.log("");
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
