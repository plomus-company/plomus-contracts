import { BUSINESS_UNITS } from "./taxonomy.mjs";

const nonblank = { type: "string", pattern: "\\S" };
const stringList = { type: "array", items: nonblank };
const id = (pattern) => ({ type: "string", pattern });

const presetEnums = {
  commerceTypes: "commerceTypes",
  salesChannels: "salesChannels",
  productTypes: "productTypes",
  enabledDomains: "commerceDomains",
};

const coreLists = [
  ...Object.values(presetEnums), "operationModes", "markdownObjectTypes", "approvalRuleIds",
  "commercePresetIds", "reviewRuleIds", "hermesWorkflows",
];

const baseLists = ["systemFolders", "documentTypes", "approvalRequired", "autoApplyAllowed", "watchFolders"];
const stringLists = (fields) => Object.fromEntries(fields.map((field) => [field, stringList]));

export const commerceBaseSchema = {
  type: "object",
  required: [...baseLists, "core"],
  properties: {
    ...stringLists([...baseLists, "baseWorkflows"]),
    core: { type: "object", required: coreLists, properties: stringLists(coreLists) },
  },
};

export function commerceSchemas(core, { draft = false } = {}) {
  const preset = {
    presetId: id("^[A-Z][A-Z0-9_]*$"),
    label: nonblank,
    description: nonblank,
    operationMode: { type: "string", enum: core.operationModes },
    ...Object.fromEntries(Object.entries(presetEnums).map(([field, key]) => [
      field, { ...stringList, items: { type: "string", enum: core[key] } },
    ])),
    ...stringLists([
      "enabledRules", "highPriorityRules", "enabledFolders", "enabledDocumentTypes",
      "enabledWorkflows", "requireApprovalFor", "autoApplyAllowed",
    ]),
  };
  return {
    preset: { type: "object", required: Object.keys(preset), properties: preset, additionalProperties: !draft },
    "review-rule": {
      type: "object",
      required: ["ruleId", "domain", "status", ...(draft ? [] : ["description", "severity"])],
      properties: {
        ruleId: id("^[A-Z][A-Z0-9_]*$"),
        domain: nonblank,
        status: { enum: ["ACTIVE", "EXPERIMENTAL", "DEPRECATED", "REMOVED"] },
        severity: { enum: ["LOW", "MEDIUM", "HIGH"] },
        description: nonblank,
        businessUnit: { enum: BUSINESS_UNITS },
      },
      additionalProperties: !draft,
    },
    workflow: {
      type: "object",
      required: ["workflowId", "label", "reviewScope", "reviewType", "safety"],
      properties: {
        workflowId: id("^[a-z][a-z0-9-]*$"),
        label: nonblank,
        reviewScope: nonblank,
        reviewType: { enum: ["WORKFLOW", "FULL", "APPLY"] },
        targetFolders: stringList,
        enabledRuleIds: stringList,
        businessUnit: { enum: BUSINESS_UNITS },
        safety: {
          type: "object",
          required: ["executionClass", "riskLevel", "externalAccess", "requiresApprovalBeforeApply", "sideEffects"],
          properties: {
            executionClass: { enum: ["READ_ONLY", "LOCAL_WRITE", "LOCAL_APPLY", "REMOTE_SYNC", "EXTERNAL_TOKEN"] },
            riskLevel: { enum: ["LOW", "MEDIUM", "HIGH"] },
            externalAccess: { enum: ["NONE", "NETWORK", "TOKEN"] },
            requiresApprovalBeforeApply: { type: "boolean" },
            sideEffects: { ...stringList, minItems: 1 },
            notes: { type: "string" },
          },
          additionalProperties: !draft,
        },
      },
      additionalProperties: !draft,
    },
  };
}
