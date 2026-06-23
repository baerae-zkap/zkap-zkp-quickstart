/**
 * Contract ABI and address loader.
 *
 * Reads compiled artifacts from repos/zkap-contracts/artifacts/
 * and deployed addresses from .env.
 */

import fs from "fs";
import path from "path";
import { ethers } from "ethers";
import { fileURLToPath } from "url";
import { loadContractAddresses } from "./env.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTIFACTS_DIR = path.resolve(
  __dirname,
  "../../repos/zkap-contracts/artifacts/contracts"
);

function loadAbi(contractPath: string, contractName: string): ethers.InterfaceAbi {
  const artifactPath = path.join(
    ARTIFACTS_DIR,
    contractPath,
    `${contractName}.json`
  );
  if (!fs.existsSync(artifactPath)) {
    console.error(
      `\n  ❌ Artifact not found: ${artifactPath}\n  Run: npm run setup:contracts\n`
    );
    process.exit(1);
  }
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf-8"));
  return artifact.abi;
}

export function getEntryPointAbi() {
  // EntryPoint comes from @account-abstraction/contracts
  const epArtifact = path.resolve(
    __dirname,
    "../../repos/zkap-contracts/artifacts/@account-abstraction/contracts/core/EntryPoint.sol/EntryPoint.json"
  );
  if (!fs.existsSync(epArtifact)) {
    console.error(
      `\n  ❌ EntryPoint artifact not found.\n  Run: npm run setup:contracts\n`
    );
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(epArtifact, "utf-8")).abi;
}

export function getZkapAccountAbi() {
  return loadAbi("ZkapAccount.sol", "ZkapAccount");
}

export function getZkapFactoryAbi() {
  return loadAbi("ZkapAccountFactory.sol", "ZkapAccountFactory");
}

export function getMerkleTreeAbi() {
  return loadAbi(
    "AccountKey/Primitive/Zksnark/PoseidonMerkleTreeDirectory.sol",
    "PoseidonMerkleTreeDirectory"
  );
}

export function getZkOAuthVerifierAbi() {
  return loadAbi(
    "AccountKey/Primitive/Zksnark/AccountKeyZkOAuthRS256Verifier.sol",
    "AccountKeyZkOAuthRS256Verifier"
  );
}

export function getAddressKeyAbi() {
  return loadAbi(
    "AccountKey/Primitive/Address/AccountKeyAddress.sol",
    "AccountKeyAddress"
  );
}

export function getContracts(provider: ethers.Provider, signer?: ethers.Signer) {
  const addresses = loadContractAddresses();
  const signerOrProvider = signer || provider;

  return {
    entryPoint: new ethers.Contract(
      addresses.entryPoint,
      getEntryPointAbi(),
      signerOrProvider
    ),
    zkapFactory: new ethers.Contract(
      addresses.zkapFactory,
      getZkapFactoryAbi(),
      signerOrProvider
    ),
    merkleTree: new ethers.Contract(
      addresses.merkleTree,
      getMerkleTreeAbi(),
      signerOrProvider
    ),
    zkOAuthVerifier: new ethers.Contract(
      addresses.zkOAuthVerifier,
      getZkOAuthVerifierAbi(),
      signerOrProvider
    ),
    addressKey: new ethers.Contract(
      addresses.addressKey,
      getAddressKeyAbi(),
      signerOrProvider
    ),
    addresses,
  };
}
