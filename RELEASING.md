# Releasing Eval Kit

The workspace currently ships `@alanbsmith/eval-kit-runner`. Stable releases use `latest` on npm and get a GitHub release with the tested tarball attached. Prereleases go to npm under `alpha`.

## Stable releases

1. If releasing from alpha, run **Actions → Release from alpha → Run workflow** on `main` and open the PR linked in the run summary. Otherwise, open a release PR against `main`. Update the version in `runner/package.json` and prepare the [changelog](CHANGELOG.md) entry under `### X.Y.Z (YYYY-MM-DD)`. Review and merge the PR. For a release from alpha, use **Create a merge commit** to preserve alpha history.
2. In **Actions → Release → Run workflow**, select `main` and enter the version, such as `0.1.0`. Keep the default `ref` of `main` or use a specific commit on `main`. Leave **dry-run** on to verify the ref, run CI, build and install the tarball, and dry-run npm publishing. A dry run can also use the version and changelog from a selected branch by leaving the version input blank.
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

**Create the release tag by hand.** Substitute the release version and the reviewed release commit on `main`:

```bash
git tag -a vX.Y.Z <release-commit> -m "vX.Y.Z" &&
  git push origin refs/tags/vX.Y.Z
```

The tag triggers the usual checks, publishing, GitHub release, and forward merge. Approve the `release` deployment in the tag-triggered run.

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

Create `prerelease/alpha` from `main` after the first stable release. Subsequent pushes to `main` merge forward automatically. After a stable release, the Release workflow runs Forward merge so alpha can reach the new tag even when the file trees match.

A push to `prerelease/alpha` runs Release. It takes the highest reachable stable tag and uses the next minor, followed by `-alpha.N`. The number counts commits since the current minor's `.0` tag. For example, 12 commits since `v0.1.0` produce `0.2.0-alpha.12`. The version is applied only in the packaging checkout. Install it with `npm install @alanbsmith/eval-kit-runner@alpha`.

If a forward merge conflicts, the workflow opens a PR from a `forward-merge/main-*` branch. Merge `prerelease/alpha` into that branch, resolve the conflicts, and merge the PR using **Create a merge commit**. If `main` advanced, dispatch Forward merge again from `main`. Keep alpha history append-only so published version numbers stay unique.
