/**
 * Ethers provider and signer utilities.
 */

import { ethers, FetchRequest } from "ethers";
import http from "node:http";
import https from "node:https";
import { loadNetworkConfig, loadPrivateKeys } from "../config/env.js";

/**
 * Build a JsonRpcProvider with HTTP keep-alive explicitly disabled.
 *
 * Why: hardhat node's JSON-RPC server (Node.js http.Server) closes idle
 * sockets after its default `keepAliveTimeout` (~5s). Step 07 has a ~40s
 * gap between reading the anchor (RPC) and submitting the UserOp (RPC)
 * while the ZK proof is generated off-chain. During that gap hardhat
 * closes the socket, but ethers's undici-based connection pool still
 * considers it alive; the next write hits a half-closed socket and the
 * client reads a TCP RST as `ECONNRESET`.
 *
 * Forcing keepAlive:false makes ethers open a fresh TCP connection per
 * RPC call, eliminating the stale-socket race. Against a local node the
 * extra handshake cost per call is negligible (sub-millisecond).
 */
export function getProvider(): ethers.JsonRpcProvider {
  const { rpcUrl } = loadNetworkConfig();
  const fetchReq = new FetchRequest(rpcUrl);
  const agent = rpcUrl.startsWith("https:")
    ? new https.Agent({ keepAlive: false })
    : new http.Agent({ keepAlive: false });
  fetchReq.getUrlFunc = FetchRequest.createGetUrlFunc({ agent });
  return new ethers.JsonRpcProvider(fetchReq);
}

export function getDeployer(): ethers.Wallet {
  const { deployer } = loadPrivateKeys();
  return new ethers.Wallet(deployer, getProvider());
}

export function getTxSigner(): ethers.Wallet {
  const { txSigner } = loadPrivateKeys();
  return new ethers.Wallet(txSigner, getProvider());
}
