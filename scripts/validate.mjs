import { readContract, readDoc } from "./group.mjs";
import { commerceBaseSchema, commerceSchemas } from "./commerce-schemas.mjs";
import { diff, unique } from "./read-json.mjs";
import { compileSchema, schemaErrors } from "./schema-validation.mjs";
import { BUSINESS_UNITS, placementErrors } from "./taxonomy.mjs";

const failures = [];

function fail(scope, message) {
  failures.push({ scope, message });
}

function assertUnique(scope, field, values) {
  if (!unique(values)) fail(scope, `${field} has duplicate values.`);
}

function exitIfFailed() {
  if (!failures.length) return;
  console.error("contract validation failed");
  for (const failure of failures) console.error(`- [${failure.scope}] ${failure.message}`);
  process.exit(1);
}

const base = readDoc("commerce-base");
const presets = readContract("commerce-presets", "presets");
const reviewRules = readContract("commerce-review-rules", "reviewRules");
const workflows = readContract("commerce-workflows", "workflows");

for (const message of schemaErrors(compileSchema(commerceBaseSchema), base)) fail("base", message);
exitIfFailed();
const schemas = commerceSchemas(base.core);
for (const [kind, id, entries] of [
  ["preset", "presetId", presets], ["review-rule", "ruleId", reviewRules], ["workflow", "workflowId", workflows],
]) {
  const validate = compileSchema(schemas[kind]);
  for (const item of entries) {
    for (const message of schemaErrors(validate, item)) fail(`${kind}:${item[id] ?? "(missing)"}`, message);
  }
}
exitIfFailed();

// Folder-placement: every rule/workflow lives in the <businessUnit>.json file
// it declares, and that unit is canonical. See docs/CONTRACT-TAXONOMY.md.
for (const [scope, message] of [
  ...placementErrors("commerce-review-rules", "reviewRules", "businessUnit", BUSINESS_UNITS),
  ...placementErrors("commerce-workflows", "workflows", "businessUnit", BUSINESS_UNITS),
]) {
  fail(scope, message);
}

const presetIds = presets.map((preset) => preset.presetId);
const reviewRuleIds = reviewRules.map((rule) => rule.ruleId);
const workflowIds = workflows.map((workflow) => workflow.workflowId);
const documentTypes = [
  ...(base.documentTypes ?? []),
  ...(base.core?.markdownObjectTypes ?? []),
];
const folderIds = [
  ...(base.systemFolders ?? []),
  ...(base.watchFolders ?? []),
];

assertUnique("presets", "presetId", presetIds);
assertUnique("review-rules", "ruleId", reviewRuleIds);
assertUnique("workflows", "workflowId", workflowIds);
assertUnique("base", "systemFolders", base.systemFolders ?? []);
assertUnique("base", "documentTypes", base.documentTypes ?? []);
assertUnique("base", "watchFolders", base.watchFolders ?? []);

for (const workflow of workflows) {
  const scope = `workflow:${workflow.workflowId}`;

  const missingRules = diff(workflow.enabledRuleIds ?? [], reviewRuleIds);
  if (missingRules.length) fail(scope, `Unknown enabledRuleIds: ${missingRules.join(", ")}`);

  const missingFolders = diff(workflow.targetFolders ?? [], folderIds);
  if (missingFolders.length) fail(scope, `Unknown targetFolders: ${missingFolders.join(", ")}`);
}

