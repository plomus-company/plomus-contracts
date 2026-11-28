// SemVer 2.0.0 identifiers. Run this during the dependency-free package build.
const NUMBER = "(?:0|[1-9][0-9]*)";
const PRERELEASE = `(?:${NUMBER}|[0-9]*[A-Za-z-][0-9A-Za-z-]*)`;
const BUILD = "[0-9A-Za-z-]+";
const SEMVER = new RegExp(
  `^(${NUMBER})\\.${NUMBER}\\.${NUMBER}` +
  `(?:-(${PRERELEASE}(?:\\.${PRERELEASE})*))?` +
  `(?:\\+${BUILD}(?:\\.${BUILD})*)?$`,
);

function parse(version) {
  return typeof version === "string" ? SEMVER.exec(version) : null;
}

export function isSemVer(version) {
  return parse(version) !== null;
}

export function assertSupportedContractVersion(document, source) {
  const version = document?.schemaVersion;
  const match = parse(version);
  if (!match) throw new TypeError(`${source}: schemaVersion must be a valid SemVer version.`);

  // ^1.0.0 permits stable 1.x releases, including versions with build metadata.
  const [, major, prerelease] = match;
  if (major !== "1" || prerelease !== undefined) {
    throw new RangeError(`${source}: schemaVersion ${version} is outside the supported range ^1.0.0.`);
  }
}
