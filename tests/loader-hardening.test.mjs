import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { readText } from "../scripts/read-json.mjs";
import {
  createContractsFixture,
  readFixtureJson,
  runNodeScript,
  scriptOutput,
  writeFixtureJson,
} from "./helpers/registry-test-utils.mjs";

const SKILLS_DIR = "contracts/tool/skills-catalog";
const SKILLS_FILE = `${SKILLS_DIR}/sports.json`;

function assertScriptFails(result, pattern) {
  const output = scriptOutput(result);
  assert.equal(result.status, 1, output);
  assert.match(output, pattern);
}

for (const [condition, change, diagnostic] of [
  ["a missing collection field", (doc) => { delete doc.skills; }, /sports\.json: skills must be an array/],
  ["a non-array collection field", (doc) => { doc.skills = {}; }, /sports\.json: skills must be an array/],
  ["a non-object collection item", (doc) => { doc.skills = ["fixture"]; }, /sports\.json: skills\[0\] must be an object/],
]) {
  test(`the tool build rejects ${condition}`, (t) => {
    const root = createContractsFixture(t);
    const doc = readFixtureJson(root, SKILLS_FILE);
    change(doc);
    writeFixtureJson(root, SKILLS_FILE, doc);
    assertScriptFails(runNodeScript("scripts/build-tool.mjs", { registryRoot: root }), diagnostic);
    assert.ok(!fs.existsSync(path.join(root, "dist/plomus-tool.json")));
  });
}

for (const [state, diagnostic] of [
  ["missing", /skills-catalog: expected a repository directory/],
  ["empty", /skills-catalog: expected at least one contract JSON file/],
]) {
  test(`the tool build rejects ${state} collection directories`, (t) => {
    const root = createContractsFixture(t);
    const folder = path.join(root, SKILLS_DIR);
    fs.rmSync(folder, { recursive: true });
    if (state === "empty") fs.mkdirSync(folder);
    assertScriptFails(runNodeScript("scripts/build-tool.mjs", { registryRoot: root }), diagnostic);
  });
}

test("the docs validator fails when a checked document is missing", (t) => {
  const root = createContractsFixture(t);
  fs.unlinkSync(path.join(root, "README.md"));
  assertScriptFails(
    runNodeScript("scripts/validate-docs.mjs", { registryRoot: root }),
    /README\.md: required documentation is missing/,
  );
});

test("repository reads require a relative path with no parent segments", (t) => {
  const root = createContractsFixture(t);
  assert.throws(() => readText(path.join(root, "README.md")), /Expected a repository-relative path/);
  assert.throws(() => readText("contracts/../README.md"), /Expected a repository-relative path/);
});

test("the tool build rejects linked collection files", { skip: process.platform === "win32" }, (t) => {
  const root = createContractsFixture(t);
  const linkedName = path.join(root, SKILLS_FILE);
  const realName = path.join(root, SKILLS_DIR, "sports.fixture");
  fs.renameSync(linkedName, realName);
  fs.symlinkSync(realName, linkedName);
  assertScriptFails(
    runNodeScript("scripts/build-tool.mjs", { registryRoot: root }),
    /sports\.json: symbolic links are not allowed/,
  );
});

test("the tool build rejects a linked output directory", (t) => {
  const root = createContractsFixture(t);
  const dist = path.join(root, "dist");
  const alternate = path.join(root, "alternate-dist");
  fs.renameSync(dist, alternate);
  fs.symlinkSync(alternate, dist, "junction");
  assertScriptFails(
    runNodeScript("scripts/build-tool.mjs", { registryRoot: root }),
    /plomus-tool\.json: symbolic links are not allowed/,
  );
  assert.deepEqual(fs.readdirSync(alternate), []);
});

test("the summary keeps JSON and Markdown in the configured registry root", (t) => {
  const root = createContractsFixture(t);
  const result = runNodeScript("scripts/summary.mjs", { registryRoot: root });
  assert.equal(result.status, 0, scriptOutput(result));
  assert.deepEqual(fs.readdirSync(path.join(root, "dist")).sort(), [
    "contract-summary.json",
    "contract-summary.md",
    "plomus-contract-summary.json",
  ]);
});
