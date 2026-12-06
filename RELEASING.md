# Releasing Eval Kit

The workspace currently ships `@alanbsmith/eval-kit-runner`. Stable releases use `latest` on npm and get a GitHub release with the tested tarball attached. Prereleases go to npm under `alpha`.

## Stable releases

1. If releasing from alpha, run **Actions → Release from alpha → Run workflow** on `main` and open the PR linked in the run summary. Otherwise, open a release PR against `main`. Update the version in `runner/package.json` and prepare the [changelog](CHANGELOG.md) entry under `### X.Y.Z (YYYY-MM-DD)`. Review and merge the PR. For a release from alpha, use **Create a merge commit** to preserve alpha history.
2. In **Actions → Release → Run workflow**, select `main` and enter the version, such as `0.1.0`. Keep the default `ref` of `main` to use the commit that started the run. You can also enter a branch on origin or a full commit SHA. The resolved commit must be on `main`. Use a commit whose workflows match `main`, usually the tip of `main`. Verification checks this even in a dry run or when the tag already exists. The tag job checks again after approval. Leave **dry-run** on to verify the version and ref without tagging. To run CI, build and install the tarball, and dry-run npm publishing, leave the version input blank and select the ref to test.
3. Run Release again with **dry-run** off and approve the `release-tag` deployment. That run creates the annotated tag. Approve the separate `release` deployment in the run triggered by the tag. The second run builds, tests and publishes the tarball with npm provenance, creates the GitHub release, and dispatches Forward merge.

After merging from alpha, delete the throwaway head branch if GitHub leaves it in place. Keep `prerelease/alpha` for future releases.

An existing tag on the requested commit lets the tagging run finish without changing it. A tag on a different commit stops the run. If publishing fails, use **Re-run failed jobs** on the tag-triggered run. After the tarball artifact expires at seven days, use **Re-run all jobs** to rebuild it. Publishing skips a version already on npm and refuses to move `latest` back to an older version. You can also recover by dispatching Release from the existing tag with **dry-run** off and the version input blank.

### If the workflow can't run

**Open the release PR from alpha.** Run these commands in Bash:

```bash
sha=$(gh api repos/alanbsmith/eval-kit/git/ref/heads/prerelease/alpha --jq .object.sha) &&
  gh api repos/alanbsmith/eval-kit/git/refs -f ref=refs/heads/merge/prerelease-alpha-into-main -f sha="$sha" &&
  gh pr create --repo alanbsmith/eval-kit --base main --head merge/prerelease-alpha-into-main
```

If the branch already exists, use the open PR. If no open PR uses it, delete the leftover branch and rerun the commands. Merge the release PR with **Create a merge commit**.

**Create the release tag by hand.** Substitute the release version and the release PR’s merge commit SHA on `main`:

```bash
git fetch origin main &&
  git tag -a vX.Y.Z -m vX.Y.Z <sha> &&
  git push origin refs/tags/vX.Y.Z
```

The tag triggers the usual checks, publishing, GitHub release, and forward merge. Approve the `release` deployment in the tag-triggered run.

## GitHub release environments

Require owner approval on `release` and `release-tag`. Restrict `forward-merge` to `main` for forward merges and release PR preparation.

| Environment     | Allowed refs                                | Environment secret                                                                                          |
| --------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `release`       | `v*` tags and the `prerelease/alpha` branch | npm uses trusted publishing                                                                                 |
| `release-tag`   | `main` branch                               | `RELEASE_TOKEN`, scoped to this repository with Contents read and write                                     |
| `forward-merge` | `main` branch                               | `FORWARD_MERGE_TOKEN`, scoped to this repository with Contents, Pull requests, and Workflows read and write |

The repository rulesets must allow these operations:

- The tag token must be allowed to create `v*` tags. Otherwise, the tag job fails after approval.
- The forward-merge token must be allowed to push directly to `prerelease/alpha` under the pull request rule. Otherwise, a conflict-free forward merge fails at the push.

Run these commands in Bash as the repository owner. On an existing environment, check its allowed refs and add only missing policies.

```bash
repo=alanbsmith/eval-kit
owner_id=$(gh api users/alanbsmith --jq .id)
for env_name in release release-tag; do
  printf '{"reviewers":[{"type":"User","id":%s}],"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}\n' "$owner_id" |
    gh api --method PUT "repos/$repo/environments/$env_name" --input -
done
printf '%s\n' '{"reviewers":[],"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' |
  gh api --method PUT "repos/$repo/environments/forward-merge" --input -
gh api --method POST "repos/$repo/environments/release/deployment-branch-policies" -f name='v*' -f type=tag
gh api --method POST "repos/$repo/environments/release/deployment-branch-policies" -f name=prerelease/alpha -f type=branch
for env_name in release-tag forward-merge; do
  gh api --method POST "repos/$repo/environments/$env_name/deployment-branch-policies" -f name=main -f type=branch
done
gh secret set RELEASE_TOKEN --repo "$repo" --env release-tag
gh secret set FORWARD_MERGE_TOKEN --repo "$repo" --env forward-merge
```

## Before the first npm release

If npm requires the package to exist before you can configure a trusted publisher, publish a bootstrap build once from a temporary checkout with Node 26. Sign in to npm with publishing access for the `@alanbsmith` scope and use two-factor authentication. Set `runner/package.json` to `0.1.0-bootstrap.0` in that checkout.

```bash
pnpm install --frozen-lockfile
pnpm --filter @alanbsmith/eval-kit-runner build
tarballs=$(mktemp -d)
pnpm --filter @alanbsmith/eval-kit-runner pack --pack-destination "$tarballs"
npm publish "$tarballs"/*.tgz --access public --tag bootstrap --provenance=false
```

On npmjs.com, configure [trusted publishing](https://docs.npmjs.com/trusted-publishers/) for `@alanbsmith/eval-kit-runner`. Choose GitHub Actions, owner `alanbsmith`, repository `eval-kit`, workflow `release.yml`, and environment `release`. Enable **Allow npm publish**. Run the first stable release within two days of saving the configuration. Once `0.1.0` is on npm, deprecate the bootstrap build if you published one.

```bash
npm deprecate '@alanbsmith/eval-kit-runner@0.1.0-bootstrap.0' 'Superseded by 0.1.0'
```

## Alpha releases

Create `prerelease/alpha` from `main` after the first stable release. Subsequent pushes to `main` merge forward automatically. After a stable release, the Release workflow runs Forward merge so alpha can reach the new tag even when the file trees match. If alpha already includes the first stable tag and Forward merge has no commit to push, the next merge to `main` that advances alpha will trigger its first publish. The alpha version calculation needs that stable tag to be reachable from the commit being published.

A push to `prerelease/alpha` runs Release. It takes the highest reachable stable tag and uses the next minor, followed by `-alpha.N`. The number counts commits since the current minor's `.0` tag. For example, 12 commits since `v0.1.0` produce `0.2.0-alpha.12`. The version is applied only in the packaging checkout. Install it with `npm install @alanbsmith/eval-kit-runner@alpha`.

If a forward merge conflicts, the workflow opens a PR from a `forward-merge/main-*` branch. Merge `prerelease/alpha` into that branch, resolve the conflicts, and merge the PR using **Create a merge commit**. If `main` advanced, dispatch Forward merge again from `main`. Keep alpha history append-only so published version numbers stay unique.
