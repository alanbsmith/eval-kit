import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./release.mjs", import.meta.url));

function fixture(context) {
  const cwd = mkdtempSync(join(tmpdir(), "eval-kit-release-"));
  context.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, GITHUB_REPOSITORY: "alanbsmith/eval-kit" },
    });
  git("init", "-qb", "main");
  git("config", "user.name", "Release test");
  git("config", "user.email", "release-test@example.com");
  git("config", "commit.gpgsign", "false");
  mkdirSync(join(cwd, "runner"));
  writeFileSync(join(cwd, "runner/package.json"), '{"name":"@alanbsmith/eval-kit-runner","version":"0.1.0"}\n');
  const changelog = (heading) =>
    writeFileSync(join(cwd, "CHANGELOG.md"), `# Changelog\n\n## Releases\n\n### ${heading}\n\nRunner notes.\n`);
  changelog("0.1.0 (unreleased)");
  git("add", ".");
  git("commit", "-qm", "Initial commit");
  const advance = (subject) => git("commit", "--allow-empty", "-qm", subject);
  return { git, run, changelog, advance };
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
