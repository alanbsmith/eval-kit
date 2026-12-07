import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./release.mjs", import.meta.url));

function fixture(context) {
  const cwd = mkdtempSync(join(tmpdir(), "agent-eval-toolkit-release-"));
  context.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, GITHUB_REPOSITORY: "alanbsmith/agent-eval-toolkit" },
    });
  git("init", "-qb", "main");
  git("config", "user.name", "Release test");
  git("config", "user.email", "release-test@example.com");
  git("config", "commit.gpgsign", "false");
  mkdirSync(join(cwd, "runner"));
  writeFileSync(join(cwd, "runner/package.json"), '{"name":"@agent-eval-toolkit/runner","version":"0.1.0"}\n');
  const changelog = (heading) =>
    writeFileSync(join(cwd, "CHANGELOG.md"), `# Changelog\n\n## Releases\n\n### ${heading}\n\nRunner notes.\n`);
  changelog("0.1.0 (unreleased)");
  git("add", ".");
  git("commit", "-qm", "Initial commit");
  const advance = (subject) => git("commit", "--allow-empty", "-qm", subject);
  return { cwd, git, run, changelog, advance };
}

await test("stable notes require a matching tag and a dated entry", (context) => {
  const { run, changelog } = fixture(context);
  assert.equal(run("notes", "v0.1.0").status, 1);
  changelog("0.1.0 (2026-12-06)");
  assert.match(run("notes", "v0.2.0").stderr, /does not match/);
  assert.match(run("notes", "v0.1.0-alpha.1").stderr, /Expected a stable tag/);
  assert.equal(run("notes", "v0.1.0").stdout.trim(), "Runner notes.");
});

await test("alpha counts from the reachable minor baseline even after a patch tag", (context) => {
  const { run, git, advance } = fixture(context);
  assert.match(run("alpha-version").stderr, /first stable release/);
  git("tag", "v0.1.0");
  assert.equal(run("alpha-version").stdout.trim(), "0.2.0-alpha.0");
  git("switch", "-qc", "prerelease/alpha");
  advance("Alpha change");
  assert.equal(run("alpha-version").stdout.trim(), "0.2.0-alpha.1");
  git("switch", "-q", "main");
  advance("Stable patch");
  git("tag", "v0.1.1");
  git("switch", "-q", "prerelease/alpha");
  git("merge", "--no-ff", "--no-edit", "-q", "main");
  assert.equal(run("alpha-version").stdout.trim(), "0.2.0-alpha.3");
  git("tag", "v0.2.0");
  assert.equal(run("alpha-version").stdout.trim(), "0.3.0-alpha.0");
});

await test("applying an alpha changes the runner manifest version", (context) => {
  const { run } = fixture(context);
  assert.equal(run("set-version", "0.2.0").status, 1);
  assert.equal(run("set-version", "0.2.0-alpha.3").status, 0);
  assert.equal(run("version").stdout.trim(), "0.2.0-alpha.3");
});

await test("tag state permits missing tags and tags on the same commit", (context) => {
  const { git, run } = fixture(context);
  const commit = git("rev-parse", "HEAD");
  assert.equal(run("tag-state", "v0.1.0", commit).stdout.trim(), "missing");
  git("tag", "-a", "v0.1.0", "-m", "Version 0.1.0");
  assert.equal(run("tag-state", "v0.1.0", commit).stdout.trim(), "existing");
  git("tag", "v0.1.1");
  assert.equal(run("tag-state", "v0.1.1", commit).stdout.trim(), "existing");
});

await test("tag state refuses tags on other commits or tags that cannot peel to a commit", (context) => {
  const { git, run, advance } = fixture(context);
  git("tag", "v0.1.0");
  const tree = git("rev-parse", "HEAD^{tree}");
  git("tag", "-a", "v0.1.1", tree, "-m", "Not a commit");
  advance("New release candidate");
  const commit = git("rev-parse", "HEAD");
  assert.match(run("tag-state", "v0.1.0", commit).stderr, /already points to/);
  assert.match(run("tag-state", "v0.1.1", commit).stderr, /does not point to a commit/);
});

await test("stable verification reads the selected commit rather than the checkout", (context) => {
  const { git, run, changelog } = fixture(context);
  const unreleased = git("rev-parse", "HEAD");
  changelog("0.1.0 (2026-12-06)");
  git("add", "CHANGELOG.md");
  git("commit", "-qm", "Prepare stable release");
  const release = git("rev-parse", "HEAD");
  git("checkout", "--detach", "-q", unreleased);

  assert.equal(run("verify-stable", release, "v0.1.0").stdout.trim(), "0.1.0");
  assert.match(run("verify-stable", release, "v0.1.1").stderr, /does not match/);
  assert.match(run("verify-stable", unreleased, "v0.1.0").stderr, /dated, non-empty/);
});

await test("release ref resolution pins main and distinguishes origin branches from tags", (context) => {
  const { cwd, git, run, advance } = fixture(context);
  const started = git("rev-parse", "HEAD");
  git("tag", "tag-only");
  git("tag", "-a", "collision", "-m", "Tag with the same name as a remote branch");
  const annotation = git("rev-parse", "refs/tags/collision");
  advance("Main advances");
  const tip = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/main", tip);
  const remote = join(cwd, ".git", "origin.git");
  git("init", "--bare", remote);
  git("remote", "add", "origin", remote);
  const branchWithSpace = "release-candidate\u00a0";
  git("push", "origin", "HEAD:refs/heads/collision", `HEAD:refs/heads/${branchWithSpace}`, "refs/tags/tag-only");
  // Keep an older tracking ref so resolution must fetch the branch to find the tip.
  git("update-ref", "refs/remotes/origin/collision", started);
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");

  assert.equal(run("resolve-ref", "main", started).stdout.trim(), started);
  assert.equal(run("resolve-ref", "collision", started).stdout.trim(), tip);
  assert.equal(run("resolve-ref", branchWithSpace, started).stdout.trim(), tip);
  assert.equal(run("resolve-ref", tip.toUpperCase(), started).stdout.trim(), tip);
  for (const ref of ["tag-only", "refs/tags/collision", tip.slice(0, 8), "HEAD", "collision~1", "@{-1}"]) {
    assert.match(run("resolve-ref", ref, started).stderr, /branch on origin or a full commit SHA/);
  }
  assert.match(run("resolve-ref", annotation, started).stderr, /ref must be a branch or a commit SHA, not a tag/);
});

await test("the alpha push option skips only when no stable tag is reachable", (context) => {
  const { run, git, advance } = fixture(context);
  git("tag", "v0.1.0-alpha.1");
  git("switch", "-qc", "prerelease/alpha");
  advance("Alpha change");
  git("switch", "-q", "main");
  advance("Stable change");
  git("tag", "v0.1.0");
  git("switch", "-q", "prerelease/alpha");

  const skipped = run("alpha-version", "--allow-missing-stable");
  assert.equal(skipped.status, 0);
  assert.equal(skipped.stdout.trim(), "");
  assert.match(run("alpha-version").stderr, /Publish the first stable release/);

  git("tag", "v0.2.1");
  const invalid = run("alpha-version", "--allow-missing-stable");
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /v0\.2\.0 must be reachable/);

  git("tag", "v0.2.0");
  assert.equal(run("alpha-version", "--allow-missing-stable").stdout.trim(), "0.3.0-alpha.0");
});
