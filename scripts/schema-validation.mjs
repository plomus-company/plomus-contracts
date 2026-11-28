import Ajv2020 from "ajv/dist/2020.js";

const referenceKeywords = new Set(["$ref", "$dynamicRef", "$recursiveRef"]);
const schemaMaps = ["$defs", "definitions", "properties", "patternProperties", "dependentSchemas", "dependencies"];
const subschemas = [
  "additionalProperties", "unevaluatedProperties", "propertyNames", "items", "unevaluatedItems",
  "contains", "not", "if", "then", "else",
];
const ajv = new Ajv2020({ allErrors: true, strict: true, ownProperties: true });

function assertOfflineSchema(schema) {
  if (!schema || typeof schema !== "object") return;
  if (schema.$async === true) throw new Error("asynchronous schemas are unsupported");

  for (const keyword of referenceKeywords) {
    if (typeof schema[keyword] === "string" && !schema[keyword].startsWith("#")) {
      throw new Error(`${keyword} must use a local fragment reference`);
    }
  }
  for (const keyword of schemaMaps) {
    for (const child of Object.values(schema[keyword] ?? {})) assertOfflineSchema(child);
  }
  for (const keyword of subschemas) assertOfflineSchema(schema[keyword]);
  for (const keyword of ["allOf", "anyOf", "oneOf", "prefixItems"]) {
    if (Array.isArray(schema[keyword])) schema[keyword].forEach(assertOfflineSchema);
  }
}

export function compileSchema(schema) {
  assertOfflineSchema(schema);
  return ajv.compile(schema);
}

export function schemaErrors(validate, value) {
  if (validate(value)) return [];
  return validate.errors.map(({ instancePath, message, params, keyword }) =>
    `${instancePath || "/"} ${message}${keyword === "additionalProperties" ? ` (${params.additionalProperty})` : ""}`,
  );
}
