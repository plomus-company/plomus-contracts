import { writeJson } from "./read-json.mjs";
import { benchmarksRegistry } from "./registries.mjs";

writeJson("dist/plomus-benchmarks.json", benchmarksRegistry());
console.log("built dist/plomus-benchmarks.json");
