import path from "node:path";
import { assertSupportedContractVersion } from "./contract-version.mjs";
import { readDirectory, readJson, removeFile, writeJson } from "./read-json.mjs";

// Business-unit splitting: large collections are stored as a folder of unit
// files — contracts/<role>/<domain>-<contract>/<unit>.json (e.g.
// contracts/governance/commerce-review-rules/settlement.json). Single-object
// collections stay one file in that folder. readContract reads either shape
// transparently; the build re-assembles everything into dist artifacts.

export const safeUnit = (u) => String(u).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// Contract-type layout: every contract folder lives under its contract-role root
// — tool/ (Tool & API), agent/ (Agent capability), task/ (Task & delegation),
// governance/ (Behavioral & governance), foundation/ (shared vocabulary). The
// folder name keeps its <domain>-<contract> logical id so the source system stays
// legible. benchmarks is a measurement layer, not a contract role, so it stays at
// the repo root as benchmarks/<collection>/. This map is the single source of
// truth for placement; see docs/CONTRACT-GLOSSARY.md and docs/CONTRACT-TAXONOMY.md.
export const TYPE_OF = {
  // tool — how to call tools, APIs, and wire protocols
  "skills-base": "tool", "skills-catalog": "tool", "skills-categories": "tool",
  "skills-credentials": "tool", "skills-data-sources": "tool", "skills-mcp": "tool",
  "skills-packages": "tool", "skills-proxy": "tool", "skills-proxy-routes": "tool",
  "skills-upstreams": "tool",
  "protocol-base": "tool", "protocol-endpoints": "tool", "protocol-payloads": "tool",
  "protocol-sync-event": "tool", "protocol-telegram": "tool",
  "gameops-adapters": "tool",
  // agent — what an agent is and what it can do
  "gameops-base": "agent", "gameops-agents": "agent", "gameops-playbooks": "agent",
  "gameops-fields": "agent",
  // task — what work runs, under what recipe and safety profile
  "commerce-presets": "task", "commerce-workflows": "task", "distribution-presets": "task",
  // governance — rules, roles, lifecycle, recovery the agent must obey
  "governance-base": "governance", "governance-roles": "governance",
  "governance-approval": "governance", "governance-execution-lifecycle": "governance",
  "governance-model-routing": "governance",
  "commerce-review-rules": "governance", "distribution-experimental-rules": "governance",
  // transaction — machine payment/settlement: budgets, commission, refund, proof
  "transaction-base": "transaction", "transaction-budgets": "transaction",
  "transaction-settlement": "transaction",
  // legal — legal document contracts: ToS, privacy, disclosure, partner, refund
  "legal-base": "legal", "legal-documents": "legal", "legal-disclosures": "legal",
  // foundation — shared vocabulary (not a contract role itself)
  "commerce-base": "foundation", "distribution-base": "foundation", "distribution-fields": "foundation",
  "platform-base": "foundation", "platform-frontmatter": "foundation",
  "platform-event-types": "foundation", "platform-error-codes": "foundation",
};

// All contract roles live under contracts/<role>/ to keep the repo root tidy.
function folderFor(name) {
  if (/^benchmarks-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    return path.join("contracts", "benchmarks", innerName(name));
  }
  if (!Object.hasOwn(TYPE_OF, name)) {
    throw new Error(`group.mjs: no contract-type mapping for "${name}" (add it to TYPE_OF)`);
  }
  return path.join("contracts", TYPE_OF[name], name);
}

const innerName = (name) => name.split("-").slice(1).join("-");
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function listJsonFiles(folder, { optional = false } = {}) {
  return readDirectory(folder, { optional })
    .filter((entry) => entry.name.endsWith(".json"))
    .map((entry) => {
      const file = path.join(folder, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`${file}: symbolic links are not allowed in repository paths.`);
      if (!entry.isFile()) throw new Error(`${file}: expected a regular repository file.`);
      return entry.name;
    })
    .sort();
}

function readContractFile(file) {
  const doc = readJson(file);
  if (!isObject(doc)) throw new TypeError(`${file}: expected a contract object.`);
  assertSupportedContractVersion(doc, file);
  return doc;
}

// Preserve the file stem (business unit or category) for placement checks.
export function readGroups(name, key) {
  const folder = folderFor(name);
  const files = listJsonFiles(folder);
  if (files.length === 0) throw new Error(`${folder}: expected at least one contract JSON file.`);
  return files.map((name) => {
    const file = path.join(folder, name);
    const doc = readContractFile(file);
    if (!Object.hasOwn(doc, key) || !Array.isArray(doc[key])) {
      throw new TypeError(`${file}: ${key} must be an array.`);
    }
    const items = doc[key];
    const invalidIndex = items.findIndex((item) => !isObject(item));
    if (invalidIndex !== -1) throw new TypeError(`${file}: ${key}[${invalidIndex}] must be an object.`);
    return { unit: name.slice(0, -".json".length), items };
  });
}

export function readContract(name, key) {
  return readGroups(name, key).flatMap(({ items }) => items);
}

// A single-object contract has one JSON file in its folder.
export function readDoc(name) {
  const folder = folderFor(name);
  const files = listJsonFiles(folder);
  if (files.length !== 1) throw new Error(`${folder}: expected exactly one contract JSON file, found ${files.length}.`);
  return readContractFile(path.join(folder, files[0]));
}

// Write a single-object contract as the one file inside contracts/<role>/<name>/.
export function writeDoc(name, obj) {
  const dir = folderFor(name);
  const files = listJsonFiles(dir, { optional: true });
  const inner = `${innerName(name)}.json`;
  writeJson(path.join(dir, inner), obj);
  for (const file of files) {
    if (file !== inner) removeFile(path.join(dir, file));
  }
}

// Write a collection split by business unit into its folder, pruning stale files.
export function writeGroup(name, key, items, unitOf) {
  const dir = folderFor(name);
  const files = listJsonFiles(dir, { optional: true });
  const groups = Object.create(null);
  for (const item of items) {
    const unit = safeUnit(unitOf(item)) || "general";
    (groups[unit] ??= []).push(item);
  }
  const keep = new Set(Object.keys(groups).map((u) => `${u}.json`));
  for (const [unit, group] of Object.entries(groups)) {
    writeJson(path.join(dir, `${unit}.json`), { schemaVersion: "1.0.0", [key]: group });
  }
  for (const file of files) {
    if (!keep.has(file)) removeFile(path.join(dir, file));
  }
  return Object.keys(groups).length;
}
