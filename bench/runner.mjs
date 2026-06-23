// Prove benchmark runner.
//   node bench/runner.mjs --mode serial   --n 3
//   node bench/runner.mjs --mode parallel --k 3
//
// Always does one warm-up prove on the main thread first (cold artifact load),
// then emits JSONL events on stdout. An external orchestrator samples RSS;
// the PHASE events let it attribute the peak to the measured window.
import { Worker } from "node:worker_threads";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { prove } from "@baerae/zkap-zkp/node";

const __dirname = dirname(fileURLToPath(import.meta.url));
const requestPath = join(__dirname, "..", ".zkap-e2e-proof-request.json");
const { circuitConfig, proofRequest } = JSON.parse(
  readFileSync(requestPath, "utf8"),
);

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((a, i, all) => (a.startsWith("--") ? [a.slice(2), all[i + 1]] : null))
    .filter(Boolean),
);
const mode = args.mode ?? "serial";
const n = Number(args.n ?? 3);
const k = Number(args.k ?? 2);

const emit = (obj) => console.log(JSON.stringify({ at: Date.now(), ...obj }));

async function proveOnce(label) {
  const t0 = performance.now();
  const out = await prove(circuitConfig, proofRequest);
  const wallMs = performance.now() - t0;
  emit({ event: "prove", label, wallMs, timing: out.timing });
  return wallMs;
}

function proveInWorker(label) {
  return new Promise((resolve, reject) => {
    const w = new Worker(join(__dirname, "worker.mjs"), {
      workerData: { requestPath, label },
    });
    w.on("message", (msg) => {
      if (msg.ok) {
        emit({ event: "prove", label: msg.label, wallMs: msg.wallMs, timing: msg.timing });
        resolve(msg);
      } else {
        reject(new Error(`${msg.label}: ${msg.error}`));
      }
    });
    w.on("error", reject);
  });
}

emit({ event: "start", mode, n, k, pid: process.pid });

// Warm-up: cold artifact load + one prove. Native cache retains pk/matrices.
emit({ event: "phase", phase: "warmup:start" });
await proveOnce("warmup");
emit({ event: "phase", phase: "warmup:end" });

// Let RSS settle so the orchestrator can take a clean baseline.
await new Promise((r) => setTimeout(r, 2000));
emit({ event: "phase", phase: "measure:start" });
const t0 = performance.now();

if (mode === "serial") {
  for (let i = 0; i < n; i++) await proveOnce(`serial-${i + 1}`);
} else if (mode === "parallel") {
  await Promise.all(
    Array.from({ length: k }, (_, i) => proveInWorker(`parallel-${i + 1}`)),
  );
} else {
  throw new Error(`unknown mode: ${mode}`);
}

const measureWallMs = performance.now() - t0;
emit({ event: "phase", phase: "measure:end" });
emit({ event: "done", mode, n, k, measureWallMs });
