import assert from "node:assert/strict";
import test from "node:test";
import {
  createContractsFixture,
  runNodeScript,
  scriptOutput,
  writeFixtureJson,
} from "./helpers/registry-test-utils.mjs";

// Smoke test for the experiment debugging/analysis tool: it must read the committed
// run records and emit every report section without error.
test("analyze:benchmarks reads run records and reports all analysis sections", () => {
  const res = runNodeScript("scripts/analyze-benchmarks.mjs");
  const out = scriptOutput(res);
  assert.equal(res.status, 0, out);
  for (const section of [
    /# Benchmark experiment analysis/,
    /## Runs/,
    /## Coverage \(committed measured results\)/,
    /## Failures/,
    /## Reproducibility & latency stability/,
    /## Regression/,
    /## Improvement candidates/,
  ]) {
    assert.match(out, section);
  }
});

test("analyze:benchmarks counts arbitrary response text literally", (t) => {
  const root = createContractsFixture(t);
  writeFixtureJson(root, "experiments/runs/sample.json", {
    modelId: "qwen3.6-27b",
    startedAt: "2026-01-01T00:00:00.000Z",
    reps: 2,
    runs: [0, 1].map((rep) => ({
      targetId: "skill:k-dart", rep, ok: true, wallMs: 100, text: "constructor",
    })),
  });
  const result = runNodeScript("scripts/analyze-benchmarks.mjs", { registryRoot: root });
  const output = scriptOutput(result);
  assert.equal(result.status, 0, output);
  assert.match(output, /skill:k-dart: consistency 100%/);
});
