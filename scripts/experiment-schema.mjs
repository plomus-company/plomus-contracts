import { PROVIDERS } from "../tools/experiment-providers.mjs";

const nonblank = { type: "string", pattern: "\\S" };
const count = { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const quantity = { type: "number", minimum: 0 };
const timestamp = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" };
const sampleMetrics = {
  inferMs: quantity, totalMs: quantity, loadMs: quantity, inputTokens: count, outputTokens: count, evalSec: quantity,
};

export const experimentSchema = {
  type: "object",
  required: ["modelId", "startedAt", "finishedAt", "reps", "numPredict", "runs"],
  properties: {
    modelId: nonblank, provider: { enum: PROVIDERS }, apiModel: nonblank, ollamaTag: nonblank, baseUrl: nonblank,
    startedAt: timestamp, finishedAt: timestamp, reps: { ...count, minimum: 1 }, numPredict: { ...count, minimum: 1 },
    prompts: { type: "object", additionalProperties: nonblank },
    targetMeta: {
      type: "object",
      additionalProperties: {
        type: "object",
        required: ["kind", "ref", "domain"],
        properties: { kind: nonblank, ref: nonblank, domain: nonblank },
        additionalProperties: false,
      },
    },
    runs: { type: "array", minItems: 1, items: { $ref: "#/$defs/sample" } },
  },
  additionalProperties: false,
  $defs: {
    sample: {
      type: "object",
      required: ["targetId", "rep", "ok", "wallMs"],
      properties: {
        targetId: nonblank, rep: count, ok: { type: "boolean" }, wallMs: quantity,
        text: { type: "string" }, error: nonblank, ...sampleMetrics,
      },
      additionalProperties: false,
      if: { properties: { ok: { const: true } } },
      then: { properties: sampleMetrics, required: Object.keys(sampleMetrics) },
    },
  },
};

export function experimentErrors(run) {
  const errors = [];
  const start = Date.parse(run.startedAt);
  const finish = Date.parse(run.finishedAt);
  if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start ||
      new Date(start).toISOString() !== run.startedAt || new Date(finish).toISOString() !== run.finishedAt) {
    errors.push("startedAt and finishedAt must be valid timestamps in chronological order");
  }

  const byTarget = new Map();
  for (const { targetId, rep } of run.runs) {
    if (!byTarget.has(targetId)) byTarget.set(targetId, new Set());
    const reps = byTarget.get(targetId);
    if (rep >= run.reps) errors.push(`${targetId}: rep ${rep} is outside the declared reps`);
    if (reps.has(rep)) errors.push(`${targetId}: duplicate rep ${rep}`);
    reps.add(rep);
  }
  for (const [targetId, reps] of byTarget) {
    if (reps.size !== run.reps) errors.push(`${targetId}: expected ${run.reps} distinct reps`);
  }
  return errors;
}
