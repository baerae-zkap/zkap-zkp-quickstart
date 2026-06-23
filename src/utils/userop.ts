/**
 * Centralised loader for `@baerae/zkap-aa` plus the one quickstart-specific
 * helper that doesn't fit anywhere in the SDK.
 *
 * The classes (`ZkapBuilder`, `ZkapCreator`, `AddressKeySigner`) and the
 * `PrimitiveAccountKeyTypes` constant are re-exported as-is — step scripts
 * call `new ZkapBuilder(...)` etc. directly, so this file does not introduce
 * any factory wrappers around the SDK.
 *
 * `submitPackedUserOp` is the only added helper: it sends a built UserOp
 * straight to `EntryPoint.handleOps` so the quickstart can run without an
 * external bundler (`BundlerClient` is the SDK's bundler-aware path).
 */

import { ethers } from "ethers";
import { createRequire } from "module";
import type {
  ZkapBuilder as ZkapBuilderType,
  ZkapCreator as ZkapCreatorType,
  AddressKeySigner as AddressKeySignerType,
  PackedUserOperation,
} from "@baerae/zkap-aa";

/**
 * @baerae/zkap-aa@0.1.4's ESM build imports JSON ABIs without `with { type:
 * "json" }`, which Node 22+ rejects. `createRequire` picks up the working
 * CJS build instead. Drop this shim once the SDK ships a fixed ESM build.
 */
const sdkRequire = createRequire(import.meta.url);
const sdkPkg = sdkRequire("@baerae/zkap-aa");

export const ZkapBuilder = sdkPkg.ZkapBuilder as new (config: {
  chainId: number;
  entryPoint: string;
  enUrl: string;
}) => ZkapBuilderType;

export const ZkapCreator = sdkPkg.ZkapCreator as new (config: {
  chainId: number;
  entryPoint: string;
  zkapFactory: string;
  enUrl: string;
  salt: string;
  encodedMasterKey: string;
  encodedTxKey: string;
}) => ZkapCreatorType;

export const AddressKeySigner = sdkPkg.AddressKeySigner as new (
  privateKeys: string[]
) => AddressKeySignerType;

export const PrimitiveAccountKeyTypes =
  sdkPkg.PrimitiveAccountKeyTypes as typeof import("@baerae/zkap-aa").PrimitiveAccountKeyTypes;

/**
 * Convert the SDK's PackedUserOperation (string-typed) into the positional
 * tuple ethers needs to call `EntryPoint.handleOps`.
 */
function packedUserOpToTuple(p: PackedUserOperation): unknown[] {
  return [
    p.sender,
    p.nonce,
    p.initCode,
    p.callData,
    p.accountGasLimits,
    p.preVerificationGas,
    p.gasFees,
    p.paymasterAndData,
    p.signature,
  ];
}

/**
 * Submit a SDK-built PackedUserOperation directly to the EntryPoint,
 * bypassing the bundler stack (the quickstart runs against a hardhat node).
 *
 * Caller is responsible for setting gas fields on the UserOp (the SDK's
 * autoFillUserOp underestimates ZkapAccount + Groth16 verification cost).
 * A fixed outer `gasLimit` is passed so ethers skips its internal
 * `eth_estimateGas`, keeping this to a single heavy RPC round-trip.
 *
 * Stale-socket defence lives in `provider.ts` (`keepAlive: false`), so this
 * path does not need retry logic around ECONNRESET.
 */
export async function submitPackedUserOp(
  entryPoint: ethers.Contract,
  packed: PackedUserOperation,
  beneficiary: string
): Promise<ethers.TransactionReceipt> {
  const tuple = packedUserOpToTuple(packed);
  const tx = await entryPoint.handleOps(
    [tuple],
    beneficiary,
    { gasLimit: 10_000_000n }
  );
  const receipt = await tx.wait();
  if (!receipt) throw new Error("Transaction failed: no receipt");
  return receipt;
}
