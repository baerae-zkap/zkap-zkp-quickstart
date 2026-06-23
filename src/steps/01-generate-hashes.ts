/**
 * Step 01: Generate Leaf Hash and Audience Hash
 *
 * - leafHash: Poseidon hash of (padded issuer + formatted RSA modulus)
 *   Used for Merkle tree insertion in step 02.
 *
 * - hAudList: Poseidon hash of allowed audience values (Google Client IDs)
 *   Used for ZkOAuth key registration and on-chain verification.
 *
 * Packages: @baerae/zkap-zkp (generateLeafHash, generateAudHash)
 */

import { generateLeafHash, generateAudHash } from "@baerae/zkap-zkp";
import { CIRCUIT_CONFIG } from "../config/circuit.js";
import { requireEnv } from "../config/env.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  console.log("");
  console.log("==========================================");
  console.log("  Step 01: Generate Hashes");
  console.log("==========================================");
  console.log("");

  const googleClientId = requireEnv(
    "GOOGLE_CLIENT_ID",
    "See docs/05-google-oauth-setup.md"
  );

  // For the quickstart, we use Google as the OAuth provider.
  // The issuer for Google OAuth is always "https://accounts.google.com".
  const issuer = "https://accounts.google.com";

  // NOTE: The RSA public key must be fetched from Google's JWKS endpoint.
  // For now, we generate the aud hash which doesn't require the RSA key.
  // The leaf hash will be generated in step 02 after we have the RSA key.

  // Generate audience hash from the raw Google Client ID.
  console.log("  [1/2] Generating audience hash...");
  const audResult = await generateAudHash(CIRCUIT_CONFIG, [googleClientId]);
  console.log(`  → hAudList: ${audResult.hAudList}`);
  console.log(`  → audHashes: [${audResult.audHashes.join(", ")}]`);

  // Save results for subsequent steps
  const outputPath = path.resolve(__dirname, "../../.zkap-hashes.json");
  const output = {
    issuer,
    googleClientId,
    hAudList: audResult.hAudList,
    audHashes: audResult.audHashes,
  };
  fs.writeFileSync(outputPath, JSON.stringify(output, null, 2));

  console.log("");
  console.log(`  ✓ Hashes saved to ${outputPath}`);
  console.log("");
  console.log("  Next step: npm run step:merkle");
  console.log("");
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
