/**
 * Environment variable loader and validator.
 *
 * Loads from .env file and validates required variables are present.
 * Provides clear error messages pointing to which step is missing.
 */

import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

export function requireEnv(name: string, hint?: string): string {
  const value = process.env[name];
  if (!value) {
    const msg = hint
      ? `Missing ${name}. ${hint}`
      : `Missing required environment variable: ${name}. Check your .env file.`;
    console.error(`\n  ❌ ${msg}\n`);
    process.exit(1);
  }
  return value;
}

export function optionalEnv(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

export function loadNetworkConfig() {
  return {
    rpcUrl: optionalEnv("RPC_URL", "http://localhost:8545"),
    chainId: parseInt(optionalEnv("CHAIN_ID", "8216")),
  };
}

export function loadPrivateKeys() {
  return {
    deployer: requireEnv(
      "DEPLOYER_PRIVATE_KEY",
      "Set in .env or run: cp .env.example .env"
    ),
    txSigner: requireEnv(
      "TX_SIGNER_PRIVATE_KEY",
      "Set in .env or run: cp .env.example .env"
    ),
  };
}

export function loadContractAddresses() {
  return {
    entryPoint: requireEnv(
      "ENTRY_POINT_ADDRESS",
      "Run deploy first: npm run deploy"
    ),
    zkapFactory: requireEnv(
      "ZKAP_FACTORY_ADDRESS",
      "Run deploy first: npm run deploy"
    ),
    merkleTree: requireEnv(
      "MERKLE_TREE_ADDRESS",
      "Run deploy first: npm run deploy"
    ),
    zkOAuthVerifier: requireEnv(
      "ZK_OAUTH_VERIFIER_ADDRESS",
      "Run deploy first: npm run deploy"
    ),
    addressKey: requireEnv(
      "ADDRESS_KEY_ADDRESS",
      "Run deploy first: npm run deploy"
    ),
  };
}

export function loadOAuthConfig() {
  return {
    clientId: requireEnv(
      "GOOGLE_CLIENT_ID",
      "See docs/05-google-oauth-setup.md"
    ),
    clientSecret: requireEnv(
      "GOOGLE_CLIENT_SECRET",
      "See docs/05-google-oauth-setup.md"
    ),
    redirectPort: parseInt(optionalEnv("OAUTH_REDIRECT_PORT", "3002")),
  };
}

export function loadCircuitArtifacts() {
  return {
    manifestDir: requireEnv(
      "MANIFEST_DIR",
      "Set MANIFEST_DIR to a manifest-backed zkap-circuit bundle containing manifest.json, pk.bin, vk.bin, pvk.bin, config.json, circuit.ar1cs, Groth16Verifier.sol, and witness_gen.wasm"
    ),
  };
}
