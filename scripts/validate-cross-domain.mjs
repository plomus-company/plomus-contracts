import { readContract, readDoc } from "./group.mjs";
import { readJson } from "./read-json.mjs";

// Cross-domain consistency: catches drift that per-domain validators cannot,
// where two domains independently encode the same shared concept. Each per-domain
// validator already enforces references into its dependencies; this guards the
// few places where the SAME vocabulary is duplicated across domains.

const failures = [];
const fail = (scope, message) => failures.push({ scope, message });
const eq = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// 1) domain-object lifecycle statuses appear in two places by design:
//    commerce core.statuses (canonical enum registry) and platform.frontmatter
//    (richer field contract). Guard that they agree for every domain object.
const platformDocs = readContract("platform-frontmatter", "documents");
const platformStatusByObj = new Map(platformDocs.map((d) => [d.documentType, d.statuses ?? []]));
const commerceStatuses = readDoc("commerce-base").core?.statuses ?? {};
for (const obj of ["product", "order", "claim", "settlement"]) {
  const platform = platformStatusByObj.get(obj);
  const commerce = commerceStatuses[obj];
  if (!platform) fail("domain-status", `platform.frontmatter must define lifecycle object '${obj}'.`);
  if (!commerce) fail("domain-status", `commerce core.statuses must define '${obj}'.`);
  if (platform && commerce && !eq(platform, commerce)) {
    fail("domain-status", `'${obj}' statuses differ between commerce core.statuses and platform.frontmatter.`);
  }
}

// 1b) per-object event taxonomy lives in commerce core.eventTypesByObject
//     (canonical) and platform.event-types; guard they agree group-by-group.
const platformGroups = new Map((readContract("platform-event-types", "groups")).map((g) => [g.object, g.events]));
const commerceEventsByObj = readDoc("commerce-base").core?.eventTypesByObject ?? {};
const allEventObjects = new Set([...platformGroups.keys(), ...Object.keys(commerceEventsByObj)]);
for (const obj of allEventObjects) {
  if (!eq(platformGroups.get(obj), commerceEventsByObj[obj])) {
    fail("event-types", `'${obj}' events differ between commerce core.eventTypesByObject and platform.event-types.`);
  }
}

// 2) governance is the single source of operational risk levels. gameops must not
//    redefine its own risk-level enum (it should only reference governance's).
const gameopsBase = readDoc("gameops-base");
if ("riskLevels" in gameopsBase) {
  fail("risk-levels", "gameops must not define riskLevels; reference governance.riskLevels instead.");
}

// 3) governance.model-routing target statuses must be a subset of the benchmarks
//    model-status vocabulary (defence-in-depth; governance validator also checks
//    that a model actually exists for each).
const benchStatuses = new Set(readDoc("benchmarks-base").modelStatuses ?? []);
const routing = readDoc("governance-model-routing").riskModelStatus ?? [];
for (const r of routing) {
  if (!benchStatuses.has(r.modelStatus)) {
    fail("model-routing", `governance routes ${r.riskLevel}→${r.modelStatus}, not a benchmarks model status.`);
  }
}

// 4) gameops playbook risk levels + approval policies must resolve in governance.
const govRisk = new Set(readDoc("governance-base").riskLevels ?? []);
const govPolicies = new Set(readDoc("governance-base").approvalPolicies ?? []);
for (const pb of readContract("gameops-playbooks", "playbooks")) {
  if (!govRisk.has(pb.riskLevel)) fail(`playbook:${pb.playbookId}`, `riskLevel '${pb.riskLevel}' not in governance.`);
  for (const step of pb.steps ?? []) {
    if (step.approvalPolicy && !govPolicies.has(step.approvalPolicy)) {
      fail(`playbook:${pb.playbookId}`, `approvalPolicy '${step.approvalPolicy}' not in governance.`);
    }
  }
}

// Existing references can resolve through deprecation until the rule is removed.
const removedRules = new Set(readContract("commerce-review-rules", "reviewRules")
  .filter((rule) => rule.status === "REMOVED")
  .map((rule) => rule.ruleId));
for (const workflow of readContract("commerce-workflows", "workflows")) {
  for (const ruleId of workflow.enabledRuleIds ?? []) {
    if (removedRules.has(ruleId)) fail(`workflow:${workflow.workflowId}`, `enables REMOVED rule: ${ruleId}`);
  }
}
for (const domain of ["commerce", "distribution"]) {
  for (const preset of readContract(`${domain}-presets`, "presets")) {
    for (const ruleId of preset.enabledRules ?? []) {
      if (removedRules.has(ruleId)) fail(`${domain}-preset:${preset.presetId}`, `enables REMOVED rule: ${ruleId}`);
    }
  }
}

if (failures.length) {
  console.error("cross-domain consistency validation failed");
  for (const failure of failures) console.error(`- [${failure.scope}] ${failure.message}`);
  process.exit(1);
}
console.log("cross-domain consistency validation passed");
