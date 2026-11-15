/**
 * Conventional Commits with a Sentence-case subject, e.g. `fix(runner): Record model finish errors`.
 * Scope is optional and names a package; leave it out for repo-wide changes (`chore: Add CI workflow`).
 */

/**
 * Dependabot's commits, with the `ci` prefix from .github/dependabot.yml: `ci: bump the actions group
 * across 1 directory with 2 updates` or `ci: bump actions/checkout from 7.0.1 to 7.1.0`. Its docs don't
 * say whether it writes "bump" or "Bump" after a prefix, and there's no setting for it, so these exact
 * shapes are skipped instead of failing the Sentence-case rule. Everything else is still checked.
 */
const DEPENDABOT_SUBJECT = /^ci: [Bb]ump (?:the \S+ group\b|\S+ from \S+ to \S+)/;

export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "subject-case": [2, "always", "sentence-case"],
    "scope-enum": [2, "always", ["runner"]],
  },
  ignores: [(message) => DEPENDABOT_SUBJECT.test(message)],
};
