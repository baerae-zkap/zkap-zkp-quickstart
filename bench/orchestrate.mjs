// Spawns runner.mjs as a child process and samples its RSS every 200ms via ps.
// Sync NAPI proves block the child's event loop, so in-process sampling would
// starve — external sampling is the only reliable way to see the real peak.
//   node bench/orchestrate.mjs --mode serial --n 3
//   node bench/orchestrate.mjs --mode parallel --k 3
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

const __dirname = dirname(fileURLToPath(import.meta.url));
const passthrough = process.argv.slice(2);
const tag = passthrough.join("").replace(/[^a-z0-9]+/gi, "-").replace(/^-+/, "");

const child = spawn(
  process.execPath,
  [join(__dirname, "runner.mjs"), ...passthrough],
  { stdio: ["ignore", "pipe", "inherit"] },
);

const samples = []; // {at, rssMb}
let phase = "init";
const phaseAt = {}; // phase -> timestamp
const events = [];

const sampler = setInterval(() => {
  try {
    const rssKb = Number(
      execFileSync("ps", ["-o", "rss=", "-p", String(child.pid)], {
        encoding: "utf8",
      }).trim(),
    );
    if (rssKb > 0) samples.push({ at: Date.now(), rssMb: rssKb / 1024, phase });
  } catch {
    /* child exited */
  }
}, 200);

const rl = createInterface({ input: child.stdout });
rl.on("line", (line) => {
  let obj;
  try {
    obj = JSON.parse(line);
  } catch {
    console.error("[runner]", line);
    return;
  }
  events.push(obj);
  if (obj.event === "phase") {
    phase = obj.phase;
    phaseAt[obj.phase] = obj.at;
  }
  if (obj.event === "prove") {
    const t = obj.timing ?? {};
    console.error(
      `  prove ${obj.label}: wall=${(obj.wallMs / 1000).toFixed(1)}s ` +
        `prove=${((t.proveMs ?? 0) / 1000).toFixed(1)}s synth=${((t.synthesizeMs ?? 0) / 1000).toFixed(1)}s ` +
        `load=${((t.loadMs ?? 0) / 1000).toFixed(1)}s nativePeakRss=${t.proofPeakRssMb?.toFixed(0) ?? "?"}MB ` +
        `(+${t.proofPeakRssDeltaMb?.toFixed(0) ?? "?"}MB)`,
    );
  }
});

child.on("exit", (code) => {
  clearInterval(sampler);
  rl.close();
  const inWindow = (s, from, to) =>
    (!from || s.at >= from) && (!to || s.at <= to);
  const peak = (arr) => arr.reduce((m, s) => Math.max(m, s.rssMb), 0);

  const measureStart = phaseAt["measure:start"];
  const measureEnd = phaseAt["measure:end"];
  // Baseline: last 1.5s before measure:start (post-warmup, cache resident, idle)
  const baselineSamples = samples.filter(
    (s) => measureStart && s.at >= measureStart - 1600 && s.at < measureStart,
  );
  const baselineMb = baselineSamples.length
    ? baselineSamples.reduce((a, s) => a + s.rssMb, 0) / baselineSamples.length
    : null;
  const measureSamples = samples.filter((s) =>
    inWindow(s, measureStart, measureEnd),
  );

  const summary = {
    args: passthrough.join(" "),
    exitCode: code,
    baselineAfterWarmupMb: baselineMb && Math.round(baselineMb),
    peakDuringMeasureMb: Math.round(peak(measureSamples)),
    peakDeltaOverBaselineMb:
      baselineMb && Math.round(peak(measureSamples) - baselineMb),
    peakOverallMb: Math.round(peak(samples)),
    measureWallMs: events.find((e) => e.event === "done")?.measureWallMs,
    proves: events
      .filter((e) => e.event === "prove")
      .map((e) => ({
        label: e.label,
        wallMs: Math.round(e.wallMs),
        proveMs: Math.round(e.timing?.proveMs ?? -1),
        synthesizeMs: Math.round(e.timing?.synthesizeMs ?? -1),
        loadMs: Math.round(e.timing?.loadMs ?? -1),
        nativePeakRssMb: e.timing?.proofPeakRssMb ?? null,
        nativePeakRssDeltaMb: e.timing?.proofPeakRssDeltaMb ?? null,
      })),
    sampleCount: samples.length,
  };

  mkdirSync(join(__dirname, "results"), { recursive: true });
  const outPath = join(__dirname, "results", `${tag || "run"}.json`);
  writeFileSync(
    outPath,
    JSON.stringify({ summary, samples, events }, null, 2),
  );
  console.error(`\n== SUMMARY (${passthrough.join(" ")}) ==`);
  console.error(JSON.stringify(summary, null, 2));
  console.error(`saved: ${outPath}`);
  process.exit(code ?? 1);
});
