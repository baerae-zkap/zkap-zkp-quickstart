// Worker-thread entry: runs exactly one prove() against the captured request.
// Each worker blocks its own thread inside the sync NAPI call, so K workers
// model K concurrent prove requests in one process (shared native pk cache).
import { parentPort, workerData } from "node:worker_threads";
import { readFileSync } from "node:fs";
import { prove } from "@baerae/zkap-zkp/node";

const { requestPath, label } = workerData;
const { circuitConfig, proofRequest } = JSON.parse(
  readFileSync(requestPath, "utf8"),
);

const t0 = performance.now();
try {
  const out = await prove(circuitConfig, proofRequest);
  const wallMs = performance.now() - t0;
  parentPort.postMessage({
    ok: true,
    label,
    wallMs,
    timing: out.timing,
    proofs: out.proofs.length,
  });
} catch (err) {
  parentPort.postMessage({ ok: false, label, error: String(err) });
}
