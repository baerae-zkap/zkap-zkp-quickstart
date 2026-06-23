/**
 * E2E ZK Proof Test — Full verification using IdTokenSimulator
 *
 * Tests the complete ZK proof flow WITHOUT real Google OAuth:
 *   1. Deploy contracts (assumes already deployed)
 *   2. Generate simulated JWT using IdTokenSimulator pattern
 *   3. Insert issuer RSA key into Merkle tree
 *   4. Generate anchor from simulated OAuth secrets
 *   5. Create wallet with ZkOAuth master key
 *   6. Build unsigned UserOp for updateTxKey
 *   7. Generate ZK proof using prove() with a manifest-backed bundle
 *   8. Submit UserOp with ZK signature
 *   9. Verify TX key was updated
 *
 * Requires: manifest-backed CRS bundle + matching Groth16Verifier.sol deployed
 *
 * Based on: repos/zkap-contracts/test/e2e/zk/ZkOAuth.N3K3.e2e.test.ts
 */

import { ethers } from "ethers";
import { createPublicKey, sign as cryptoSign } from "crypto";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import {
  generateHash,
  generateAnchor,
  generateAudHash,
  prove,
} from "@baerae/zkap-zkp";
import { getContracts } from "../config/contracts.js";
import { getDeployer, getTxSigner, getProvider } from "../utils/provider.js";
import {
  loadContractAddresses,
  loadNetworkConfig,
  requireEnv,
} from "../config/env.js";
import {
  encodeZkOAuthRS256Key,
  encodeAddressKey,
  encodePrimitiveKeys,
} from "../utils/key-encoding.js";
import {
  ZkapBuilder,
  submitPackedUserOp,
} from "../utils/userop.js";

// ============================================================================
// IdTokenSimulator — generates test JWTs with a fixed RSA key pair
// Adapted from: repos/zkap-contracts/test/helpers/idTokenSimulator.ts
// ============================================================================

const GOOGLE_ISS = "https://accounts.google.com";
const GOOGLE_AUD =
  "713851302686-svluejd8li1l5qd9sp806tbmk3lkb4hj.apps.googleusercontent.com";
const GOOGLE_SUB = "000000000000000000000";

