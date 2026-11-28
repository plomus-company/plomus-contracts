import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { compileSchema, schemaErrors } from "../scripts/schema-validation.mjs";
import {
  createContractsFixture, readFixtureJson, repoRoot, runNodeScript, scriptOutput, writeFixtureJson,
} from "./helpers/registry-test-utils.mjs";

function dataFixture(t) {
  const root = createContractsFixture(t);
  for (const folder of ["examples", "experiments", "schemas"]) {
    fs.cpSync(path.join(repoRoot, folder), path.join(root, folder), { recursive: true });
  }
  return root;
}

function assertRejected(script, root, relativePath, mutate, diagnostic) {
  const value = readFixtureJson(root, relativePath);
  mutate(value);
  writeFixtureJson(root, relativePath, value);
  const result = runNodeScript(script, { registryRoot: root });
  assert.equal(result.status, 1, scriptOutput(result));
  assert.match(scriptOutput(result), diagnostic);
}

const finance = "contracts/task/commerce-workflows/finance.json";
for (const [description, file, mutate, diagnostic] of [
  ["omits the approval flag", finance, (x) => { delete x.workflows[0].safety.requiresApprovalBeforeApply; }, /required property 'requiresApprovalBeforeApply'/],
  ["has an unknown review type", finance, (x) => { x.workflows[0].reviewType = "UNRECOGNIZED"; }, /reviewType.*allowed values/],
  ["has a numeric side effect", finance, (x) => { x.workflows[0].safety.sideEffects = [42]; }, /sideEffects\/0 must be string/],
  ["sets an optional list to null", finance, (x) => { x.workflows[0].enabledRuleIds = null; }, /enabledRuleIds must be array/],
  ["uses an unknown preset enum", "contracts/task/commerce-presets/general-company.json", (x) => {
    x.presets[0].commerceTypes = ["UNRECOGNIZED"];
  }, /commerceTypes\/0.*allowed values/],
]) {
  test(`commerce validation fails when a contract ${description}`, (t) => {
    assertRejected("scripts/validate.mjs", createContractsFixture(t), file, mutate, diagnostic);
  });
}

test("the published schema still enforces its open registry envelope", () => {
  const validate = compileSchema(readFixtureJson(repoRoot, "schemas/registry.schema.json"));
  assert.deepEqual(schemaErrors(validate, { schemaVersion: "1.0.0", contracts: {}, extension: true }), []);
  assert.match(schemaErrors(validate, { schemaVersion: "1.0.0" }).join("\n"), /required property 'contracts'/);
  assert.match(schemaErrors(validate, { schemaVersion: 1, contracts: {} }).join("\n"), /schemaVersion must be string/);
  assert.match(schemaErrors(validate, { schemaVersion: "1.0.0", contracts: [] }).join("\n"), /contracts must be object/);
});

const runFile = "experiments/runs/qwen3.6-27b-2026-05-22T19-31-29-278Z.json";
const schemaPath = "schemas/registry.schema.json";
for (const [description, file, mutate, diagnostic] of [
  ["an undefined local reference", schemaPath, (x) => { x.properties.contracts.$ref = "#/$defs/missing"; }, /can't resolve reference/],
  ["a non-local reference", schemaPath, (x) => { x.properties.contracts.$ref = "https://schema.invalid/example.json"; }, /must use a local fragment reference/],
  ["an asynchronous validation schema", schemaPath, (x) => { x.$async = true; }, /asynchronous schemas are unsupported/],
  ["an example missing its ID", "examples/review-rule.add.json", (x) => { delete x.ruleId; }, /required property 'ruleId'/],
  ["an example with an unexpected property", "examples/workflow.add.json", (x) => { x.unexpected = true; }, /additional properties \(unexpected\)/],
  ["an experiment success flag of the wrong type", runFile, (x) => { x.runs[0].ok = "false"; }, /runs\/0\/ok must be boolean/],
  ["an experiment with an invalid timestamp", runFile, (x) => { x.startedAt = "2026-02-31T00:00:00.000Z"; }, /valid timestamps in chronological order/],
  ["an experiment with repeated rep indices", runFile, (x) => { x.runs[1].rep = x.runs[0].rep; }, /duplicate rep 0/],
]) {
  test(`data validation rejects ${description}`, (t) => {
    assertRejected("scripts/validate-data.mjs", dataFixture(t), file, mutate, diagnostic);
  });
}

test("data validation requires recorded experiment inputs", (t) => {
  const root = dataFixture(t);
  fs.rmSync(path.join(root, "experiments/runs"), { recursive: true });
  const result = runNodeScript("scripts/validate-data.mjs", { registryRoot: root });
  assert.equal(result.status, 1, scriptOutput(result));
  assert.match(scriptOutput(result), /experiments\/runs: expected a repository directory/);
});
