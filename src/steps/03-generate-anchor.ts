/**
 * Step 03: Generate Anchor Commitment
 *
 * The anchor binds the user's OAuth identity (sub, iss, aud) to the wallet.
 * It's a polynomial evaluation used in the ZK circuit to prove ownership
 * without revealing the actual credentials.
 *
 * For the staged circuit, generateAnchor() needs n secrets. Since the
 * quickstart uses a single Google account, we pad by repeating the same secret.
 *
 * Anchor semantics (verified from ZkOAuth.N3K3.e2e.test.ts):
 *   - generateAnchor() returns { evaluations: string[] }
 *   - Pass evaluations directly to contract register() → contract computes hanchor
 *   - After registration, getAnchor() returns [...evals, hanchor] (hanchor appended)
 *   - For prove(): pass anchorEvals = storedAnchor.slice(0,-1)
 */

import { generateAnchor } from "@baerae/zkap-zkp";
import { CIRCUIT_CONFIG } from "../config/circuit.js";
import { loadOAuthConfig } from "../config/env.js";
import { getOAuthToken } from "../oauth/server.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  console.log("");
  console.log("==========================================");
  console.log("  Step 03: Generate Anchor");
  console.log("==========================================");
  console.log("");

  const oauthConfig = loadOAuthConfig();

  // The anchor binds the user's actual Google identity (sub, iss, aud) to the wallet.
  // Therefore we must obtain the real `sub` via OAuth login BEFORE generating the anchor.
  // The nonce is irrelevant here — anchor generation only uses sub/iss/aud — but Google
  // requires it as part of the OAuth URL, so we pass a placeholder. The JWT is discarded.
  // Step 07 performs a separate OAuth login because its nonce must equal
  // Poseidon(userOpHash, random) for ZK proof binding.
  console.log("  Opening Google OAuth in your browser...");
  console.log("  (Required to bind your Google identity to the wallet anchor)");
  console.log("");
  const placeholderNonce = "0x" + "00".repeat(32);
  const oauthResult = await getOAuthToken(
    oauthConfig.clientId,
    oauthConfig.clientSecret,
    placeholderNonce,
    oauthConfig.redirectPort
  );
  console.log("");
  console.log(`  → sub: ${oauthResult.sub}`);
  console.log(`  → iss: ${oauthResult.iss}`);
  console.log(`  → aud: ${oauthResult.aud}`);
  console.log("");

  // Generate the anchor from raw OAuth claim values.
  const secret = {
    sub: oauthResult.sub,
    iss: oauthResult.iss,
    aud: oauthResult.aud,
  };

  // Pad to n: generateAnchor needs n secrets (one per slot), not k.
  const paddedSecrets = Array(CIRCUIT_CONFIG.n).fill(secret);

  console.log(`  → Generating anchor (n=${CIRCUIT_CONFIG.n}, padded from 1 account)...`);
  const result = await generateAnchor(CIRCUIT_CONFIG, paddedSecrets);
  const evaluations = result.evaluations;

  console.log(`  → evaluations length: ${evaluations.length}`);
  console.log(`  → first eval: ${evaluations[0]?.substring(0, 20)}...`);

  // Save for later steps
  const outputPath = path.resolve(__dirname, "../../.zkap-anchor.json");
  const output = {
    sub: oauthResult.sub,
    iss: oauthResult.iss,
    aud: oauthResult.aud,
    secrets: paddedSecrets,
    evaluations,
    note: "Pass evaluations to encodeZkOAuthRS256Key(). For prove(), read back from getAnchor() and pass anchorEvals=.slice(0,-1).",
  };
  fs.writeFileSync(outputPath, JSON.stringify(output, null, 2));

  console.log("");
  console.log(`  ✓ Anchor generated`);
  console.log(`    Saved to ${outputPath}`);
  console.log("");
  console.log("  Next step: npm run step:wallet");
  console.log("");
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
