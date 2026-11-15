/**
 * Conventional Commits: `type(scope): subject`, e.g. `fix(runner): record model finish errors`.
 * Scope is optional; when given it must name a package or area below.
 */
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "scope-enum": [2, "always", ["runner", "repo", "ci", "deps"]],
  },
};
