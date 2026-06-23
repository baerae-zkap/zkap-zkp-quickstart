/**
 * Step 07: Update TX Key via Master Key (Full ZK Proof Flow)
 *
 * This is the main demo — demonstrates the complete ZK OAuth flow:
 *   1. Build unsigned UserOp (updateTxKey calldata)
 *   2. Compute UserOp hash
 *   3. Generate random + zkNonce = Poseidon(userOpHash, random)
 *   4. OAuth login with nonce → get JWT
 *   5. Read anchor from contract → split into anchorEvals + hanchor
 *   6. Call prove() (~40 seconds) → generate ZK proof
 *   7. Encode ZK signature
 *   8. Submit UserOp
 *
 * This proves you control the Google account that was registered as the master key,
 * WITHOUT revealing your Google credentials on-chain.
 */

import { ethers } from "ethers";
import { prove, generateHash } from "@baerae/zkap-zkp";
import { CIRCUIT_CONFIG } from "../config/circuit.js";
import {
  loadContractAddresses,
  loadOAuthConfig,
  loadCircuitArtifacts,
  loadNetworkConfig,
} from "../config/env.js";
import { getContracts } from "../config/contracts.js";
import { getDeployer, getProvider } from "../utils/provider.js";
import { encodeAddressKey, encodePrimitiveKeys } from "../utils/key-encoding.js";
import {
  ZkapBuilder,
  submitPackedUserOp,
} from "../utils/userop.js";
import { getOAuthToken } from "../oauth/server.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  console.log("");
  console.log("==========================================");
  console.log("  Step 07: Update TX Key (ZK Proof Flow)");
  console.log("==========================================");
  console.log("");

  const provider = getProvider();
  const deployer = getDeployer();
  const network = loadNetworkConfig();
  const addresses = loadContractAddresses();
  const oauthConfig = loadOAuthConfig();
  const { manifestDir } = loadCircuitArtifacts();
  const { entryPoint, zkOAuthVerifier } = getContracts(provider, deployer);

  // Load wallet and merkle data
  const walletPath = path.resolve(__dirname, "../../.zkap-wallet.json");
  const merklePath = path.resolve(__dirname, "../../.zkap-merkle.json");

  if (!fs.existsSync(walletPath) || !fs.existsSync(merklePath)) {
    console.error("  ✗ Missing data from previous steps.");
    process.exit(1);
  }

  const wallet = JSON.parse(fs.readFileSync(walletPath, "utf-8"));
  const merkle = JSON.parse(fs.readFileSync(merklePath, "utf-8"));
  const walletAddress = wallet.walletAddress;

  // 1. Build unsigned UserOp for updateTxKey via SDK ZkapBuilder.
  //    setUpdateTxKeyCallData wraps ZkapAccount.updateTxKey internally and
  //    sets signerKeyTypes to keyZkOAuthRS256 (so autoFillUserOp estimates
  //    verification gas with the SDK's ZK_OAUTH_RS256 constant).
  console.log("  [1/8] Building unsigned UserOp...");
  const newSignerWallet = ethers.Wallet.createRandom();
  const newEncodedTxKey = encodePrimitiveKeys(1, [
    encodeAddressKey(newSignerWallet.address, addresses.addressKey),
  ]);
  const builder = new ZkapBuilder({
    chainId: network.chainId,
    entryPoint: addresses.entryPoint,
    enUrl: network.rpcUrl,
  });
  builder.setSender(walletAddress).setUpdateTxKeyCallData(newEncodedTxKey);
  await builder.autoFillUserOp();
  // SDK's autoFillUserOp underestimates the cost of ZkAP Groth16 verification
  // + ZkapAccount._validateSignature. Override with generous limits so the
  // UserOp can clear validation in a single submit (no preflight estimateGas,
  // which otherwise becomes the first cold-EVM call on hardhat and races a
  // TCP RST). Matches the pre-#8 `buildUserOp` defaults.
  builder.setVerificationGasLimit(ethers.toBeHex(3_000_000n));
  builder.setCallGasLimit(ethers.toBeHex(3_000_000n));
  builder.setPreVerificationGas(ethers.toBeHex(100_000n));
  builder.setMaxFeePerGas(ethers.toBeHex(20_000_000_000n)); // 20 gwei
  builder.setMaxPriorityFeePerGas(ethers.toBeHex(1_000_000_000n)); // 1 gwei
  console.log(`  → New TX signer: ${newSignerWallet.address}`);

  // 2. Compute UserOp hash
  console.log("  [2/8] Computing UserOp hash...");
  const userOpHash = builder.getUserOpHash();
  console.log(`  → hash: ${userOpHash}`);

  // 3. Generate random + zkNonce
  console.log("  [3/8] Computing zkNonce...");
  const random = ethers.hexlify(ethers.randomBytes(31));
  const zkNonce = await generateHash([userOpHash, random]);
  console.log(`  → random: ${random.substring(0, 20)}...`);
  console.log(`  → zkNonce: ${zkNonce}`);

  // 4. OAuth login with nonce
  console.log("  [4/8] Starting OAuth flow...");
  console.log("        Please log in with Google in your browser.");
  const oauthResult = await getOAuthToken(
    oauthConfig.clientId,
    oauthConfig.clientSecret,
    zkNonce,
    oauthConfig.redirectPort
  );
  console.log(`  → JWT obtained (sub: ${oauthResult.sub})`);
  console.log(`  → JWT kid : ${oauthResult.kid}`);

  // Pick the Merkle entry whose kid matches the JWT's signing key.
  // .zkap-merkle.json may be produced by the old single-key step 02 (only
  // top-level fields) or the new multi-key step 02 (with `entries`).
  const merkleEntries: Array<{
    kid: string;
    leafIndex: string;
    merklePath: string[];
  }> = Array.isArray(merkle.entries)
    ? merkle.entries
    : [
        {
          kid: merkle.rsaKey.kid,
          leafIndex: merkle.leafIndex,
          merklePath: merkle.merklePath,
        },
      ];
  const entry = merkleEntries.find((e) => e.kid === oauthResult.kid);
  if (!entry) {
    console.error("");
    console.error("  ✗ No Merkle entry matches the JWT's kid.");
    console.error(`    JWT kid:    ${oauthResult.kid}`);
    console.error(
      `    Tree kids:  ${merkleEntries.map((e) => e.kid).join(", ")}`
    );
    console.error("");
    console.error("  Fix: re-run   npm run step:merkle  (inserts current JWKS keys),");
    console.error("                npm run step:wallet  (re-caches the new Merkle root),");
    console.error("                npm run step:update-key");
    console.error("");
    process.exit(1);
  }
  console.log(`  → using leafIndex=${entry.leafIndex} for kid=${entry.kid}`);

  // 5. Read anchor from contract
  console.log("  [5/8] Reading anchor from contract...");
  // getAnchor(purpose, account, keyId) → purpose 0 = Master
  const storedAnchor = await zkOAuthVerifier.getAnchor(
    0, // KeyPurpose.Master
    walletAddress,
    0 // keyId
  );
  const anchorStrs = (storedAnchor as bigint[]).map((x: bigint) =>
    x.toString()
  );
  const anchorEvals = anchorStrs.slice(0, -1);
  console.log(`  → anchor length: ${anchorStrs.length} (evals: ${anchorEvals.length}, hanchor: 1)`);

  // 6. Pad to the staged circuit threshold and generate ZK proof
  console.log("  [6/8] Generating ZK proof (this takes ~40 seconds)...");
  const k = CIRCUIT_CONFIG.k;
  const jwt = oauthResult.idToken;
  // Google JWKS returns the modulus in base64url, but the SDK expects standard base64.
  // Convert: base64url → bytes → standard base64.
  const rsaModB64 = Buffer.from(oauthResult.rsaModulusBase64, "base64url").toString("base64");

  const proofOutput = await prove(CIRCUIT_CONFIG, {
    manifestDir,
    credentials: Array.from({ length: k }, () => ({
      jwt,
      rsaModulusB64: rsaModB64,
      merklePath: entry.merklePath,
      merkleLeafIdx: Number(entry.leafIndex),
    })),
    merkleRoot: merkle.root,
    anchor: anchorEvals,
    hSignUserOp: userOpHash,
    random,
  });
  console.log(`  → Proof generated! (${proofOutput.proofs.length} proofs)`);

  // 7. Encode ZK signature
  console.log("  [7/8] Encoding ZK signature...");
  const zkSig = ethers.AbiCoder.defaultAbiCoder().encode(
    ["uint256[6]", "uint256[]", "uint256[]", "uint256[8][]"],
    [
      proofOutput.sharedInputs,
      proofOutput.jwtExpList,
      proofOutput.partialRhsList,
      proofOutput.proofs,
    ]
  );
  // Wrap in UserOp signature: master key index = 0
  builder.setSignature([0], [zkSig]);

  // 8. Submit (submitPackedUserOp handles the preflight estimateGas internally)
  console.log("  [8/8] Submitting UserOp...");
  const receipt = await submitPackedUserOp(
    entryPoint,
    builder.getPackedUserOp(),
    deployer.address
  );
  console.log(`  → tx: ${receipt.hash}`);
  console.log(`  → status: ${receipt.status === 1 ? "success" : "FAILED"}`);

  if (receipt.status !== 1) {
    console.error("  ✗ TX key update FAILED");
    process.exit(1);
  }

  console.log("");
  console.log("  ✓ TX Key updated successfully via ZK proof!");
  console.log(`    Old TX signer: ${wallet.txSignerAddress}`);
  console.log(`    New TX signer: ${newSignerWallet.address}`);
  console.log("");
  console.log("  🎉 Quickstart complete! You have:");
  console.log("    - Built a ZK circuit");
  console.log("    - Deployed ZKAP contracts");
  console.log("    - Created an AA wallet with ZkOAuth master key");
  console.log("    - Sent a transaction via AddressKey TX key");
  console.log("    - Updated the TX key using a ZK proof of Google OAuth login");
  console.log("");
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