// Fixed RSA key pair (same as in repos/zkap-contracts/test/helpers/idTokenSimulator.ts)
const RSA_PRIVATE_KEY = `-----BEGIN PRIVATE KEY-----
MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC8vN39UOevzO32
kd9KQ7cbSlSVoYltiQhdeGZr35H2gRPHa7R5n5tJuWrvUWUD49Yt2M5bVJi06eBV
lPlnElDwVEVCiUTxjOAHIeJ+CjXqiASZ4p0IiUIt3jwgRNMw6jT3cEtrYHMPKCbz
EFylX/KqXFNQd3DZEfi9/m66XNsdxt1N/3gj8MyU1RBf/JOYHya7caYNP7XGkv3S
JUTJuM1YRwiuFYYdioQWQp4FTWG89/Tfwu2zTt4qIEplaOjv5kRII82Z0+9WTHb0
a4gGXBenfzbhMHQNHSeGEWdxcO5XPEMBQVKuczQnA9rhlfgz/Ed21S6TgGnjrCP+
RvjiM7jLAgMBAAECggEAHvYguJCQIV/N3bgaWDV5kUmFTLKeN9DWBXdd3e5kJHsS
QpGhnp4XPGXla/L/Tj8PAKBjYcoj7vG68m8o5sazbml0nzCjlbiVe7YMUL7eD2ZW
0uPA/Qh/ScT+OhDwUELrg3fxd2DwHxloIlGZ0StHRLk2lamyYnm3Q3u8sGfRLjYL
v+IK7dJf4v5RacSYPOGbI6BJ9JR8WY8hHmw8BRh56Zo9U2OTJjZ/ARiNPr56qdBl
8bKBkD9DPQciP/BC21bsodxvKRlujzSG+K2huXj+k5Mv6z16LW0YxnOy7koMQcNT
7V8q6IWgRNJ+GZYK8hm+0/iUjeHEFAQAqLyjKgcxAQKBgQD10tGihQozSwbxxN7e
HOl4IVNawvb3svTv8GyrCCVqRJ/qQvZkXo4DjDMsTOmdx0zE9NhthHJLjHPMOOYq
XBUezzC/m1lBTsMyl4CdtoyauN29xa68wFPPhBMALphH2sgW3dXrO/I3Yw7h4dvs
wGPeEYRETRC+Qnyk7wAfvlLxgQKBgQDEjREM8Eg1xTFVWNkJJPegzzttAr5BTVNd
TfX6Cv/TUsxET8/Zh7Q0Wfif3EG6kiJYzNTBH6BRRQOKvqeuazMJf6/DHgQCngxS
mPTb5zZUajIL00Cg61GKyQBAZpB83iOyNKIXze2fGmxLjWc2//L4LX3b9Ao7vlRE
9xnMevL4SwKBgQC51sQG8j7w4hKA6k12azMRT1hdsDDWt6K2VfNBJWpruS+QAUmW
PWltQytYnViroATojRWlTdC+TpMoXAedFHofDZGT+RRz6+BjuedQ07XeLk3sbqsY
JOn3YqiepZsYD0zfBJv5Nxt5Rdj1aTNC+3tEYce1fvFedJMYeVqFpPO9gQKBgCBc
9ezCd7Fa2ceqzHnD+34gATHu3LLV758SYikcvIjoPjgVSC0SOirQka6Izs3QmBU1
DOcLtRMMoQusXuHKRuoOeztOauyfZ3oGM3Mt+/UkUz89NowIkzGd7Qutl6bn0Mrb
/cCbqL+k0yYRj2gv9qrEms+nvDOgIDIG2dmgePdHAoGAT1JTW9bjDfYc1zeRxHLw
CC9ndA2HUiW105zDNJcoBqIEP2VAtKfQXuTuNNg6iz+M6uTRXdtAICYsEvQrRnmW
1N0gw6WsXOyKvSp7Tm3tTRw4g3BQOPs+znNxfj1KBebscaK7JfUOT7Pi1qOkQgHb
ISMIiQRGPUEOf3AsxPOpzXU=
-----END PRIVATE KEY-----`;

