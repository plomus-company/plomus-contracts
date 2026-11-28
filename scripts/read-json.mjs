import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const defaultRepoRoot = fileURLToPath(new URL("..", import.meta.url));

export const repoRoot = process.env.PLOMUS_CONTRACTS_ROOT
  ? path.resolve(process.env.PLOMUS_CONTRACTS_ROOT)
  : defaultRepoRoot;

function checkPath(relativePath) {
  const windows = path.sep === "\\";
  const parts = relativePath.split(windows ? /[\\/]/ : "/");
  if (parts.some((part) => !part || part === "." || part === ".." || /[:\\\0]/.test(part) ||
    (windows && /[. ]$/.test(part)))) {
    throw new Error(`Expected a repository-relative path: ${relativePath}`);
  }

  // The configured root is trusted. Every segment below it must stay in the
  // checkout, including the parents of paths that haven't been created yet.
  let target = fs.realpathSync(repoRoot);
  let stats;
  for (const part of parts) {
    target = path.join(target, part);
    stats = fs.lstatSync(target, { throwIfNoEntry: false });
    if (stats?.isSymbolicLink()) {
      throw new Error(`${relativePath}: symbolic links are not allowed in repository paths.`);
    }
  }
  return { target, stats };
}

export function readDirectory(relativePath, { optional = false } = {}) {
  const { target, stats } = checkPath(relativePath);
  if (!stats && optional) return [];
  if (!stats?.isDirectory()) throw new Error(`${relativePath}: expected a repository directory.`);
  return fs.readdirSync(target, { withFileTypes: true });
}

function checkFile(relativePath, stats, optional) {
  if (!stats && optional) return;
  if (!stats?.isFile()) throw new Error(`${relativePath}: expected a regular repository file.`);
}

export function readText(relativePath, { optional = false } = {}) {
  const { target, stats } = checkPath(relativePath);
  checkFile(relativePath, stats, optional);
  if (!stats) return undefined;
  return fs.readFileSync(target, "utf8");
}

export function readJson(relativePath) {
  const content = readText(relativePath);
  try {
    return JSON.parse(content);
  } catch (error) {
    throw new SyntaxError(`${relativePath}: ${error.message}`, { cause: error });
  }
}

export function writeText(relativePath, content) {
  const { target, stats } = checkPath(relativePath);
  checkFile(relativePath, stats, true);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // Stage on the same filesystem, then replace the directory entry so a
  // failed write leaves the previous file intact and readers see whole files.
  const temporary = fs.mkdtempSync(path.join(path.dirname(target), ".plomus-"));
  try {
    const staged = path.join(temporary, "file");
    fs.writeFileSync(staged, content, { mode: stats ? stats.mode & 0o777 : 0o666 });
    fs.renameSync(staged, target);
  } finally {
    fs.rmSync(temporary, { force: true, recursive: true });
  }
}

export function writeJson(relativePath, value) {
  writeText(relativePath, `${JSON.stringify(value, null, 2)}\n`);
}

export function removeFile(relativePath) {
  const { target, stats } = checkPath(relativePath);
  checkFile(relativePath, stats, true);
  if (stats) fs.unlinkSync(target);
}

export function unique(values) {
  return new Set(values).size === values.length;
}

export function diff(left, right) {
  const rightSet = new Set(right);
  return left.filter((value) => !rightSet.has(value));
}
