import assert from "node:assert/strict";
import test from "node:test";
import {
  createContractsFixture,
  readFixtureJson,
  runNodeScript,
  scriptOutput,
  writeFixtureJson,
} from "./helpers/registry-test-utils.mjs";

function updateDocument(root, file, update) {
  const document = readFixtureJson(root, file);
  update(document);
  writeFixtureJson(root, file, document);
}

function assertRejected(script, registryRoot, reason) {
  const result = runNodeScript(`scripts/${script}.mjs`, { registryRoot });
  const output = scriptOutput(result);
  assert.equal(result.status, 1, output);
  assert.match(output, reason);
}

const protocolBasePath = "contracts/tool/protocol-base/base.json";
const syncEventPath = "contracts/tool/protocol-sync-event/sync-event.json";
const endpointPath = "contracts/tool/protocol-endpoints/approval.json";
const schemaVersionErrors = [
  [undefined, /schemaVersion must be a valid SemVer/],
  ["1.00.0", /schemaVersion must be a valid SemVer/],
  ["0.9.0", /outside the supported range/],
  ["2.0.0", /outside the supported range/],
  ["1.1.0-rc.1", /outside the supported range/],
];

test("contract loading checks source schema versions on singletons and collection shards", (t) => {
  const root = createContractsFixture(t);
  for (const file of [protocolBasePath, endpointPath]) {
    for (const [version, reason] of schemaVersionErrors) {
      updateDocument(root, file, (document) => { document.schemaVersion = version; });
      assertRejected("validate-protocol", root, reason);
    }
    updateDocument(root, file, (document) => { document.schemaVersion = "1.2.3+build.7"; });
  }
  const compatible = runNodeScript("scripts/validate-protocol.mjs", { registryRoot: root });
  assert.equal(compatible.status, 0, scriptOutput(compatible));
});

test("protocol validator rejects a second document in a singleton contract folder", (t) => {
  const root = createContractsFixture(t);
  const duplicatePath = "contracts/tool/protocol-base/duplicate.json";
  writeFixtureJson(root, duplicatePath, readFixtureJson(root, protocolBasePath));
  assertRejected("validate-protocol", root, /protocol-base.*exactly one contract JSON file/);
});

test("protocol validator checks the base version against the sync-event document", (t) => {
  const root = createContractsFixture(t);
  updateDocument(root, syncEventPath, (document) => { document.protocolVersion = "2.1"; });
  assertRejected("validate-protocol", root, /sync-event.*protocolVersion must match/);
});

test("protocol validator checks the wire version field and its default", (t) => {
  const root = createContractsFixture(t);
  updateDocument(root, syncEventPath, (document) => {
    document.fields.find((field) => field.field === "schema_version").default = "2.1";
  });
  assertRejected("validate-protocol", root, /schema_version.*default must match/);

  updateDocument(root, syncEventPath, (document) => {
    const field = document.fields.find((field) => field.field === "schema_version");
    field.default = "2.0";
    field.type = "object";
  });
  assertRejected("validate-protocol", root, /schema_version.*type must be string/);

  updateDocument(root, syncEventPath, (document) => {
    document.fields = document.fields.filter((field) => field.field !== "schema_version");
  });
  assertRejected("validate-protocol", root, /schema_version.*must be declared/);
});

test("legal validator requires a SemVer document revision", (t) => {
  const root = createContractsFixture(t);
  updateDocument(root, "contracts/legal/legal-documents/privacy-policy.json", (document) => {
    document.documents[0].version = "current";
  });
  assertRejected("validate-legal", root, /privacy-consumer.*version must be a valid SemVer/);
});

const duplicateCases = [
  ["validate-distribution", "foundation/distribution-fields/partner.json", "fields", /documentType,field/],
  ["validate-gameops", "agent/gameops-fields/cs-ticket.json", "fields", /documentType,field/],
  ["validate-governance", "governance/governance-approval/approval.json", "riskPolicy", /riskPolicy.*riskLevel/],
  ["validate-governance", "governance/governance-roles/roles.json", "approvalCapability", /approvalCapability.*riskLevel/],
  ["validate-benchmarks", "benchmarks/rollups/commerce.json", "rollups", /domain,modelId,dataSource/],
];

for (const [script, file, key, identity] of duplicateCases) {
  test(`${script} rejects duplicate identities in ${key}`, (t) => {
    const root = createContractsFixture(t);
    updateDocument(root, `contracts/${file}`, (document) => {
      document[key].push({ ...document[key][0] });
    });
    assertRejected(script, root, identity);
  });
}

test("enabled review rules still resolve when deprecated and fail when removed", (t) => {
  const root = createContractsFixture(t);
  const file = "contracts/governance/commerce-review-rules/order.json";
  const setStatus = (status) => updateDocument(root, file, (document) => {
    document.reviewRules.find((rule) => rule.ruleId === "ORDER_SHIPPING_DELAY").status = status;
  });

  setStatus("DEPRECATED");
  const deprecated = runNodeScript("scripts/validate-cross-domain.mjs", { registryRoot: root });
  assert.equal(deprecated.status, 0, scriptOutput(deprecated));

  setStatus("REMOVED");
  assertRejected("validate-cross-domain", root, /order-delay-review.*REMOVED.*ORDER_SHIPPING_DELAY/);
});
