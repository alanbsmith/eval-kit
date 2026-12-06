# Releasing Eval Kit

The workspace currently ships `@alanbsmith/eval-kit-runner`. Stable releases use `latest` on npm and get a GitHub release with the tested tarball attached. Prereleases go to npm under `alpha`.

## Stable releases

1. Change the version in `runner/package.json` and write the release notes in [CHANGELOG.md](CHANGELOG.md) under `### X.Y.Z (YYYY-MM-DD)`. Review and merge the release PR into `main`.
2. In **Actions → Release → Run workflow**, select `main` and enter the version, such as `0.1.0`. Keep the default `ref` of `main` or use a specific commit on `main`. Leave **dry-run** on to verify the ref, run CI, build and install the tarball, and dry-run npm publishing. A dry run can also use the version and changelog from a selected branch by leaving the version input blank.
3. Run Release again with **dry-run** off and approve the `release-tag` deployment. That run creates the annotated tag. Approve the separate `release` deployment in the run triggered by the tag. The second run builds, tests and publishes the tarball with npm provenance, creates the GitHub release, and dispatches Forward merge.

An existing tag on the requested commit lets the tagging run finish without changing it. A tag on a different commit stops the run. If publishing fails, use **Re-run failed jobs** on the tag-triggered run. After the tarball artifact expires at seven days, use **Re-run all jobs** to rebuild it. Publishing skips a version already on npm and refuses to move `latest` back to an older version. You can also recover by dispatching Release from the existing tag with **dry-run** off and the version input blank.

For a manual release, push an annotated `vX.Y.Z` tag at the reviewed release commit on `main`. The tag triggers the same checks, publishing, GitHub release, and forward merge with the single `release` approval.

### Preparing a stable release from alpha

Open the release PR into `main` from a throwaway branch, using the current alpha tip. This keeps the alpha branch available after the release PR is merged. In fish, run:

```fish
set repo alanbsmith/eval-kit
set sha (gh api repos/$repo/git/ref/heads/prerelease/alpha --jq .object.sha)
and gh api --method POST repos/$repo/git/refs -f ref=refs/heads/merge/prerelease-alpha-into-main -f sha="$sha"
and gh pr create --repo $repo --base main --head merge/prerelease-alpha-into-main
```

If the branch already exists, check for an open PR using it. If no open PR uses it, delete the leftover branch before retrying. Merge with a merge commit to preserve alpha's history.

## Alpha releases

Create `prerelease/alpha` from `main` after the first stable release. Subsequent pushes to `main` merge forward automatically. After a stable release, the Release workflow runs Forward merge so alpha can reach the new tag even when the file trees match.

A push to `prerelease/alpha` runs Release. It takes the highest reachable stable tag and uses the next minor, followed by `-alpha.N`. The number counts commits since the current minor's `.0` tag. For example, 12 commits since `v0.1.0` produce `0.2.0-alpha.12`. The version is applied only in the packaging checkout. Install it with `npm install @alanbsmith/eval-kit-runner@alpha`.

If a forward merge conflicts, the workflow opens a PR from a `forward-merge/main-*` branch. Merge `prerelease/alpha` into that branch, resolve the conflicts, and merge the PR using **Create a merge commit**. If `main` advanced, dispatch Forward merge again from `main`. Keep alpha history append-only so published version numbers stay unique.

## One-time GitHub and npm setup

- **GitHub environments.** Limit `forward-merge` to the `main` branch. Limit `release-tag` to the `main` branch. Limit `release` to the `prerelease/alpha` branch and the `v*` tag pattern. Require the repository owner's approval on both release environments and allow self-review for a solo owner. GitHub requires a public repository for required reviewers on this repository's plan. Live releases also require a public repository for npm provenance.
- **GitHub tokens.** Set `FORWARD_MERGE_TOKEN` on `forward-merge` to a repo-scoped fine-grained PAT with Contents, Pull requests, and Workflows write access. Set `RELEASE_TOKEN` on `release-tag` to a repo-scoped fine-grained PAT with Contents read and write access for creating annotated tags. Both tokens need an owner who can bypass the relevant ruleset. npm uses its own short-lived identity token through trusted publishing.
- **Rulesets.** Protect `v*` tags from creation, updates and deletion by anyone outside the owner bypass. Require PRs with the `check` and `commits` checks on `prerelease/alpha`, allow merge commits, and block deletion and force pushes. Give the owner bypass so the forward-merge token can push clean merges.
- **First npm publish.** Publish a bootstrap version such as `0.1.0-bootstrap.0` once under the `bootstrap` dist-tag using an npm account with 2FA. Use a temporary checkout, change `runner/package.json` there, and run the commands below. In the package's npm settings, configure GitHub Actions as a [trusted publisher](https://docs.npmjs.com/trusted-publishers/) with owner `alanbsmith`, repository `eval-kit`, workflow `release.yml`, environment `release`, and **Allow npm publish**. Publish the first stable version within two days of configuring the publisher. Then deprecate the bootstrap version.

```bash
pnpm install --frozen-lockfile
pnpm --filter @alanbsmith/eval-kit-runner build
tarballs="$(mktemp -d)"
pnpm --filter @alanbsmith/eval-kit-runner pack --pack-destination "$tarballs"
npm publish "$tarballs"/*.tgz --access public --tag bootstrap --provenance=false
```

### Moving an existing tag token

For a repository configured with the earlier combined workflow, create the protected tagging environment and enter the existing token at the GitHub CLI prompt. In fish, run:

```fish
set repo alanbsmith/eval-kit
set owner_id (gh api user --jq .id)
printf '{"reviewers":[{"type":"User","id":%s}],"prevent_self_review":false,"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}\n' "$owner_id" |
    gh api --method PUT repos/$repo/environments/release-tag --input -
and gh api --method POST repos/$repo/environments/release-tag/deployment-branch-policies -f name=main -f type=branch
and gh secret set RELEASE_TOKEN --env release-tag --repo $repo
```

After the new secret is set, remove the old copy and the `main` policy from the publish environment:

```fish
gh secret delete RELEASE_TOKEN --env release --repo $repo
and set main_policy (gh api repos/$repo/environments/release/deployment-branch-policies --jq '.branch_policies[] | select(.name == "main" and .type == "branch") | .id')
and gh api --method DELETE repos/$repo/environments/release/deployment-branch-policies/$main_policy
```
