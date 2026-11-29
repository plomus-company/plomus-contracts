import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import {
  createContractsFixture, readFixtureCollection, readFixtureJson, runNodeScript, scriptOutput,
} from "./helpers/registry-test-utils.mjs";

function useStub(t, source) {
  const root = createContractsFixture(t);
  const stub = path.join(root, "mock-provider.mjs");
  fs.writeFileSync(stub, source);
  const options = [process.env.NODE_OPTIONS, `--import=${pathToFileURL(stub).href}`].filter(Boolean).join(" ");
  return { root, env: { NODE_OPTIONS: options } };
}

test("experiment rejects invalid input before requesting a model", (t) => {
  const { root, env } = useStub(t, "globalThis.fetch = () => process.exit(89);");
  for (const [args, pattern] of [
    [["--reps", "0"], /reps must be an integer/],
    [["--num-predict", "NaN"], /num-predict must be an integer/],
    [["--limit"], /limit requires a value/],
    [["--model-id", "vendor:model"], /run filename component/],
    [["--targets", "skill:k-dart,skill:k-dart"], /IDs must be known and unique/],
    [["--targets", "skill:k-dart,skill:unknown-for-test"], /IDs must be known and unique/],
  ]) {
    const result = runNodeScript("tools/run-experiment.mjs", { registryRoot: root, env, args });
    assert.equal(result.status, 1, scriptOutput(result));
    assert.match(scriptOutput(result), pattern);
  }
});

test("experiment counts arbitrary text and only records the status of a provider HTTP failure", (t) => {
  const { root, env } = useStub(t, `
    let n = 0;
    globalThis.fetch = async () => ++n <= 3
      ? Response.json({ done: true, response: "constructor" })
      : new Response("test provider detail", { status: 502 });
  `);
  const result = runNodeScript("tools/run-experiment.mjs", {
    registryRoot: root, env,
    args: ["--provider", "ollama", "--reps", "2", "--targets", "skill:k-dart,workflow:commerce-review"],
  });
  assert.equal(result.status, 0, scriptOutput(result));
  const [file] = fs.readdirSync(path.join(root, "experiments/runs"));
  const record = readFixtureJson(root, `experiments/runs/${file}`);
  assert.deepEqual(record.runs.filter((run) => !run.ok).map((run) => run.error), ["HTTP 502", "HTTP 502"]);
  const measured = readFixtureCollection(root, "benchmarks-results", "results").find((row) =>
    row.modelId === "qwen3.6-27b" && row.targetId === "skill:k-dart" && row.dataSource === "measured",
  );
  assert.equal(measured.metrics.output_consistency, 100);
});
