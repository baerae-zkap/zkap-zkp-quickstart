/**
 * Key encoding utilities.
 *
 * Raw ABI encoding matching the patterns from:
 *   baerae-zkap/zkap-contracts → test/helpers/accountKeyHelper.ts
 *
 * These encode keys for ZkapAccount.initialize(encodedMasterKey, encodedTxKey)
 * where each encoded key = abi.encode(uint8 threshold, address[] logicList, bytes[] initDataList, uint8[] weightList)
 */

import { ethers } from "ethers";

export interface PrimitiveKeyData {
  logicAddress: string;
  initData: string;
  weight: number;
}

/**
 * Encode an AddressKey (simple EOA signer).
 *
 * AccountKeyAddress.register(KeyPurpose, bytes initData)
 * where initData = abi.encode(address signer)
 */
export function encodeAddressKey(
  signerAddress: string,
  logicContract: string,
  weight: number = 1
): PrimitiveKeyData {
  const initData = ethers.AbiCoder.defaultAbiCoder().encode(
    ["address"],
    [signerAddress]
  );
  return { logicAddress: logicContract, initData, weight };
}

/**
 * Encode a ZkOAuth RS256 key (ZK proof-based OAuth signer).
 *
 * AccountKeyZkOAuthRS256Verifier.register(KeyPurpose, bytes initData)
 * where initData = abi.encode(bytes encoded, address directory)
 *       encoded  = abi.encode(uint256 n, uint256 k, uint256 hAudList, uint256[] anchor)
 *
 * ANCHOR SEMANTICS (verified from ZkOAuth.N3K3.e2e.test.ts):
 *   - The `anchor` parameter is the raw evaluations WITHOUT hanchor.
 *   - The contract computes hanchor on-chain via PoseidonHash chain.
 *   - After registration, getAnchor() returns [...evals, hanchor] (hanchor appended).
 *
 * `generateAnchor()` returns exactly `n - k + 1` evaluations. Verify after
 * registration by checking that getAnchor() returns one extra element with
 * hanchor appended.
 */
export function encodeZkOAuthRS256Key(
  n: number,
  k: number,
  hAudList: string,
  anchor: string[],
  merkleTreeDirectory: string,
  logicContract: string,
  weight: number = 1
): PrimitiveKeyData {
  const innerEncoded = ethers.AbiCoder.defaultAbiCoder().encode(
    ["uint256", "uint256", "uint256", "uint256[]"],
    [n, k, hAudList, anchor]
  );
  const initData = ethers.AbiCoder.defaultAbiCoder().encode(
    ["bytes", "address"],
    [innerEncoded, merkleTreeDirectory]
  );
  return { logicAddress: logicContract, initData, weight };
}

/**
 * Combine primitive keys into an encoded master or TX key.
 *
 * ZkapAccount.initialize(bytes encodedMasterKey, bytes encodedTxKey)
 * Each = abi.encode(uint8 threshold, address[] logicList, bytes[] initDataList, uint8[] weightList)
 */
export function encodePrimitiveKeys(
  threshold: number,
  keys: PrimitiveKeyData[]
): string {
  return ethers.AbiCoder.defaultAbiCoder().encode(
    ["uint8", "address[]", "bytes[]", "uint8[]"],
    [
      threshold,
      keys.map((k) => k.logicAddress),
      keys.map((k) => k.initData),
      keys.map((k) => k.weight),
    ]
  );
}
