import { commerceBaseSchema, commerceSchemas } from "./commerce-schemas.mjs";
import { readExperimentRuns } from "./experiment-runs.mjs";
import { experimentErrors, experimentSchema } from "./experiment-schema.mjs";
import { readDoc } from "./group.mjs";
import { readDirectory, readJson } from "./read-json.mjs";
import { benchmarksRegistry } from "./registries.mjs";
import { compileSchema, schemaErrors } from "./schema-validation.mjs";

function validateAt(scope, validate, value) {
  const errors = schemaErrors(validate, value);
  if (errors.length) throw new Error(`${scope}:\n- ${errors.join("\n- ")}`);
}

try {
  // The published schema describes a top-level contracts map, which the
  // benchmarks artifact exposes. Role bundles and the index have other shapes.
  const registrySchemaPath = "schemas/registry.schema.json";
  const validateRegistry = compileSchema(readJson(registrySchemaPath));
  validateAt("plomus-benchmarks registry", validateRegistry, benchmarksRegistry());

  const base = readDoc("commerce-base");
  validateAt("commerce-base", compileSchema(commerceBaseSchema), base);
  const exampleSchemas = Object.fromEntries(Object.entries(commerceSchemas(base.core, { draft: true }))
    .map(([kind, schema]) => [`${kind}.add.json`, schema]));
  for (const { name } of readDirectory("examples")) {
    if (name.endsWith(".json") && !Object.hasOwn(exampleSchemas, name)) {
      throw new Error(`examples/${name}: no example schema registered`);
    }
  }
  for (const [name, schema] of Object.entries(exampleSchemas)) {
    validateAt(`examples/${name}`, compileSchema(schema), readJson(`examples/${name}`));
  }

  const validateExperiment = compileSchema(experimentSchema);
  const runs = readExperimentRuns({ optional: false });
  if (!runs.length) throw new Error("experiments/runs: no JSON run records");
  for (const { file, record } of runs) {
    const scope = `experiments/runs/${file}`;
    validateAt(scope, validateExperiment, record);
    const errors = experimentErrors(record);
    if (errors.length) throw new Error(`${scope}:\n- ${errors.join("\n- ")}`);
  }

  console.log(`schema validation passed (benchmark registry, ${Object.keys(exampleSchemas).length} examples, ${runs.length} experiment records)`);
} catch (error) {
  console.error(`schema validation failed: ${error.message}`);
  process.exitCode = 1;
}
