/**
 * Step 06: Get Google OAuth Token (standalone test)
 *
 * This step is also called internally by step 07 (update-tx-key).
 * Run it standalone to test the OAuth flow and verify your Google Cloud setup.
 *
 * The OAuth flow requires a specific nonce = Poseidon(userOpHash, random).
 * When run standalone, it uses a test nonce. When called from step 07,
 * the real nonce is computed from the UserOp hash.
 */

import { getOAuthToken } from "../oauth/server.js";
import { loadOAuthConfig } from "../config/env.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  console.log("");
  console.log("==========================================");
  console.log("  Step 06: Google OAuth Login");
  console.log("==========================================");
  console.log("");

  const config = loadOAuthConfig();

  // Use a test nonce for standalone testing
  const testNonce = "test_nonce_" + Date.now().toString();
  console.log(`  Client ID: ${config.clientId.substring(0, 30)}...`);
  console.log(`  Port: ${config.redirectPort}`);
  console.log(`  Nonce: ${testNonce} (test mode)`);
  console.log("");
  console.log("  Waiting for Google login...");

  const result = await getOAuthToken(
    config.clientId,
    config.clientSecret,
    testNonce,
    config.redirectPort
  );

  console.log("");
  console.log("  ✓ OAuth login successful!");
  console.log(`    sub: ${result.sub}`);
  console.log(`    iss: ${result.iss}`);
  console.log(`    aud: ${result.aud}`);
  console.log(`    nonce: ${result.nonce}`);
  console.log(`    kid: ${result.kid}`);
  console.log(`    RSA modulus: ${result.rsaModulusBase64.substring(0, 30)}...`);
  console.log(`    JWT (first 50 chars): ${result.idToken.substring(0, 50)}...`);

  // Save for reference
  const outputPath = path.resolve(__dirname, "../../.zkap-oauth.json");
  fs.writeFileSync(
    outputPath,
    JSON.stringify(
      {
        sub: result.sub,
        iss: result.iss,
        aud: result.aud,
        kid: result.kid,
        rsaModulusBase64: result.rsaModulusBase64,
        note: "JWT not saved for security. Re-run OAuth when needed.",
      },
      null,
      2
    )
  );

  console.log(`    Saved to ${outputPath}`);
  console.log("");
  console.log("  Next step: npm run step:update-key");
  console.log("");
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
