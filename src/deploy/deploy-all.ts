/**
 * ZKAP Quickstart — Contract Deployment Script
 *
 * This file is copied to repos/zkap-contracts/scripts/deploy-quickstart.ts
 * and run via: npx hardhat run scripts/deploy-quickstart.ts --network localhost
 *
 * Based on: test/helpers/ZkapRelatedContractDeployment.ts from baerae-zkap/zkap-contracts
 *
 * Deploys:
 *   1. EntryPoint (from @account-abstraction/contracts)
 *   2. PoseidonHashLib (library)
 *   3. Groth16Verifier (library, full path required)
 *   4. PoseidonMerkleTreeDirectory (linked with PoseidonHashLib, depth=16)
 *   5. AccountKeyZkOAuthRS256Verifier (linked with Groth16Verifier + PoseidonHashLib)
 *   6. AccountKeyAddress (no linking)
 *   7. ZkapAccountFactory(entryPoint)
 */

// @ts-ignore — this import only works inside Hardhat runtime
import { ethers } from "hardhat";
import fs from "fs";
import path from "path";

function loadCircuitDepth(): number {
  // The staged bundle's config.json carries tree_height (the SDK merkle path length).
  // The contract constructor expects depth = path length + 1 (it does `depth - 1` internally).
  // cwd is repos/zkap-contracts at deploy time (see scripts/05-deploy-contracts.sh).
  const configPath = path.resolve(process.cwd(), "../zkap-circuit-output/config.json");
  if (fs.existsSync(configPath)) {
    const config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
    if (typeof config.tree_height === "number") return config.tree_height + 1;
  }
  return 16; // default
}

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deploying with account:", deployer.address);
  console.log(
    "Balance:",
    ethers.formatEther(await ethers.provider.getBalance(deployer.address)),
    "ETH"
  );
  console.log("");

  // 1. EntryPoint (from @account-abstraction/contracts)
  console.log("  [1/7] Deploying EntryPoint...");
  const EntryPoint = await ethers.getContractFactory("EntryPoint", {
    libraries: {},
  });
  const entryPoint = await EntryPoint.deploy();
  await entryPoint.waitForDeployment();
  console.log("        EntryPoint:", entryPoint.target);

  // 2. PoseidonHashLib (library)
  console.log("  [2/7] Deploying PoseidonHashLib...");
  const PoseidonHashLib = await ethers.deployContract("PoseidonHashLib");
  await PoseidonHashLib.waitForDeployment();
  console.log("        PoseidonHashLib:", PoseidonHashLib.target);

  // 3. Groth16Verifier (library — full artifact path required)
  console.log("  [3/7] Deploying Groth16Verifier...");
  const Groth16Verifier = await ethers.deployContract(
    "contracts/Utils/Groth16Verifier.sol:Groth16Verifier"
  );
  await Groth16Verifier.waitForDeployment();
  console.log("        Groth16Verifier:", Groth16Verifier.target);

  // 4. PoseidonMerkleTreeDirectory (linked with PoseidonHashLib)
  //    Constructor depth must match circuit's tree_height
  const depth = loadCircuitDepth();
  console.log(`  [4/7] Deploying PoseidonMerkleTreeDirectory (depth=${depth})...`);
  const MerkleTreeFactory = await ethers.getContractFactory(
    "PoseidonMerkleTreeDirectory",
    { libraries: { PoseidonHashLib: PoseidonHashLib.target as string } }
  );
  const merkleTree = await MerkleTreeFactory.deploy(depth);
  await merkleTree.waitForDeployment();
  console.log("        PoseidonMerkleTreeDirectory:", merkleTree.target);

  // 5. AccountKeyZkOAuthRS256Verifier (linked with BOTH libraries)
  console.log("  [5/7] Deploying AccountKeyZkOAuthRS256Verifier...");
  const ZkVerifierFactory = await ethers.getContractFactory(
    "AccountKeyZkOAuthRS256Verifier",
    {
      libraries: {
        Groth16Verifier: Groth16Verifier.target as string,
        PoseidonHashLib: PoseidonHashLib.target as string,
      },
    }
  );
  const zkOAuthVerifier = await ZkVerifierFactory.deploy();
  await zkOAuthVerifier.waitForDeployment();
  console.log(
    "        AccountKeyZkOAuthRS256Verifier:",
    zkOAuthVerifier.target
  );

  // 6. AccountKeyAddress (no linking needed)
  console.log("  [6/7] Deploying AccountKeyAddress...");
  const addressKey = await ethers.deployContract("AccountKeyAddress");
  await addressKey.waitForDeployment();
  console.log("        AccountKeyAddress:", addressKey.target);

  // 7. ZkapAccountFactory
  console.log("  [7/7] Deploying ZkapAccountFactory...");
  const ZkapFactory = await ethers.getContractFactory("ZkapAccountFactory");
  const zkapFactory = await ZkapFactory.deploy(entryPoint.target);
  await zkapFactory.waitForDeployment();
  console.log("        ZkapAccountFactory:", zkapFactory.target);

  // Summary
  const addresses: Record<string, string> = {
    ENTRY_POINT_ADDRESS: entryPoint.target as string,
    ZKAP_FACTORY_ADDRESS: zkapFactory.target as string,
    MERKLE_TREE_ADDRESS: merkleTree.target as string,
    ZK_OAUTH_VERIFIER_ADDRESS: zkOAuthVerifier.target as string,
    ADDRESS_KEY_ADDRESS: addressKey.target as string,
  };

  console.log("");
  console.log("  ✓ All contracts deployed:");
  for (const [key, value] of Object.entries(addresses)) {
    console.log(`    ${key}=${value}`);
  }

  // Write to quickstart's .env file
  // When run via: cd repos/zkap-contracts && npx hardhat run scripts/deploy-quickstart.ts
  // process.cwd() = repos/zkap-contracts/, so ../../.env = project root .env
  const envPath = path.resolve(process.cwd(), "../../.env");
  const envLines = Object.entries(addresses)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  if (fs.existsSync(envPath)) {
    // Read existing .env content
    let envContent = fs.readFileSync(envPath, "utf-8");
    // Replace or append each address
    for (const [key, value] of Object.entries(addresses)) {
      const regex = new RegExp(`^${key}=.*$`, "m");
      if (regex.test(envContent)) {
        envContent = envContent.replace(regex, `${key}=${value}`);
      } else {
        envContent += `\n${key}=${value}`;
      }
    }
    fs.writeFileSync(envPath, envContent);
  } else {
    fs.writeFileSync(envPath, envLines + "\n");
  }
  console.log(`\n  → Addresses written to ${envPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
