/**
 * Step 02: Setup Merkle Tree
 *
 * Inserts every current Google JWKS RSA public key as a separate leaf into the
 * PoseidonMerkleTreeDirectory. The circuit's Merkle membership constraint must
 * hold for whichever key ended up signing the JWT consumed in step 07; Google
 * typically publishes two keys at once and rotates them, so inserting only one
 * would produce a silent VerificationFailed() whenever the JWT was signed by
 * the other. Step 07 picks the entry whose `kid` matches the JWT header.
 *
 * API (verified from PoseidonMerkleTreeDirectory.sol):
 *   insertCm(bytes32 cm, bytes32 pubkeyHash) — onlyOwner
 *   getMerklePath(uint256 idx) → bytes32[]
 *   getLeafIndex(bytes32 cm) → uint256
 *   getRoot() → bytes32
 *
 * pubkeyHash uses SHA256 (NOT Poseidon!) — verified from ZkOAuth.N3K3.e2e.test.ts
 */

import { ethers } from "ethers";
import { generateLeafHash } from "@baerae/zkap-zkp";
import { CIRCUIT_CONFIG } from "../config/circuit.js";
import { getContracts } from "../config/contracts.js";
import { getDeployer, getProvider } from "../utils/provider.js";
import https from "https";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Fetch Google's current JWKS and return ALL RSA keys.
 *
 * Google rotates JWKS and typically publishes 2 keys at a time — a JWT issued
 * right now may be signed by either one. The tree therefore has to contain
 * every live key so the circuit's Merkle inclusion constraint holds for
 * whichever key ends up signing the JWT consumed at step 07.
 */
async function fetchGoogleRsaKeys(): Promise<
  Array<{ kid: string; n: string; e: string }>
> {
  return new Promise((resolve, reject) => {
    https.get("https://www.googleapis.com/oauth2/v3/certs", (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          const jwks = JSON.parse(data);
          const rsaKeys = (jwks.keys || []).filter(
            (k: any) => k.kty === "RSA"
          );
          if (rsaKeys.length === 0) {
            reject(new Error("No RSA key in Google JWKS"));
            return;
          }
          resolve(
            rsaKeys.map((k: any) => ({ kid: k.kid, n: k.n, e: k.e }))
          );
        } catch (err) {
          reject(err);
        }
      });
      res.on("error", reject);
    });
  });
}

