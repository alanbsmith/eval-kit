import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const manifestPath = "runner/package.json";
const stableTag = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const alpha = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.0-alpha\.(0|[1-9]\d*)$/;

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function stableTags(ref) {
  return git("tag", "--merged", ref, "--sort=-version:refname", "--list", "v*")
    .split("\n")
    .filter((tag) => stableTag.test(tag));
}

function alphaVersion(allowMissingStable) {
  if (git("rev-parse", "--is-shallow-repository") !== "false") {
    throw new Error("Alpha versions require a full clone.");
  }

  const tags = stableTags("HEAD");
  const newest = tags[0];
  if (!newest) {
    if (allowMissingStable) return "";
    throw new Error("Publish the first stable release before computing an alpha version.");
  }

  const [, major, minor] = stableTag.exec(newest);
  const baseline = `v${major}.${minor}.0`;
  if (!tags.includes(baseline)) throw new Error(`${baseline} must be reachable from HEAD.`);

  // Patch tags leave the count untouched. Keeping alpha history append-only keeps the count unique.
  const commits = git("rev-list", "--count", `refs/tags/${baseline}..HEAD`);
  return `${major}.${BigInt(minor) + 1n}.0-alpha.${commits}`;
}

function releaseNotes(tag, version, changelog = readFileSync("CHANGELOG.md", "utf8"), ref = "HEAD") {
  if (!stableTag.test(tag)) throw new Error(`Expected a stable tag like v1.2.3, got "${tag}".`);
  if (tag !== `v${version}`) throw new Error(`${tag} does not match ${manifestPath} version ${version}.`);

  const entries = changelog.split(/^### /m).slice(1);
  for (const entry of entries) {
    const [heading, ...lines] = entry.split(/\r?\n/);
    if (!heading.startsWith(`${version} (`)) continue;

    const body = lines.join("\n").trim();
    if (!heading.endsWith(")") || !/^\d{4}-\d{2}-\d{2}$/.test(heading.slice(version.length + 2, -1)) || !body) {
      break;
    }
    const previous = stableTags(ref).find((candidate) => candidate !== tag);
    if (previous && process.env.GITHUB_REPOSITORY) {
      return `${body}\n\n**Full changelog**: https://github.com/${process.env.GITHUB_REPOSITORY}/compare/${previous}...${tag}`;
    }
    return body;
  }

  throw new Error(`CHANGELOG.md needs a dated, non-empty entry headed "### ${version} (YYYY-MM-DD)".`);
}

function tagState(tag, commit) {
  if (!stableTag.test(tag)) throw new Error(`Expected a stable tag like v1.2.3, got "${tag}".`);

  const ref = `refs/tags/${tag}`;
  if (!git("for-each-ref", "--format=%(refname)", ref).split("\n").includes(ref)) return "missing";

  let target;
  try {
    target = git("rev-parse", "--verify", `${ref}^{commit}`);
  } catch {
    throw new Error(`${tag} exists but does not point to a commit.`);
  }
  if (target !== commit) throw new Error(`${tag} already points to ${target}. It will never be moved.`);
  return "existing";
}

function resolveRef(ref, runSha) {
  if (ref === "main") return runSha;

  if (/^[0-9a-f]{40}$/i.test(ref)) {
    const sha = ref.toLowerCase();
    if (git("cat-file", "-t", sha) !== "commit") {
      throw new Error("ref must be a branch or a commit SHA, not a tag");
    }
    return sha;
  }

  const branch = `refs/remotes/origin/${ref}`;
  try {
    const branchName = execFileSync("git", ["check-ref-format", "--branch", ref], { encoding: "utf8" });
    if (branchName.replace(/\n$/, "") !== ref) throw new Error("Expected a branch name.");
    const auth = process.env.GIT_AUTH_HEADER
      ? ["--config-env=http.https://github.com/.extraheader=GIT_AUTH_HEADER"]
      : [];
    git(...auth, "fetch", "--no-tags", "origin", `+refs/heads/${ref}:${branch}`);
    return git("show-ref", "--verify", "--hash", branch);
  } catch {
    throw new Error("The release ref must be a branch on origin or a full commit SHA.");
  }
}

function run([command, value, commit]) {
  if (command === "alpha-version") return alphaVersion(value === "--allow-missing-stable");
  if (command === "resolve-ref") return resolveRef(value, commit);
  if (command === "tag-state") return tagState(value, commit);

  if (command === "verify-stable") {
    // Treat the release candidate as Git data. Its code never runs in Verify.
    if (!/^[0-9a-f]{40}$/.test(value)) throw new Error("Expected a full release commit SHA.");
    const { version } = JSON.parse(git("show", `${value}:${manifestPath}`));
    releaseNotes(commit ?? `v${version}`, version, git("show", `${value}:CHANGELOG.md`), value);
    return version;
  }

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  switch (command) {
    case "version":
      return manifest.version;
    case "notes":
      return releaseNotes(value, manifest.version);
    case "set-version":
      if (!alpha.test(value)) throw new Error("Expected an alpha version like 0.2.0-alpha.7.");
      manifest.version = value;
      writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      return `Set ${manifestPath} version to ${value}.`;
    default:
      throw new Error(
        "Usage: node scripts/release.mjs <version|notes <tag>|alpha-version [--allow-missing-stable]|set-version <version>|tag-state <tag> <sha>|verify-stable <sha> [tag]|resolve-ref <ref> <run-sha>>",
      );
  }
}

try {
  console.log(run(process.argv.slice(2)));
} catch (error) {
  console.error(`::error::${error.message}`);
  process.exitCode = 1;
}
