import { readDirectory, readJson } from "./read-json.mjs";

const runsDir = "experiments/runs";

export function readExperimentRuns({ optional = true } = {}) {
  return readDirectory(runsDir, { optional })
    .map(({ name }) => name)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => {
      const file = `${runsDir}/${name}`;
      const value = readJson(file);
      if (value === null || typeof value !== "object" || Array.isArray(value)) {
        throw new Error(`${file}: expected a run record object`);
      }
      return { file: name, record: value };
    });
}