for (const preset of presets) {
  const scope = `preset:${preset.presetId}`;

  for (const field of [
    "commerceTypes",
    "salesChannels",
    "productTypes",
    "enabledDomains",
    "enabledRules",
    "highPriorityRules",
    "enabledFolders",
    "enabledDocumentTypes",
    "enabledWorkflows",
    "requireApprovalFor",
    "autoApplyAllowed",
  ]) {
    assertUnique(scope, field, preset[field]);
  }

  const missingRules = diff(preset.enabledRules ?? [], reviewRuleIds);
  if (missingRules.length) fail(scope, `Unknown enabledRules: ${missingRules.join(", ")}`);

  const highPriorityMissing = diff(preset.highPriorityRules ?? [], preset.enabledRules ?? []);
  if (highPriorityMissing.length) {
    fail(scope, `highPriorityRules not enabled: ${highPriorityMissing.join(", ")}`);
  }

  const missingWorkflows = diff(preset.enabledWorkflows ?? [], workflowIds);
  if (missingWorkflows.length) {
    fail(scope, `Unknown enabledWorkflows: ${missingWorkflows.join(", ")}`);
  }

  const missingBaseFolders = diff(base.systemFolders ?? [], preset.enabledFolders ?? []);
  if (missingBaseFolders.length) {
    fail(scope, `Missing base system folders: ${missingBaseFolders.join(", ")}`);
  }

  const unknownFolders = diff(preset.enabledFolders ?? [], folderIds);
  if (unknownFolders.length) fail(scope, `Unknown enabledFolders: ${unknownFolders.join(", ")}`);

  const unknownDocumentTypes = diff(preset.enabledDocumentTypes ?? [], documentTypes);
  if (unknownDocumentTypes.length) {
    fail(scope, `Unknown enabledDocumentTypes: ${unknownDocumentTypes.join(", ")}`);
  }

  const unknownApprovalRequired = diff(
    preset.requireApprovalFor ?? [],
    base.core?.approvalRuleIds ?? [],
  );
  if (unknownApprovalRequired.length) {
    fail(scope, `Unknown requireApprovalFor: ${unknownApprovalRequired.join(", ")}`);
  }

  const unknownAutoApplyAllowed = diff(
    preset.autoApplyAllowed ?? [],
    base.core?.approvalRuleIds ?? [],
  );
  if (unknownAutoApplyAllowed.length) {
    fail(scope, `Unknown autoApplyAllowed: ${unknownAutoApplyAllowed.join(", ")}`);
  }
}

const baseWorkflowMissing = diff(base.baseWorkflows ?? [], workflowIds);
if (baseWorkflowMissing.length) {
  fail("base", `baseWorkflows missing from workflows: ${baseWorkflowMissing.join(", ")}`);
}

const basePresetMissing = diff(presetIds, base.core?.commercePresetIds ?? []);
if (basePresetMissing.length) {
  fail("base", `core.commercePresetIds missing registry presets: ${basePresetMissing.join(", ")}`);
}
const staleBasePresetIds = diff(base.core?.commercePresetIds ?? [], presetIds);
if (staleBasePresetIds.length) {
  fail("base", `core.commercePresetIds has no preset entry: ${staleBasePresetIds.join(", ")}`);
}

const baseReviewRuleMissing = diff(reviewRuleIds, base.core?.reviewRuleIds ?? []);
if (baseReviewRuleMissing.length) {
  fail("base", `core.reviewRuleIds missing registry rules: ${baseReviewRuleMissing.join(", ")}`);
}
const staleBaseReviewRuleIds = diff(base.core?.reviewRuleIds ?? [], reviewRuleIds);
if (staleBaseReviewRuleIds.length) {
  fail("base", `core.reviewRuleIds has no rule entry: ${staleBaseReviewRuleIds.join(", ")}`);
}

const baseWorkflowIds = base.core?.hermesWorkflows ?? [];
const workflowMissingInCore = diff(workflowIds, baseWorkflowIds);
if (workflowMissingInCore.length) {
  fail("base", `core.hermesWorkflows missing registry workflows: ${workflowMissingInCore.join(", ")}`);
}
const staleBaseWorkflowIds = diff(baseWorkflowIds, workflowIds);
if (staleBaseWorkflowIds.length) {
  fail("base", `core.hermesWorkflows has no workflow entry: ${staleBaseWorkflowIds.join(", ")}`);
}

exitIfFailed();
console.log("contract validation passed");
