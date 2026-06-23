/**
 * ZK Circuit Configuration
 *
 * SDK functions (generateLeafHash, generateAudHash, generateAnchor, prove)
 * require a JsCircuitConfig as the first argument.
 *
 * Circuit parameters — single source of truth is the *staged* bundle's
 * `repos/zkap-circuit-output/config.json`, written by either
 * `npm run download:artifacts` (a released shape: 1-of-1 / 3-of-3) or
 * `npm run build:circuit` (any config you pass):
 *   config.json `tree_height` = SDK Merkle path length (e.g. 15)
 *   Contract constructor `depth` = `tree_height + 1` (e.g. 16) — derived by src/deploy/deploy-all.ts
 *
 * n, k, tree_height, ... are loaded dynamically, so 1-of-1, 3-of-3, or a custom
 * build all work without code changes. Stage a bundle (02a/02b) before any step.
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CIRCUIT_CONFIG_PATH = path.resolve(__dirname, "../../repos/zkap-circuit-output/config.json");
if (!fs.existsSync(CIRCUIT_CONFIG_PATH)) {
  throw new Error(
    `Staged circuit config not found at ${CIRCUIT_CONFIG_PATH}. ` +
      `Stage a bundle first: npm run download:artifacts (1-of-1 / 3-of-3) ` +
      `or npm run build:circuit (any config).`
  );
}
const RAW_CONFIG = JSON.parse(fs.readFileSync(CIRCUIT_CONFIG_PATH, "utf-8")) as {
  max_jwt_b64_len: number;
  max_payload_b64_len: number;
  max_aud_len: number;
  max_exp_len: number;
  max_iss_len: number;
  max_nonce_len: number;
  max_sub_len: number;
  n: number;
  k: number;
  tree_height: number;
  num_audience_limit: number;
  claims: string[];
  forbidden_string: string;
};

export interface CircuitConfig {
  maxJwtB64Len: number;
  maxPayloadB64Len: number;
  maxAudLen: number;
  maxExpLen: number;
  maxIssLen: number;
  maxNonceLen: number;
  maxSubLen: number;
  n: number;
  k: number;
  treeHeight: number;
  numAudienceLimit: number;
  claims: string[];
  forbiddenString: string;
}

export const CIRCUIT_CONFIG: CircuitConfig = {
  maxJwtB64Len: RAW_CONFIG.max_jwt_b64_len,
  maxPayloadB64Len: RAW_CONFIG.max_payload_b64_len,
  maxAudLen: RAW_CONFIG.max_aud_len,
  maxExpLen: RAW_CONFIG.max_exp_len,
  maxIssLen: RAW_CONFIG.max_iss_len,
  maxNonceLen: RAW_CONFIG.max_nonce_len,
  maxSubLen: RAW_CONFIG.max_sub_len,
  n: RAW_CONFIG.n,
  k: RAW_CONFIG.k,
  treeHeight: RAW_CONFIG.tree_height,
  numAudienceLimit: RAW_CONFIG.num_audience_limit,
  claims: RAW_CONFIG.claims,
  forbiddenString: RAW_CONFIG.forbidden_string,
};