const RSA_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvLzd/VDnr8zt9pHfSkO3
G0pUlaGJbYkIXXhma9+R9oETx2u0eZ+bSblq71FlA+PWLdjOW1SYtOngVZT5ZxJQ
8FRFQolE8YzgByHifgo16ogEmeKdCIlCLd48IETTMOo093BLa2BzDygm8xBcpV/y
qlxTUHdw2RH4vf5uulzbHcbdTf94I/DMlNUQX/yTmB8mu3GmDT+1xpL90iVEybjN
WEcIrhWGHYqEFkKeBU1hvPf038Lts07eKiBKZWjo7+ZESCPNmdPvVkx29GuIBlwX
p3824TB0DR0nhhFncXDuVzxDAUFSrnM0JwPa4ZX4M/xHdtUuk4Bp46wj/kb44jO4
ywIDAQAB
-----END PUBLIC KEY-----`;

function getRsaComponents() {
  const key = createPublicKey(RSA_PUBLIC_KEY);
  const jwk = key.export({ format: "jwk" });
  // JWK uses base64url encoding, but the SDK/NAPI expects standard base64.
  // Convert: base64url → bytes → standard base64
  const nStdBase64 = Buffer.from(jwk.n!, "base64url").toString("base64");
  const eStdBase64 = Buffer.from(jwk.e!, "base64url").toString("base64");
  return { n: nStdBase64, e: eStdBase64 };
}

async function generateSimulatedJwt(nonce: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", kid: "test-kid-001", typ: "JWT" };
  const payload = {
    iss: GOOGLE_ISS,
    azp: GOOGLE_AUD,
    aud: GOOGLE_AUD,
    sub: GOOGLE_SUB,
    email: "test-user@example.com",
    email_verified: true,
    nonce,
    given_name: "Test",
    family_name: "User",
    iat: now - 1,
    exp: now + 3600,
  };

  const encodedHeader = Buffer.from(JSON.stringify(header)).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = await promisify(cryptoSign)(
    "sha256",
    new Uint8Array(Buffer.from(`${encodedHeader}.${encodedPayload}`)),
    RSA_PRIVATE_KEY
  );
  return `${encodedHeader}.${encodedPayload}.${signature.toString("base64url")}`;
}

// ============================================================================
// Circuit config — must match the manifest-backed setup bundle.
// ============================================================================

async function getCircuitConfig() {
  // Read the staged bundle's config.json so n/k/tree_height match the CRS in use
  const fs = await import("fs");
  const path = await import("path");
  const { fileURLToPath } = await import("url");
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const configPath = path.resolve(__dirname, "../../repos/zkap-circuit-output/config.json");
  const raw = JSON.parse(fs.readFileSync(configPath, "utf-8"));
  return {
    maxJwtB64Len: raw.max_jwt_b64_len,
    maxPayloadB64Len: raw.max_payload_b64_len,
    maxAudLen: raw.max_aud_len,
    maxExpLen: raw.max_exp_len,
    maxIssLen: raw.max_iss_len,
    maxNonceLen: raw.max_nonce_len,
    maxSubLen: raw.max_sub_len,
    n: raw.n,
    k: raw.k,
    treeHeight: raw.tree_height,  // SDK treeHeight = circuit's tree_height directly
    numAudienceLimit: raw.num_audience_limit,
    claims: raw.claims,
    forbiddenString: raw.forbidden_string,
  };
}

// ============================================================================
// Crypto helpers (from repos/zkap-contracts/test/helpers/crypto.ts)
// ============================================================================

const BN254_FR = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const LIMB_WIDTH = 31;

function padAndStrToFieldsBN254(s: string, userMaxClaimLen: number, padChar: number): bigint[] {
  const nLimbs = Math.ceil(userMaxClaimLen / LIMB_WIDTH);
  const maxClaimLen = nLimbs * LIMB_WIDTH;
  if (s.length < maxClaimLen) s += String.fromCharCode(padChar).repeat(maxClaimLen - s.length);
  const bytes = new TextEncoder().encode(s);
  const out: bigint[] = [];
  for (let i = 0; i < bytes.length; i += LIMB_WIDTH) {
    const chunk = bytes.subarray(i, i + LIMB_WIDTH);
    let x = 0n;
    for (let j = 0; j < chunk.length; j++) x = (x << 8n) + BigInt(chunk[j]);
    out.push(x % BN254_FR);
  }
  return out;
}

function formattingModulorN(n: string | Uint8Array): string[] {
  const bytes = ethers.getBytes(n);
  const reversed = bytes.slice().reverse();
  const result: string[] = [];
  for (let i = 0; i < reversed.length; i += 8) {
    const chunk = reversed.slice(i, i + 8);
    let value = 0n;
    for (let j = 0; j < chunk.length; j++) value |= BigInt(chunk[j]) << (8n * BigInt(j));
    result.push(ethers.toBeHex(value));
  }
  return result;
}

function prepareLeafInput(iss: string, rsaN: string): string[] {
  const issFields = padAndStrToFieldsBN254(`"${iss}"`, 93, 0);
  const formatted = formattingModulorN(rsaN);
  const nDecimal = formatted.map((v) => ethers.toBigInt(v));
  return issFields.concat(nDecimal).map((v) => v.toString());
}

// ============================================================================
// Main test
// ============================================================================

async function main() {
  console.log("");
  console.log("==========================================");
  console.log("  E2E ZK Proof Test (with IdTokenSimulator)");
  console.log("==========================================");
  console.log("");

  const provider = getProvider();
  const deployer = getDeployer();
  const txSigner = getTxSigner();
  const addresses = loadContractAddresses();
  const { entryPoint, zkapFactory, merkleTree, zkOAuthVerifier } =
    getContracts(provider, deployer);
  const manifestDir = requireEnv("MANIFEST_DIR", "Set MANIFEST_DIR to your manifest-backed CRS bundle");

  const circuitConfig = await getCircuitConfig();
  const rsa = getRsaComponents();
  const rsaModHex = ethers.hexlify(Uint8Array.from(Buffer.from(rsa.n, "base64url")));

  console.log("  Circuit config: n=%d, k=%d, treeHeight=%d", circuitConfig.n, circuitConfig.k, circuitConfig.treeHeight);
  console.log("  manifestDir: %s", manifestDir);
  console.log("");

  // Track deployer nonce locally: Hardhat auto-mining can briefly return
  // the pre-mined tx count, causing the next deployer tx to reuse a nonce.
  let deployerNonce = await deployer.getNonce("latest");

  // --- Step 1: Generate hashes ---
  console.log("  [1/9] Generating hashes...");
  const leafInput = prepareLeafInput(GOOGLE_ISS, rsaModHex);
  const leafHash = await generateHash(leafInput);
  // One aud entry PER CREDENTIAL: the witness commits to the batch-shared
  // audience list built from all k JWTs, so registering with a single entry
  // makes the on-chain verifier revert InvalidAudienceList for k > 1.
  const { hAudList } = await generateAudHash(
    circuitConfig,
    Array(circuitConfig.k).fill(GOOGLE_AUD),
  );
  console.log("        leafHash: %s...", leafHash.substring(0, 20));
  console.log("        hAudList: %s...", hAudList.substring(0, 20));

  // --- Step 2: Insert into Merkle tree ---
  console.log("  [2/9] Inserting leaf into Merkle tree...");
  const leafBytes32 = ethers.zeroPadValue(ethers.toBeHex(leafHash, 32), 32);
  const pubkeyHash = ethers.sha256(ethers.toUtf8Bytes(rsaModHex));
  const insertTx = await merkleTree.insertCm(leafBytes32, pubkeyHash, {
    nonce: deployerNonce,
  });
  await insertTx.wait();
  deployerNonce++;
  const leafIndex = await merkleTree.getLeafIndex(leafBytes32);
  const root = await merkleTree.getRoot();
  const merklePath = await merkleTree.getMerklePath(leafIndex);
  const rootStr = ethers.toBigInt(root).toString();
  // Pass the on-chain getMerklePath() output verbatim. The SDK facade reorders
  // it into circuit order inside prove() (formatMerklePathForCircuit) — do NOT
  // reverse here, or the issuer-key Merkle membership constraint double-reverses.
  const pathStrs = (merklePath as string[]).map((x: string) =>
    ethers.toBigInt(x).toString()
  );
  console.log("        leafIndex: %s, root: %s...", leafIndex.toString(), rootStr.substring(0, 20));

  // --- Step 3: Generate anchor ---
  console.log("  [3/9] Generating anchor...");
  const secret = {
    sub: GOOGLE_SUB,
    iss: GOOGLE_ISS,
    aud: GOOGLE_AUD,
  };
  const paddedSecrets = Array(circuitConfig.n).fill(secret);
  const anchorResult = await generateAnchor(circuitConfig, paddedSecrets);
  const anchorForRegistration = anchorResult.evaluations;
  console.log("        evaluations length: %d", anchorForRegistration.length);

  // --- Step 4: Create wallet ---
  console.log("  [4/9] Creating wallet...");
  const zkKey = encodeZkOAuthRS256Key(
    circuitConfig.n, circuitConfig.k,
    hAudList, anchorForRegistration,
    addresses.merkleTree, addresses.zkOAuthVerifier
  );
  const encodedMasterKey = encodePrimitiveKeys(1, [zkKey]);

  const addrKey = encodeAddressKey(txSigner.address, addresses.addressKey);
  const encodedTxKey = encodePrimitiveKeys(1, [addrKey]);

  const salt = BigInt(Date.now());
  const walletAddress = await zkapFactory.calcAccountAddress(salt, encodedMasterKey, encodedTxKey);
  console.log("        wallet: %s", walletAddress);

  // Prefund from the deployer/funder account before creating the wallet.
  await (await deployer.sendTransaction({
    to: walletAddress,
    value: ethers.parseEther("2.0"),
    nonce: deployerNonce,
  })).wait();
  deployerNonce++;
  // Create
  await (await zkapFactory.createAccount(salt, encodedMasterKey, encodedTxKey, {
    nonce: deployerNonce,
  })).wait();
  deployerNonce++;

  const code = await provider.getCode(walletAddress);
  if (code === "0x") throw new Error("Wallet deployment failed");
  console.log("        ✓ Wallet deployed");

  // --- Step 5: Read anchor back from contract ---
  console.log("  [5/9] Reading anchor from contract...");
  const storedAnchor = await zkOAuthVerifier.getAnchor(0, walletAddress, 0);
  const anchorStrs = (storedAnchor as bigint[]).map((x: bigint) => x.toString());
  const anchorEvals = anchorStrs.slice(0, -1);
  console.log("        stored anchor length: %d (evals: %d + hanchor)", anchorStrs.length, anchorEvals.length);

  // --- Step 6: Build unsigned UserOp for updateTxKey ---
  console.log("  [6/9] Building updateTxKey UserOp...");
  const newSigner = ethers.Wallet.createRandom();
  const newTxKey = encodePrimitiveKeys(1, [encodeAddressKey(newSigner.address, addresses.addressKey)]);

  const network = loadNetworkConfig();
  const builder = new ZkapBuilder({
    chainId: network.chainId,
    entryPoint: addresses.entryPoint,
    enUrl: network.rpcUrl,
  });
  builder.setSender(walletAddress).setUpdateTxKeyCallData(newTxKey);
  await builder.autoFillUserOp();
  const userOpHash = builder.getUserOpHash();
  console.log("        userOpHash: %s...", userOpHash.substring(0, 20));

  // --- Step 7: Generate ZK nonce + JWT ---
  console.log("  [7/9] Generating JWT with ZK nonce...");
  const random = ethers.hexlify(ethers.randomBytes(31));
  const zkNonce = await generateHash([userOpHash, random]);
  const jwt = await generateSimulatedJwt(zkNonce);
  console.log("        zkNonce: %s...", zkNonce.substring(0, 20));
  console.log("        JWT length: %d", jwt.length);

  // --- Step 8: Generate ZK proof ---
  console.log("  [8/9] Generating ZK proof (this may take ~40 seconds)...");
  const k = circuitConfig.k;
  const proofRequest = {
    manifestDir,
    credentials: Array.from({ length: k }, () => ({
      jwt,
      rsaModulusB64: rsa.n,
      merklePath: pathStrs,
      merkleLeafIdx: Number(leafIndex),
    })),
    merkleRoot: rootStr,
    anchor: anchorEvals,
    hSignUserOp: userOpHash,
    random,
  };
  if (process.env.ZKAP_DUMP_PROOF_REQUEST) {
    const dumpPath = path.resolve(process.cwd(), ".zkap-e2e-proof-request.json");
    fs.writeFileSync(dumpPath, JSON.stringify({ circuitConfig, proofRequest }, null, 2));
    console.log("        proof request dumped: %s", dumpPath);
  }
  const proofOutput = await prove(circuitConfig, proofRequest);
  console.log("        ✓ Proof generated! (%d proofs)", proofOutput.proofs.length);

  // --- Step 9: Encode signature + submit ---
  console.log("  [9/9] Submitting UserOp with ZK signature...");
  const zkSig = ethers.AbiCoder.defaultAbiCoder().encode(
    ["uint256[6]", "uint256[]", "uint256[]", "uint256[8][]"],
    [proofOutput.sharedInputs, proofOutput.jwtExpList, proofOutput.partialRhsList, proofOutput.proofs]
  );
  builder.setSignature([0], [zkSig]);

  const receipt = await submitPackedUserOp(entryPoint, builder.getPackedUserOp(), deployer.address);
  console.log("        tx: %s", receipt.hash);
  console.log("        status: %s", receipt.status === 1 ? "SUCCESS" : "FAILED");

  if (receipt.status !== 1) throw new Error("TX key update via ZK proof FAILED");

  console.log("");
  console.log("  ============================================");
  console.log("  ✓ E2E ZK PROOF TEST PASSED!");
  console.log("  ============================================");
  console.log("  - Wallet created with ZkOAuth master key");
  console.log("  - TX key updated using Groth16 ZK proof");
  console.log("  - Proof verified on-chain by Groth16Verifier");
  console.log("  - New TX signer: %s", newSigner.address);
  console.log("");
}

main().catch((err) => {
  console.error("\n  ✗ E2E ZK TEST FAILED:", err.message);
  if (err.data) console.error("  Revert data:", err.data);
  process.exit(1);
});