async function main() {
  console.log("");
  console.log("==========================================");
  console.log("  Step 02: Setup Merkle Tree");
  console.log("==========================================");
  console.log("");

  const provider = getProvider();
  const deployer = getDeployer();
  const { merkleTree } = getContracts(provider, deployer);

  // Fetch Google's RSA public keys (all of them — Google publishes 2 at a time)
  console.log("  [1/4] Fetching Google JWKS...");
  const rsaKeys = await fetchGoogleRsaKeys();
  console.log(`  → ${rsaKeys.length} RSA key(s) found:`);
  for (const k of rsaKeys) {
    console.log(`    - kid=${k.kid}`);
  }

  // Insert every JWKS key into the Merkle tree. Step 07 picks the entry that
  // matches the JWT's kid when building the proof.
  const entries: Array<{
    kid: string;
    n: string;
    e: string;
    rsaModulusHex: string;
    leafHash: string;
    pubkeyHash: string;
    leafIndex: string;
    merklePath: string[];
  }> = [];

  console.log("  [2/4] Hashing leaves...");
  const prepared = await Promise.all(rsaKeys.map(async (rsaKey) => {
    const rsaModulusHex = ethers.hexlify(
      Uint8Array.from(Buffer.from(rsaKey.n, "base64url"))
    );
    const rsaModStdB64 = Buffer.from(rsaKey.n, "base64url").toString("base64");
    const leafHash = await generateLeafHash(
      CIRCUIT_CONFIG,
      "https://accounts.google.com",
      rsaModStdB64
    );
    const pubkeyHash = ethers.sha256(ethers.toUtf8Bytes(rsaModulusHex));
    const leafBytes32 = ethers.zeroPadValue(ethers.toBeHex(leafHash, 32), 32);
    return { rsaKey, rsaModulusHex, leafHash, pubkeyHash, leafBytes32 };
  }));

  console.log("  [3/4] Inserting leaves into Merkle tree...");
  // Selectors of "already present" custom errors from
  // PoseidonMerkleTreeDirectory — ethers surfaces these as hex data, not names.
  const ALREADY_EXISTS_SELECTORS = new Set([
    "0x145718a7", // CommitmentAlreadyExists()
    "0x9fccf4f4", // PubkeyHashAlreadyExists()
  ]);
  // Track nonce locally: `getNonce("pending")` lags under hardhat
  // auto-mining (the RPC returns txCount from before the just-mined block
  // is committed), so the next iteration re-sends with the previous nonce.
  // Fetch once, then increment on each successful submit.
  let nonce = await deployer.getNonce("latest");
  for (const p of prepared) {
    try {
      const tx = await merkleTree.insertCm(p.leafBytes32, p.pubkeyHash, {
        nonce,
      });
      await tx.wait();
      nonce++;
      console.log(`    + inserted kid=${p.rsaKey.kid}`);
    } catch (err: any) {
      const errorData: string | undefined =
        err?.data ?? err?.info?.error?.data?.data ?? err?.error?.data;
      const msg = String(err?.message ?? err);
      const matchedSelector =
        (typeof errorData === "string" &&
          ALREADY_EXISTS_SELECTORS.has(errorData.slice(0, 10))) ||
        ALREADY_EXISTS_SELECTORS.has(
          (msg.match(/0x[0-9a-fA-F]{8}/)?.[0] ?? "").toLowerCase()
        ) ||
        /CommitmentAlreadyExists|PubkeyHashAlreadyExists/.test(msg);
      if (matchedSelector) {
        // estimateGas reverted before the tx was broadcast, so nonce
        // isn't consumed — don't increment.
        console.log(`    · already present kid=${p.rsaKey.kid}`);
      } else {
        throw err;
      }
    }
  }

  console.log("  [4/4] Collecting Merkle paths...");
  for (const p of prepared) {
    const leafIndex: bigint = await merkleTree.getLeafIndex(p.leafBytes32);
    const merklePath = await merkleTree.getMerklePath(leafIndex);
    // Save the on-chain getMerklePath() output verbatim. The SDK facade reorders
    // it into circuit order inside prove() (formatMerklePathForCircuit);
    // 07-update-tx-key passes this saved path straight through, so do NOT reverse
    // here — a reverse here plus the facade reorder would double-reverse.
    const pathStrs = (merklePath as string[]).map((x: string) =>
      ethers.toBigInt(x).toString()
    );
    entries.push({
      kid: p.rsaKey.kid,
      n: p.rsaKey.n,
      e: p.rsaKey.e,
      rsaModulusHex: p.rsaModulusHex,
      leafHash: p.leafHash,
      pubkeyHash: p.pubkeyHash,
      leafIndex: leafIndex.toString(),
      merklePath: pathStrs,
    });
  }

  const root = await merkleTree.getRoot();
  const rootStr = ethers.toBigInt(root).toString();

  const outputPath = path.resolve(__dirname, "../../.zkap-merkle.json");
  const output = {
    root: rootStr,
    entries,
    // Backwards-compat: older step scripts referenced these top-level fields
    // when only one key was tracked. They now reflect the first entry.
    rsaKey: { kid: entries[0].kid, n: entries[0].n, e: entries[0].e },
    rsaModulusHex: entries[0].rsaModulusHex,
    leafHash: entries[0].leafHash,
    pubkeyHash: entries[0].pubkeyHash,
    leafIndex: entries[0].leafIndex,
    merklePath: entries[0].merklePath,
  };
  fs.writeFileSync(outputPath, JSON.stringify(output, null, 2));

  console.log("");
  console.log(`  ✓ Merkle tree setup complete`);
  console.log(`    root: ${rootStr.substring(0, 20)}...`);
  console.log(`    leaves: ${entries.length}`);
  for (const e of entries) {
    console.log(`      kid=${e.kid}  leafIndex=${e.leafIndex}`);
  }
  console.log(`    Saved to ${outputPath}`);
  console.log("");
  console.log("  Next step: npm run step:anchor");
  console.log("");
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
