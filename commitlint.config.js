/**
 * Conventional Commits with a Sentence-case subject, e.g. `fix(runner): Record model finish errors`.
 * Scope is optional and names a package; leave it out for repo-wide changes (`chore: Add CI workflow`).
 */
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "subject-case": [2, "always", "sentence-case"],
    "scope-enum": [2, "always", ["runner"]],
  },
};
